import { config } from "dotenv";

config({ quiet: true });

export const PORT = Number(process.env.PORT) || 5000;

// 20-minute recording cap (FR-04) at a generous 128 kbps is roughly 19 MB. 50 MB leaves headroom.
export const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

export const ELEVENLABS_API_BASE = "https://api.elevenlabs.io";

// ---- The report call: one total time budget for every Gemini attempt (PRD FR-07) ----

/** Vercel Hobby allows a function 300 s at most (https://vercel.com/docs/functions/limitations). The report keeps 30 s back for reading the request, checking the answer and sending the response. */
export const REPORT_TOTAL_BUDGET_MS = 270_000;
/** No single Gemini call may wait longer than this, whatever is left of the budget. A call is given min(this, what is left). */
export const REPORT_ATTEMPT_MAX_MS = 120_000;
/** A new call is not started with less than this left, because it could not finish. The report then ends with report_time_budget_exceeded. */
export const REPORT_MIN_ATTEMPT_MS = 15_000;
/** A timed-out call is tried once more (separately from the busy retries and the malformed-output retry). */
export const REPORT_TIMEOUT_RETRIES = 1;

/** How long the backend waits for Scribe. Below the 300 s Vercel Hobby limit, so a slow transcription ends with our own clear error, not a platform 504. */
export const SCRIBE_TIMEOUT_MS = 240_000;
export const SCRIBE_MODEL_ID = "scribe_v2";

export function elevenLabsKey(): string | undefined {
  return process.env.ELEVENLABS_API_KEY || undefined;
}

export function elevenLabsAgentId(): string | undefined {
  return process.env.ELEVENLABS_AGENT_ID || undefined;
}

/** Live coaching (PRD v2.0): the voice that speaks coaching feedback. Not a secret, but never hardcoded. */
export function elevenLabsCoachVoiceId(): string | undefined {
  return process.env.ELEVENLABS_COACH_VOICE_ID || undefined;
}

// Live coaching models and limits (Milestone 9 step 3 spike). Model ids are from the ElevenLabs models page.
/** Scribe Realtime model. The API enum lists scribe_v2_realtime (default) and scribe_v3_live (the current model). */
export const SCRIBE_REALTIME_MODEL_ID = "scribe_v3_live";
/** Text to speech model. Flash v2.5 is documented as the low-latency model (about 100 ms median, excluding network). */
export const COACH_TTS_MODEL_ID = "eleven_flash_v2_5";
/** The API default. 192 kbps MP3 needs the Creator plan, so this 128 kbps format is the safe choice. */
export const COACH_TTS_OUTPUT_FORMAT = "mp3_44100_128";
/** Hard ceiling for one spoken feedback line, whatever the request says (PRD FR-11 asks for 35 words). */
export const COACH_MAX_WORDS_HARD = 80;
export const COACH_MAX_CHARS = 500;
/** Hard ceiling for a Scribe Realtime token: the 20-minute recording cap in PRD FR-04. */
export const COACH_TOKEN_MAX_SESSION_SECONDS = 20 * 60;

export function geminiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || undefined;
}

export function geminiConfigured(): boolean {
  return Boolean(geminiKey());
}

/** Free of charge on the Gemini Free tier per ai.google.dev/gemini-api/docs/pricing (checked 2026-11-28). */
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
}

/**
 * How long the model may "think" before it answers, sent as generation_config.thinking_level. `gemini-3.8-flash` supports low, medium
 * and high and thinks at medium by default; "minimal" is not supported on it
 * (https://aistudio.google.com/docs/thinking). Unset means the model's default, which is the behaviour before this setting existed.
 */
export const GEMINI_THINKING_LEVELS = ["low", "medium", "high"] as const;
export type ThinkingLevel = (typeof GEMINI_THINKING_LEVELS)[number];

export interface ThinkingSetting {
  /** The level to send, or undefined to leave the model's default. */
  level: ThinkingLevel | undefined;
  /** A readable message when GEMINI_THINKING_LEVEL is set to something else. The bad value is ignored, and it is not repeated here. */
  warning: string | null;
}

/** Reads GEMINI_THINKING_LEVEL. A value that is not low, medium or high is ignored (the default is used) and `warning` says so. */
export function geminiThinkingLevel(raw: string | undefined = process.env.GEMINI_THINKING_LEVEL): ThinkingSetting {
  const value = raw?.trim().toLowerCase();
  if (!value) return { level: undefined, warning: null };
  if ((GEMINI_THINKING_LEVELS as readonly string[]).includes(value)) return { level: value as ThinkingLevel, warning: null };
  return {
    level: undefined,
    warning: `GEMINI_THINKING_LEVEL is not one of ${GEMINI_THINKING_LEVELS.join(", ")}, so it is ignored and the model's default thinking is used. Fix it or remove it from the backend environment.`,
  };
}

/** Removes the API keys from any string before it leaves the backend. */
export function redact(text: string): string {
  let out = text;
  for (const key of [elevenLabsKey(), geminiKey()]) {
    if (key) out = out.split(key).join("[redacted]");
  }
  return out;
}
