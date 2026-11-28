import { config } from "dotenv";

config({ quiet: true });

export const PORT = Number(process.env.PORT) || 5000;

// 20-minute recording cap (FR-04) at a generous 128 kbps is roughly 19 MB. 50 MB leaves headroom.
export const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

export const ELEVENLABS_API_BASE = "https://api.elevenlabs.io";
export const SCRIBE_MODEL_ID = "scribe_v2";

export function elevenLabsKey(): string | undefined {
  return process.env.ELEVENLABS_API_KEY || undefined;
}

export function elevenLabsAgentId(): string | undefined {
  return process.env.ELEVENLABS_AGENT_ID || undefined;
}

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

/** Removes the API key from any string before it leaves the backend. */
export function redact(text: string): string {
  const key = elevenLabsKey();
  return key ? text.split(key).join("[redacted]") : text;
}
