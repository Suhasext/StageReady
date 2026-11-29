import { readFileSync } from "node:fs";
import { GoogleGenAI } from "@google/genai";
import { Router } from "express";
import { geminiKey, geminiModel, redact } from "../config.js";
import { ApiError } from "../errors.js";
import { PERSONAS, type Persona } from "../personas.js";
import { MalformedReportError, REPORT_JSON_SCHEMA, generateReport, type EvaluationInput, type Generate } from "../report.js";
import { LIMITS, optionalString, parseSlides } from "../validate.js";

const GEMINI_TIMEOUT_MS = 60_000;
const QA_SOURCES = ["history", "sdk-fallback", "fixture"] as const;
/** Synthetic Gemini output used in fixture mode. Same folder as the other fixtures; same depth from src/ and dist/. */
const FIXTURE_REPORT_URL = new URL("../../../fixtures/report-output.json", import.meta.url);

function requiredTranscript(value: unknown, field: string, code: string, message: string): string {
  const text = optionalString(value, field, LIMITS.transcript);
  if (!text.trim()) throw new ApiError(400, code, message);
  return text;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function parseEvaluationBody(body: Record<string, unknown>): EvaluationInput {
  if (typeof body.persona !== "string" || !(PERSONAS as readonly string[]).includes(body.persona)) {
    throw new ApiError(400, "invalid_persona", `'persona' must be one of: ${PERSONAS.join(", ")}.`);
  }
  const durationSecs = optionalNumber(body.durationSecs);
  return {
    persona: body.persona as Persona,
    background: optionalString(body.background, "background", LIMITS.background),
    slides: parseSlides(body.slides),
    presentationTranscript: requiredTranscript(
      body.presentationTranscript,
      "presentationTranscript",
      "empty_transcript",
      "The presentation transcript is empty, so there is nothing to evaluate.",
    ),
    qaTranscript: requiredTranscript(body.qaTranscript, "qaTranscript", "empty_qa_transcript", "The Q&A transcript is empty, so there is nothing to evaluate."),
    durationSecs: durationSecs !== null && durationSecs >= 0 ? durationSecs : null,
    // An invalid pace is not an error: Delivery is then reported as not assessed.
    wordsPerMinute: optionalNumber(body.wordsPerMinute),
    qaSource: (QA_SOURCES as readonly string[]).includes(body.qaSource as string) ? (body.qaSource as EvaluationInput["qaSource"]) : "history",
  };
}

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
  if (status === 400) return new ApiError(502, "gemini_request_rejected", "Gemini rejected the report request.", detail);
  if (status !== null && status >= 500) return new ApiError(502, "gemini_unavailable", "Gemini is temporarily unavailable. Retry in a moment.", detail);
  return new ApiError(502, "gemini_unreachable", "Could not reach Gemini (network error or timeout). Check your internet connection and retry.", detail);
}

let client: { key: string; ai: GoogleGenAI } | null = null;

function geminiGenerate(key: string): Generate {
  if (!client || client.key !== key) client = { key, ai: new GoogleGenAI({ apiKey: key }) };
  const ai = client.ai;
  return async (system, prompt) => {
    // Structured output through the Interactions API, as the current Gemini docs show:
    // response_format { type: "text", mime_type: "application/json", schema }. store: false keeps the request out of storage.
    const interaction = await ai.interactions.create(
      {
        model: geminiModel(),
        system_instruction: system,
        input: prompt,
        response_format: { type: "text", mime_type: "application/json", schema: REPORT_JSON_SCHEMA },
        store: false,
      },
      { timeout: GEMINI_TIMEOUT_MS, maxRetries: 0 },
    );
    return interaction.output_text ?? "";
  };
}

const fixtureGenerate: Generate = async () => {
  const file = JSON.parse(readFileSync(FIXTURE_REPORT_URL, "utf8")) as { output: unknown };
  return JSON.stringify(file.output);
};

export const evaluateRouter = Router();

/**
 * Builds the feedback report. Gemini returns the four scored categories and the written feedback; the backend validates
 * it, retries once if it is malformed, then adds overallScore and Delivery. With `fixture: true` the synthetic output in
 * /fixtures goes through the same validation and Gemini is not called. Nothing is stored or logged.
 * Error codes: gemini_not_configured (503), gemini_quota_exceeded (429), gemini_auth, gemini_model_not_found,
 * gemini_request_rejected, gemini_unavailable, gemini_unreachable, report_malformed (502).
 */
evaluateRouter.post("/evaluate", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const fixture = body.fixture === true;
  const input = parseEvaluationBody(body);
  const key = geminiKey();
  if (!fixture && !key) {
    throw new ApiError(503, "gemini_not_configured", "The report service is not configured. Set GEMINI_API_KEY in backend/.env and restart the backend.");
  }

  let result: Awaited<ReturnType<typeof generateReport>>;
  try {
    result = await generateReport(input, fixture ? fixtureGenerate : geminiGenerate(key as string));
  } catch (err) {
    if (err instanceof MalformedReportError) {
      throw new ApiError(
        502,
        "report_malformed",
        "Gemini returned a report that failed validation twice, so no report is shown. Retry to generate a new one.",
        err.issues.join("; "),
      );
    }
    if (err instanceof ApiError) throw err;
    throw geminiError(err);
  }

  res.json({
    report: result.report,
    meta: { fixture, model: fixture ? "fixture (synthetic)" : geminiModel(), attempts: result.attempts, qaSource: input.qaSource },
  });
});
