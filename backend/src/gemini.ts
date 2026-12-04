import { GoogleGenAI } from "@google/genai";
import { geminiModel, redact } from "./config.js";
import { ApiError } from "./errors.js";

/** One model call: system instruction and prompt in, the raw JSON text out. Used by the report and by the coach. */
export type Generate = (system: string, prompt: string) => Promise<string>;

/** Turns an @google/genai error into one of our error codes. The SDK errors carry the HTTP status as `status`. */
export function geminiError(err: unknown): ApiError {
  const status = typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : null;
  const detail = redact(err instanceof Error ? err.message : String(err)).slice(0, 300);
  if (status === 429) {
    return new ApiError(429, "gemini_quota_exceeded", "Gemini's rate limit or daily quota is used up. Wait a minute and retry, or check your limits in Google AI Studio.", detail);
  }
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail))) {
    return new ApiError(
      502,
      "gemini_auth",
      "Gemini rejected the API key, or this Google project cannot use the Gemini API (for example, the free tier needs verification). Check GEMINI_API_KEY in Google AI Studio.",
      detail,
    );
  }
  if (status === 404) {
    return new ApiError(502, "gemini_model_not_found", "Gemini could not find the model. Check GEMINI_MODEL in backend/.env, or remove it to use the default.", detail);
  }
  if (status === 400) return new ApiError(502, "gemini_request_rejected", "Gemini rejected the request.", detail);
  if (status !== null && status >= 500) return new ApiError(502, "gemini_unavailable", "Gemini is temporarily unavailable. Retry in a moment.", detail);
  return new ApiError(502, "gemini_unreachable", "Could not reach Gemini (network error or timeout). Check your internet connection and retry.", detail);
}

let client: { key: string; ai: GoogleGenAI } | null = null;

/**
 * A Generate that calls Gemini with structured output (the Interactions API, as the current Gemini docs show):
 * response_format { type: "text", mime_type: "application/json", schema }. store: false keeps the request out of storage.
 * The SDK's own retries are off, so the only retries are the ones in this app.
 */
export function geminiGenerate(key: string, schema: object, timeoutMs: number): Generate {
  if (!client || client.key !== key) client = { key, ai: new GoogleGenAI({ apiKey: key }) };
  const ai = client.ai;
  return async (system, prompt) => {
    const interaction = await ai.interactions.create(
      {
        model: geminiModel(),
        system_instruction: system,
        input: prompt,
        response_format: { type: "text", mime_type: "application/json", schema },
        store: false,
      },
      { timeout: timeoutMs, maxRetries: 0 },
    );
    return interaction.output_text ?? "";
  };
}

/** Waits before retry 1, 2 and 3 when Gemini is temporarily unavailable. */
export const UNAVAILABLE_RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 10_000];

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Retries a call up to three times, with growing waits, but only when it fails with `gemini_unavailable` (a 5xx such as 503).
 * Rate limits (429), bad keys, bad requests and network errors are not retried here: they will not clear in a few seconds.
 * Every other error is mapped to our error codes and thrown. This is separate from the one retry for malformed output.
 */
export function withUnavailableRetry(
  generate: Generate,
  delaysMs: readonly number[] = UNAVAILABLE_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = realSleep,
  onRetry?: (retry: number, waitMs: number) => void,
): Generate {
  return async (system, prompt) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await generate(system, prompt);
      } catch (err) {
        const mapped = err instanceof ApiError ? err : geminiError(err);
        const wait = delaysMs[attempt];
        if (mapped.code === "gemini_unavailable" && wait !== undefined) {
          onRetry?.(attempt + 1, wait);
          await sleep(wait);
          continue;
        }
        throw mapped;
      }
    }
  };
}
