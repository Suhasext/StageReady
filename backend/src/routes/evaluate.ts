import { readFileSync } from "node:fs";
import { Router } from "express";
import { geminiKey, geminiModel } from "../config.js";
import { ApiError } from "../errors.js";
import { geminiError, geminiGenerate, withUnavailableRetry } from "../gemini.js";
import { PERSONAS, type Persona } from "../personas.js";
import { parseLiveCoaching } from "../liveCoachingReport.js";
import { MalformedReportError, generateReport, reportJsonSchemaFor, type EvaluationInput, type Generate } from "../report.js";
import { LIMITS, optionalString, parseSlides } from "../validate.js";

const GEMINI_TIMEOUT_MS = 60_000;
const QA_SOURCES = ["history", "sdk-fallback", "fixture"] as const;
/** Synthetic Gemini output used in fixture mode. Same folder as the other fixtures; same depth from src/ and dist/. */
const FIXTURE_REPORT_URL = new URL("../../../fixtures/report-output.json", import.meta.url);
/** The same, for a Live coaching session: it has the liveCoaching section. */
const FIXTURE_COACHING_REPORT_URL = new URL("../../../fixtures/report-output-coaching.json", import.meta.url);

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
    liveCoaching: parseLiveCoaching(body.liveCoaching),
  };
}

const fixtureGenerate =
  (url: URL): Generate =>
  async () => {
    const file = JSON.parse(readFileSync(url, "utf8")) as { output: unknown };
    return JSON.stringify(file.output);
  };

/** Kept for existing imports. The mapping now lives in gemini.ts. */
export { geminiError };

export const evaluateRouter = Router();

/**
 * Builds the feedback report. Gemini returns the four scored categories and the written feedback; the backend validates
 * it, retries once if it is malformed, then adds overallScore and Delivery. With `fixture: true` the synthetic output in
 * /fixtures goes through the same validation and Gemini is not called. Nothing is stored or logged.
 * Error codes: gemini_not_configured (503), gemini_quota_exceeded (429), gemini_auth, gemini_model_not_found,
 * gemini_request_rejected, gemini_unavailable, gemini_unreachable, report_malformed (502), invalid_live_coaching (400).
 * With an optional `liveCoaching` log the report gets a liveCoaching section (no score). Without it the report is unchanged.
 * meta.busyRetries says how often Gemini was busy and the call was retried. It is only known once the response is sent.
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
  // How many times Gemini was busy (5xx) and the backend waited and retried. Known only once the report is done.
  let busyRetries = 0;
  try {
    const generate = fixture
      ? fixtureGenerate(input.liveCoaching ? FIXTURE_COACHING_REPORT_URL : FIXTURE_REPORT_URL)
      : withUnavailableRetry(geminiGenerate(key as string, reportJsonSchemaFor(input), GEMINI_TIMEOUT_MS), undefined, undefined, () => {
          busyRetries += 1;
        });
    result = await generateReport(input, generate);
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
    meta: {
      fixture,
      model: fixture ? "fixture (synthetic)" : geminiModel(),
      attempts: result.attempts,
      busyRetries,
      qaSource: input.qaSource,
      liveCoaching: Boolean(input.liveCoaching),
    },
  });
});
