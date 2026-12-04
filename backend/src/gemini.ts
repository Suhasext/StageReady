import { GoogleGenAI } from "@google/genai";
import { geminiModel, geminiThinkingLevel, redact, type ThinkingLevel } from "./config.js";
import { ApiError } from "./errors.js";

/** One model call: system instruction and prompt in, the raw JSON text out. Used by the report and by the coach. */
export type Generate = (system: string, prompt: string) => Promise<string>;

/** Token counts Gemini reports for one call. Numbers only. */
export interface TokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  /** Thinking tokens. They count toward the output and take time. */
  thoughtTokens: number | null;
  totalTokens: number | null;
}

export interface RawResult {
  text: string;
  usage?: TokenUsage;
  /** The interaction status Gemini returned, for example completed or incomplete. */
  geminiStatus?: string;
}

/** One model call with its own time limit, so the caller can fit it in a total budget. */
export type RawCall = (system: string, prompt: string, timeoutMs: number) => Promise<RawResult>;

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
/**
 * Which thinking level a call uses: `undefined` follows GEMINI_THINKING_LEVEL, a level forces that level, and `null` forces the
 * model's own default whatever the environment says (the check script uses it to measure the default).
 */
export type ThinkingChoice = ThinkingLevel | null | undefined;

/** The request body for one call. Pure, so a test can check exactly what is sent. */
export function buildInteractionParams(args: { model: string; system: string; prompt: string; schema: object | null; thinking: ThinkingChoice }) {
  const level = args.thinking === undefined ? geminiThinkingLevel().level : (args.thinking ?? undefined);
  return {
    model: args.model,
    system_instruction: args.system,
    input: args.prompt,
    // With no schema the model answers in plain text (the check script's first step).
    ...(args.schema ? { response_format: { type: "text" as const, mime_type: "application/json" as const, schema: args.schema as Record<string, unknown> } } : {}),
    ...(level ? { generation_config: { thinking_level: level } } : {}),
    store: false,
  };
}

export function geminiRawCall(key: string, schema: object | null, options: { thinking?: ThinkingChoice } = {}): RawCall {
  if (!client || client.key !== key) client = { key, ai: new GoogleGenAI({ apiKey: key }) };
  const ai = client.ai;
  return async (system, prompt, timeoutMs) => {
    const interaction = await ai.interactions.create(
      buildInteractionParams({ model: geminiModel(), system, prompt, schema, thinking: options.thinking }),
      { timeout: timeoutMs, maxRetries: 0 },
    );
    const u = interaction.usage;
    return {
      text: interaction.output_text ?? "",
      usage: u
        ? {
            inputTokens: u.total_input_tokens ?? null,
            outputTokens: u.total_output_tokens ?? null,
            thoughtTokens: u.total_thought_tokens ?? null,
            totalTokens: u.total_tokens ?? null,
          }
        : undefined,
      geminiStatus: typeof interaction.status === "string" ? interaction.status : undefined,
    };
  };
}

/** The same call as a plain Generate with one fixed time limit. The coach uses this. */
export function geminiGenerate(key: string, schema: object, timeoutMs: number): Generate {
  const call = geminiRawCall(key, schema);
  return async (system, prompt) => (await call(system, prompt, timeoutMs)).text;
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
