import { Router } from "express";
import multer, { MulterError } from "multer";
import { ApiError, QUOTA_MESSAGE, isQuotaError, upstreamInfo } from "../errors.js";
import { ELEVENLABS_API_BASE, MAX_AUDIO_BYTES, SCRIBE_MODEL_ID, SCRIBE_TIMEOUT_MS, elevenLabsKey } from "../config.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_BYTES, files: 1 },
});

interface ScribeWord {
  text: string;
  type: string;
  start?: number | null;
  end?: number | null;
  logprob?: number;
  speaker_id?: string | null;
}

interface ScribeResponse {
  language_code?: string;
  language_probability?: number;
  text?: string;
  words?: ScribeWord[];
  audio_duration_secs?: number | null;
}

export const transcribeRouter = Router();

transcribeRouter.post(
  "/transcribe",
  (req, res, next) => {
    upload.single("audio")(req, res, (err: unknown) => {
      if (err instanceof MulterError && err.code === "LIMIT_FILE_SIZE") {
        next(
          new ApiError(
            413,
            "audio_too_large",
            `The recording is larger than the ${MAX_AUDIO_BYTES / (1024 * 1024)} MB upload limit.`,
          ),
        );
      } else if (err) {
        next(new ApiError(400, "invalid_upload", "The audio upload could not be read."));
      } else {
        next();
      }
    });
  },
  async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, "missing_audio", "No audio file was sent. Expected a multipart field named 'audio'.");
    if (file.size === 0) throw new ApiError(400, "empty_audio", "The recording is empty.");
    if (!file.mimetype.startsWith("audio/") && file.mimetype !== "video/webm") {
      throw new ApiError(415, "unsupported_audio_type", `Unsupported audio type: ${file.mimetype || "unknown"}.`);
    }
    const key = elevenLabsKey();
    if (!key) throw new ApiError(503, "elevenlabs_not_configured", "ELEVENLABS_API_KEY is not set in backend/.env.");

    const form = new FormData();
    form.append("model_id", SCRIBE_MODEL_ID);
    form.append("timestamps_granularity", "word");
    form.append("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname || "presentation");

    let upstream: Response;
    const startedAt = Date.now();
    try {
      upstream = await fetch(`${ELEVENLABS_API_BASE}/v1/speech-to-text`, {
        method: "POST",
        headers: { "xi-api-key": key },
        body: form,
        signal: AbortSignal.timeout(SCRIBE_TIMEOUT_MS),
      });
    } catch {
      throw new ApiError(502, "transcription_unreachable", "Could not reach the transcription service. Check your network and try again.");
    }

    if (!upstream.ok) {
      const info = await upstreamInfo(upstream);
      const detail = info.message;
      if (isQuotaError(info)) throw new ApiError(402, "quota_exceeded", QUOTA_MESSAGE, detail);
      if (upstream.status === 401 || upstream.status === 403) {
        throw new ApiError(502, "transcription_auth", "ElevenLabs rejected the API key, or the key lacks Speech-to-Text permission.", detail);
      }
      if (upstream.status === 429) {
        throw new ApiError(429, "transcription_rate_limited", "The transcription service is rate limiting requests. Wait a moment and retry.", detail);
      }
      throw new ApiError(502, "transcription_failed", "Transcription failed. You can retry with the same recording.", detail);
    }

    const body = (await upstream.json()) as ScribeResponse;
    const text = (body.text ?? "").trim();
    if (!text) throw new ApiError(422, "empty_transcript", "No speech was detected in the recording.");

    res.json({
      model: SCRIBE_MODEL_ID,
      text,
      languageCode: body.language_code ?? null,
      languageProbability: body.language_probability ?? null,
      audioDurationSecs: body.audio_duration_secs ?? null,
      upstreamMs: Date.now() - startedAt,
      upload: { mimeType: file.mimetype, bytes: file.size },
      fieldsReceived: {
        response: Object.keys(body).sort(),
        word: Object.keys(body.words?.[0] ?? {}).sort(),
      },
      words: (body.words ?? []).map((w) => ({
        text: w.text,
        type: w.type,
        start: w.start ?? null,
        end: w.end ?? null,
        logprob: w.logprob ?? null,
      })),
    });
  },
);
