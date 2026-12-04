import { Router } from "express";
import {
  COACH_MAX_CHARS,
  COACH_MAX_WORDS_HARD,
  COACH_TOKEN_MAX_SESSION_SECONDS,
  COACH_TTS_MODEL_ID,
  COACH_TTS_OUTPUT_FORMAT,
  ELEVENLABS_API_BASE,
  SCRIBE_REALTIME_MODEL_ID,
  elevenLabsCoachVoiceId,
  elevenLabsKey,
  geminiKey,
  geminiModel,
} from "../config.js";
import { COACH_JSON_SCHEMA, MalformedCoachError, generateCoachComment, parseCoachBody } from "../coachFeedback.js";
import { ApiError, QUOTA_MESSAGE, isQuotaError, upstreamInfo, type UpstreamInfo } from "../errors.js";
import { geminiError, geminiGenerate, withUnavailableRetry } from "../gemini.js";

export const coachRouter = Router();

/** A coaching comment should come back quickly. Longer than this and the moment has passed. */
const COACH_GEMINI_TIMEOUT_MS = 30_000;

/** What is configured for live coaching, as booleans and public model ids. Makes no outside call. */
coachRouter.get("/coach/status", (_req, res) => {
  res.json({
    elevenLabsKey: Boolean(elevenLabsKey()),
    coachVoiceId: Boolean(elevenLabsCoachVoiceId()),
    scribeRealtimeModelId: SCRIBE_REALTIME_MODEL_ID,
    ttsModelId: COACH_TTS_MODEL_ID,
    ttsOutputFormat: COACH_TTS_OUTPUT_FORMAT,
    maxTokenSessionSeconds: COACH_TOKEN_MAX_SESSION_SECONDS,
  });
});

/** The status line ElevenLabs gave, kept in `detail` so the spike page can show exactly what failed. */
const describe = (status: number, info: UpstreamInfo) => `HTTP ${status}${info.status ? ` ${info.status}` : ""}: ${info.message}`;

function requireKey(): string {
  const key = elevenLabsKey();
  if (!key) throw new ApiError(503, "elevenlabs_not_configured", "ELEVENLABS_API_KEY is not set in backend/.env.");
  return key;
}

/**
 * Creates a single-use Scribe Realtime token (POST /v1/single-use-token/realtime_scribe) with
 * `max_session_duration_seconds` set, so ElevenLabs closes the session at the cap. Both are documented in the
 * ElevenLabs API reference (Create Single Use Token). The token is returned to the browser and is never logged.
 * Creating a token is cheap, but opening the realtime session with it uses credits, so the page calls this only on a click.
 */
