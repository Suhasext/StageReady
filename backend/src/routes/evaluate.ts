import { Router } from "express";
import { geminiKey, geminiModel } from "../config.js";
import { ApiError } from "../errors.js";
import { geminiError, geminiRawCall, type Generate } from "../gemini.js";
import { PERSONAS, type Persona } from "../personas.js";
import { parseLiveCoaching } from "../liveCoachingReport.js";
import { MalformedReportError, generateReport, reportJsonSchemaFor, type EvaluationInput } from "../report.js";
import { ReportRun, budgetedGenerate } from "../reportBudget.js";
import { buildDiagnostics } from "../reportDiagnostics.js";
import { LIMITS, optionalString, parseSlides } from "../validate.js";
import fixtureCoachingReport from "../fixtures/report-output-coaching.json" with { type: "json" };
import fixtureReport from "../fixtures/report-output.json" with { type: "json" };

const QA_SOURCES = ["history", "sdk-fallback", "fixture"] as const;
/**
 * Synthetic Gemini output used in fixture mode, imported (bundled) rather than read from disk at run time, because a Vercel function
 * deployed from the backend folder cannot see /fixtures. src/fixtures/*.json are copies of /fixtures/report-output*.json, and a test keeps them equal.
 */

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

/** The saved report as a Generate. It takes no time and no budget, but it is logged like a call so the details look the same. */
const fixtureGenerate =
  (file: { output: unknown }, run: ReportRun): Generate =>
  async () => {
    const startedNow = run.opts.now();
    run.log({ kind: "call", outcome: "fixture" }, startedNow);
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

  // One total time budget covers every Gemini call and wait (see reportBudget.ts). The run also records counts and timings for the details.
  const run = new ReportRun();
  const model = fixture ? "fixture (synthetic)" : geminiModel();
  let result: Awaited<ReturnType<typeof generateReport>>;
  try {
    const generate = fixture
      ? fixtureGenerate(input.liveCoaching ? fixtureCoachingReport : fixtureReport, run)
      : budgetedGenerate(geminiRawCall(key as string, reportJsonSchemaFor(input)), run);
    result = await generateReport(input, generate, (_attempt, outcome, issueCount) => {
      run.log({ kind: "validation", outcome, issueCount }, run.opts.now());
    });
  } catch (err) {
    const known =
      err instanceof MalformedReportError
        ? new ApiError(
            502,
            "report_malformed",
            "Gemini returned a report that failed validation twice, so no report is shown. Retry to generate a new one.",
            err.issues.join("; "),
          )
        : err instanceof ApiError
          ? err
          : geminiError(err);
    // The same error, with the counts and timings attached for the Report page's Details.
    throw new ApiError(known.status, known.code, known.message, known.detail, buildDiagnostics(input, run, model));
  }

  res.json({
    report: result.report,
    meta: {
      fixture,
      model,
      attempts: result.attempts,
      busyRetries: run.busyRetries,
      qaSource: input.qaSource,
      liveCoaching: Boolean(input.liveCoaching),
      diagnostics: buildDiagnostics(input, run, model),
    },
  });
});