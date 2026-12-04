import { Router } from "express";
import { ELEVENLABS_API_BASE, elevenLabsAgentId, elevenLabsKey, geminiConfigured, geminiThinkingLevel } from "../config.js";
import { ApiError, upstreamInfo } from "../errors.js";

export const preflightRouter = Router();

/** Which configuration is present, as booleans only. Makes no outside call, so it is safe to run on page load. */
preflightRouter.get("/preflight", (_req, res) => {
  const env = {
    ELEVENLABS_API_KEY: Boolean(elevenLabsKey()),
    ELEVENLABS_AGENT_ID: Boolean(elevenLabsAgentId()),
    GEMINI_API_KEY: geminiConfigured(),
    GEMINI_MODEL: Boolean(process.env.GEMINI_MODEL),
    GEMINI_THINKING_LEVEL: Boolean(process.env.GEMINI_THINKING_LEVEL?.trim()),
  };
  const thinking = geminiThinkingLevel();
  res.json({
    backend: true,
    env,
    // A bad GEMINI_THINKING_LEVEL is ignored. This says so, without repeating the value.
    warnings: thinking.warning ? [thinking.warning] : [],
    ready: {
      transcription: env.ELEVENLABS_API_KEY,
      voiceQa: env.ELEVENLABS_API_KEY && env.ELEVENLABS_AGENT_ID,
      report: env.GEMINI_API_KEY,
    },
  });
});

interface SubscriptionResponse {
  tier?: string;
  status?: string;
  character_count?: number;
  character_limit?: number;
  next_character_count_reset_unix?: number | null;
}

/**
 * Reads ElevenLabs credit usage from GET /v1/user/subscription (documented in the ElevenLabs API reference).
 * Uses no credits, but it is an ElevenLabs call, so it only runs when the user clicks the button.
 */
preflightRouter.get("/preflight/elevenlabs-credits", async (_req, res) => {
  const key = elevenLabsKey();
  if (!key) throw new ApiError(503, "elevenlabs_not_configured", "ELEVENLABS_API_KEY is not set in backend/.env.");
  let upstream: Response;
  try {
    upstream = await fetch(`${ELEVENLABS_API_BASE}/v1/user/subscription`, { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ApiError(502, "elevenlabs_unreachable", "Could not reach ElevenLabs. Check your internet connection.");
  }
  if (!upstream.ok) {
    const info = await upstreamInfo(upstream);
    if (upstream.status === 401 || upstream.status === 403) {
      throw new ApiError(
        502,
        "credits_auth",
        "ElevenLabs refused to show the subscription. The key may be wrong or may lack the User read permission. Check credits in the ElevenLabs dashboard instead.",
        info.message,
      );
    }
    throw new ApiError(502, "credits_failed", "Could not read the ElevenLabs credit balance.", info.message);
  }
  const data = (await upstream.json()) as SubscriptionResponse;
  const used = typeof data.character_count === "number" ? data.character_count : null;
  const limit = typeof data.character_limit === "number" ? data.character_limit : null;
  res.json({
    tier: data.tier ?? null,
    status: data.status ?? null,
    used,
    limit,
    remaining: used !== null && limit !== null ? Math.max(0, limit - used) : null,
    resetsAt: data.next_character_count_reset_unix ? new Date(data.next_character_count_reset_unix * 1000).toISOString() : null,
  });
});