coachRouter.post("/coach/scribe-token", async (req, res) => {
  const key = requireKey();
  const requested = (req.body as { maxSessionSeconds?: unknown } | undefined)?.maxSessionSeconds;
  if (typeof requested !== "number" || !Number.isInteger(requested) || requested < 10 || requested > COACH_TOKEN_MAX_SESSION_SECONDS) {
    throw new ApiError(400, "invalid_session_cap", `maxSessionSeconds must be a whole number from 10 to ${COACH_TOKEN_MAX_SESSION_SECONDS}.`);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${ELEVENLABS_API_BASE}/v1/single-use-token/realtime_scribe?max_session_duration_seconds=${requested}`, {
      method: "POST",
      headers: { "xi-api-key": key },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(502, "elevenlabs_unreachable", "Could not reach ElevenLabs. Check your internet connection.");
  }
  if (!upstream.ok) {
    const info = await upstreamInfo(upstream);
    if (isQuotaError(info)) throw new ApiError(402, "quota_exceeded", QUOTA_MESSAGE, describe(upstream.status, info));
    if (upstream.status === 401 || upstream.status === 403) {
      throw new ApiError(502, "scribe_token_auth", "ElevenLabs refused to create a Scribe Realtime token. The key may be wrong, or this plan may not include Scribe Realtime.", describe(upstream.status, info));
    }
    if (upstream.status === 402) {
      throw new ApiError(502, "scribe_plan_required", "ElevenLabs says a paid plan is needed for this request.", describe(upstream.status, info));
    }
    throw new ApiError(502, "scribe_token_failed", "Could not create a Scribe Realtime token.", describe(upstream.status, info));
  }
  const data = (await upstream.json()) as { token?: unknown };
  if (typeof data.token !== "string" || !data.token) {
    throw new ApiError(502, "scribe_token_failed", "ElevenLabs returned no token.");
  }
  res.set("Cache-Control", "no-store");
  res.json({ token: data.token, modelId: SCRIBE_REALTIME_MODEL_ID, maxSessionSeconds: requested });
});

/** Removes bracketed delivery tags such as [thoughtful] and tidies the spaces they leave. */
const stripTags = (text: string) => text.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Turns one short line into speech: POST /v1/text-to-speech/{voice_id}?output_format=... with { text, model_id }
 * (ElevenLabs API reference, Create speech). The voice comes from ELEVENLABS_COACH_VOICE_ID. The audio is returned
 * to the browser as audio/mpeg and is not stored or logged. Uses credits, so the page calls it only on a click.
 */
coachRouter.post("/coach/speak", async (req, res) => {
  const key = requireKey();
  const voiceId = elevenLabsCoachVoiceId();
  if (!voiceId) throw new ApiError(503, "coach_voice_not_configured", "ELEVENLABS_COACH_VOICE_ID is not set in backend/.env.");
  if (!/^[A-Za-z0-9_-]{5,64}$/.test(voiceId)) throw new ApiError(503, "coach_voice_invalid", "ELEVENLABS_COACH_VOICE_ID does not look like a voice id.");

  const body = (req.body ?? {}) as { text?: unknown; maxFeedbackWords?: unknown };
  const requestedWords = typeof body.maxFeedbackWords === "number" && Number.isInteger(body.maxFeedbackWords) && body.maxFeedbackWords >= 1 ? body.maxFeedbackWords : null;
  if (requestedWords === null) throw new ApiError(400, "invalid_max_words", "maxFeedbackWords must be a positive whole number.");
  const maxWords = Math.min(requestedWords, COACH_MAX_WORDS_HARD);
  if (typeof body.text !== "string") throw new ApiError(400, "invalid_text", "text must be a string.");
  const text = stripTags(body.text);
  if (!text) throw new ApiError(400, "empty_text", "There is no text to speak.");
  const words = text.split(/\s+/).length;
  if (words > maxWords) throw new ApiError(400, "text_too_long", `The line has ${words} words. The limit is ${maxWords}.`);
  if (text.length > COACH_MAX_CHARS) throw new ApiError(400, "text_too_long", `The line is longer than ${COACH_MAX_CHARS} characters.`);

  const started = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(`${ELEVENLABS_API_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${COACH_TTS_OUTPUT_FORMAT}`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: COACH_TTS_MODEL_ID }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(502, "elevenlabs_unreachable", "Could not reach ElevenLabs. Check your internet connection.");
  }
  if (!upstream.ok) {
    const info = await upstreamInfo(upstream);
    if (isQuotaError(info)) throw new ApiError(402, "quota_exceeded", QUOTA_MESSAGE, describe(upstream.status, info));
    if (upstream.status === 402) {
      throw new ApiError(
        502,
        "tts_plan_required",
        "ElevenLabs says a paid plan is needed. On the Free plan the API cannot use Voice Library voices, so ELEVENLABS_COACH_VOICE_ID must be one of your own or a default voice.",
        describe(upstream.status, info),
      );
    }
    if (upstream.status === 401 || upstream.status === 403) {
      throw new ApiError(502, "tts_auth", "ElevenLabs refused the text-to-speech request. The key may be wrong or may lack permission.", describe(upstream.status, info));
    }
    if (upstream.status === 404 || upstream.status === 422) {
      throw new ApiError(502, "tts_voice_or_request", "ElevenLabs could not use this voice id or request. Check ELEVENLABS_COACH_VOICE_ID.", describe(upstream.status, info));
    }
    throw new ApiError(502, "tts_failed", "Text to speech failed.", describe(upstream.status, info));
  }
  const audio = Buffer.from(await upstream.arrayBuffer());
  res.set({
    "Content-Type": "audio/mpeg",
    "Cache-Control": "no-store",
    "X-Upstream-Ms": String(Date.now() - started),
    "X-Tts-Model": COACH_TTS_MODEL_ID,
    "X-Tts-Format": COACH_TTS_OUTPUT_FORMAT,
    "X-Words": String(words),
  });
  res.send(audio);
});

/**
 * One short coaching comment about the slide the presenter just finished, written by Gemini.
 * The same structured-output call as /api/evaluate: response schema, validation on the backend, one retry if the output is
 * malformed, and up to three waits-and-retries when Gemini is temporarily unavailable. If validation fails twice it returns an
 * error and no comment (nothing is made up). `speak: false` means the audience member has nothing useful to add.
 * Slide text and speech are sent as data. Nothing is stored or logged.
 * Error codes: gemini_not_configured (503), the gemini_* codes from /api/evaluate, coach_malformed (502), and 400s for bad input.
 */
coachRouter.post("/coach/feedback", async (req, res) => {
  const input = parseCoachBody((req.body ?? {}) as Record<string, unknown>);
  const key = geminiKey();
  if (!key) throw new ApiError(503, "gemini_not_configured", "Coaching comments are not configured. Set GEMINI_API_KEY in backend/.env and restart the backend.");
  let result: Awaited<ReturnType<typeof generateCoachComment>>;
  try {
    result = await generateCoachComment(input, withUnavailableRetry(geminiGenerate(key, COACH_JSON_SCHEMA, COACH_GEMINI_TIMEOUT_MS)));
  } catch (err) {
    if (err instanceof MalformedCoachError) {
      throw new ApiError(502, "coach_malformed", "Gemini returned a coaching comment that failed validation twice, so nothing is shown.", err.issues.join("; "));
    }
    if (err instanceof ApiError) throw err;
    throw geminiError(err);
  }
  res.json({ speak: result.reply.speak, comment: result.reply.comment, meta: { model: geminiModel(), attempts: result.attempts } });
});