import { Router } from "express";
import { ApiError, QUOTA_MESSAGE, isQuotaError, upstreamInfo } from "../errors.js";
import { ELEVENLABS_API_BASE, elevenLabsAgentId, elevenLabsKey } from "../config.js";
import { PERSONAS, buildPrompt, type Persona } from "../personas.js";
import { LIMITS, optionalString, parseSlides } from "../validate.js";

interface SessionBody {
  persona?: unknown;
  background?: unknown;
  slides?: unknown;
  transcript?: unknown;
  connection?: unknown;
}

export const agentRouter = Router();

/**
 * Returns signed-URL (or token) credentials plus the persona prompt override.
 * Error codes: agent_not_configured (503), quota_exceeded (402), agent_auth, agent_not_found, agent_unreachable,
 * agent_session_failed (502). A rejected override cannot be seen here: ElevenLabs only reports it when the voice
 * session connects, so the frontend classifies that case from the SDK error.
 */
agentRouter.post("/agent/session", async (req, res) => {
  const body = (req.body ?? {}) as SessionBody;
  const key = elevenLabsKey();
  const agentId = elevenLabsAgentId();
  if (!key || !agentId) {
    const missing = [!key && "ELEVENLABS_API_KEY", !agentId && "ELEVENLABS_AGENT_ID"].filter(Boolean).join(" and ");
    throw new ApiError(503, "agent_not_configured", `The voice agent is not configured. Set ${missing} in backend/.env and restart the backend.`);
  }
  if (typeof body.persona !== "string" || !(PERSONAS as readonly string[]).includes(body.persona)) {
    throw new ApiError(400, "invalid_persona", `'persona' must be one of: ${PERSONAS.join(", ")}.`);
  }
  const persona = body.persona as Persona;
  const connection = body.connection === "webrtc" ? "webrtc" : "websocket";
  const slides = parseSlides(body.slides);
  const background = optionalString(body.background, "background", LIMITS.background);
  const transcript = optionalString(body.transcript, "transcript", LIMITS.transcript);
  if (!transcript.trim()) {
    throw new ApiError(400, "empty_transcript", "The presentation transcript is empty. Record and transcribe the presentation before starting the Q&A.");
  }

  const prompt = buildPrompt({ persona, background, slides, transcript });

  const url =
    connection === "webrtc"
      ? `${ELEVENLABS_API_BASE}/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`
      : `${ELEVENLABS_API_BASE}/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`;

  let upstream: Response;
  try {
    upstream = await fetch(url, { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ApiError(502, "agent_unreachable", "Could not reach ElevenLabs to start the voice session. Check your network and try again.");
  }
  if (!upstream.ok) {
    const info = await upstreamInfo(upstream);
    if (isQuotaError(info)) throw new ApiError(402, "quota_exceeded", QUOTA_MESSAGE, info.message);
    if (upstream.status === 401 || upstream.status === 403) {
      throw new ApiError(502, "agent_auth", "ElevenLabs rejected the API key, or the key lacks Conversational AI permission.", info.message);
    }
    if (upstream.status === 404 || upstream.status === 422) {
      throw new ApiError(502, "agent_not_found", "ElevenLabs could not find the configured agent. Check ELEVENLABS_AGENT_ID.", info.message);
    }
    throw new ApiError(502, "agent_session_failed", "Could not create a voice session.", info.message);
  }

  const data = (await upstream.json()) as { signed_url?: string; token?: string; conversation_id?: string };
  const credentials =
    connection === "webrtc" ? { conversationToken: data.token, conversationId: data.conversation_id } : { signedUrl: data.signed_url };
  if (!credentials.conversationToken && !credentials.signedUrl) {
    throw new ApiError(502, "agent_session_failed", "ElevenLabs returned no connection credentials.");
  }

  res.json({
    connection,
    ...credentials,
    // No firstMessage: first_message overrides are plan-gated and rejected on the Free plan.
    overrides: { agent: { prompt: { prompt } } },
    promptChars: prompt.length,
  });
});

interface HistoryTurn {
  role?: string;
  message?: string | null;
  time_in_call_secs?: number;
  interrupted?: boolean;
}

interface HistoryResponse {
  status?: string;
  transcript?: HistoryTurn[];
  metadata?: { call_duration_secs?: number; termination_reason?: string; error?: { code?: number; reason?: string | null } | null };
  conversation_initiation_client_data?: {
    conversation_config_override?: { agent?: { first_message?: string | null; prompt?: { prompt?: string | null } | null } | null } | null;
  } | null;
}

/**
 * Proxies GET /v1/convai/conversations/{id} with the server-side key. Returns `status` and `ready` (status is "done").
 * Callers poll until `ready`. Error codes: agent_not_configured (503), history_not_ready (404, not stored yet),
 * quota_exceeded (402), history_auth, history_failed (502). Nothing is stored or logged here.
 */
agentRouter.get("/agent/conversation/:id", async (req, res) => {
  const key = elevenLabsKey();
  if (!key) throw new ApiError(503, "agent_not_configured", "ELEVENLABS_API_KEY is not set in backend/.env, so the transcript cannot be fetched.");
  const id = req.params.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{5,128}$/.test(id)) {
    throw new ApiError(400, "invalid_conversation_id", "Invalid conversation id.");
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${ELEVENLABS_API_BASE}/v1/convai/conversations/${encodeURIComponent(id)}`, {
      headers: { "xi-api-key": key },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(502, "history_unreachable", "Could not reach ElevenLabs to fetch the conversation.");
  }
  if (!upstream.ok) {
    const info = await upstreamInfo(upstream);
    if (isQuotaError(info)) throw new ApiError(402, "quota_exceeded", QUOTA_MESSAGE, info.message);
    if (upstream.status === 404) {
      throw new ApiError(404, "history_not_ready", "The transcript is not available yet. ElevenLabs may still be storing the conversation.", info.message);
    }
    if (upstream.status === 401 || upstream.status === 403) {
      throw new ApiError(502, "history_auth", "ElevenLabs rejected the API key, or the key lacks permission to read conversations.", info.message);
    }
    throw new ApiError(502, "history_failed", "Could not retrieve the conversation transcript.", info.message);
  }

  const data = (await upstream.json()) as HistoryResponse;
  const override = data.conversation_initiation_client_data?.conversation_config_override?.agent;
  const status = data.status ?? null;
  const upstreamError = data.metadata?.error;
  res.json({
    status,
    ready: status === "done",
    durationSecs: data.metadata?.call_duration_secs ?? null,
    terminationReason: data.metadata?.termination_reason ?? null,
    error: upstreamError ? { code: upstreamError.code ?? null, reason: upstreamError.reason ?? null } : null,
    overridesRecorded: {
      prompt: Boolean(override?.prompt?.prompt),
      firstMessage: Boolean(override?.first_message),
    },
    transcript: (data.transcript ?? [])
      .filter((t) => typeof t.message === "string" && t.message.length > 0)
      .map((t) => ({
        role: t.role === "agent" ? "agent" : "user",
        message: t.message as string,
        timeInCallSecs: t.time_in_call_secs ?? null,
        interrupted: t.interrupted ?? false,
      })),
  });
});
