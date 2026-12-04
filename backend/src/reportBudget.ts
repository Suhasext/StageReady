import { REPORT_ATTEMPT_MAX_MS, REPORT_MIN_ATTEMPT_MS, REPORT_TIMEOUT_RETRIES, REPORT_TOTAL_BUDGET_MS } from "./config.js";
import { ApiError } from "./errors.js";
import { UNAVAILABLE_RETRY_DELAYS_MS, geminiError, type Generate, type RawCall, type TokenUsage } from "./gemini.js";

// The report call under ONE total time budget (see REPORT_TOTAL_BUDGET_MS in config.ts).
//
// Three kinds of retry exist, and they are separate:
//   1. busy: Gemini answered 5xx (gemini_unavailable). Up to 3 retries after 2, 5 and 10 s. Per call.
//   2. timeout: a call hit its time limit. Retried ONCE for the whole report.
//   3. malformed output: handled in report.ts (generateReport), at most one more call.
// Every call, and every wait between calls, comes out of the same budget. Each call's time limit is min(REPORT_ATTEMPT_MAX_MS, what is left),
// and no call starts with less than REPORT_MIN_ATTEMPT_MS left. This file holds counts and timings only, never presenter content.

/** One entry of the per-attempt record. Numbers and short codes only. */
export interface AttemptLog {
  n: number;
  kind: "call" | "validation";
  /** Milliseconds from the start of the report to the start of this attempt. */
  startedAtMs: number;
  elapsedMs: number;
  /** The time limit the call was given. Calls only. */
  timeoutMs?: number;
  /** call: ok, fixture, timeout, unavailable or the error code. validation: ok or malformed. */
  outcome: string;
  httpStatus?: number;
  usage?: TokenUsage;
  geminiStatus?: string;
  /** How many rules the answer broke. Validation only. The rules themselves are not recorded. */
  issueCount?: number;
}

export interface RunOptions {
  totalMs: number;
  attemptMaxMs: number;
  minAttemptMs: number;
  maxTimeoutRetries: number;
  busyDelaysMs: readonly number[];
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class ReportRun {
  readonly attempts: AttemptLog[] = [];
  /** Busy (5xx) retries made, over the whole report. */
  busyRetries = 0;
  /** Timeout retries made, over the whole report. */
  timeoutRetries = 0;
  readonly opts: RunOptions;
  private readonly startedAt: number;

  constructor(overrides: Partial<RunOptions> = {}) {
    this.opts = {
      totalMs: REPORT_TOTAL_BUDGET_MS,
      attemptMaxMs: REPORT_ATTEMPT_MAX_MS,
      minAttemptMs: REPORT_MIN_ATTEMPT_MS,
      maxTimeoutRetries: REPORT_TIMEOUT_RETRIES,
      busyDelaysMs: UNAVAILABLE_RETRY_DELAYS_MS,
      now: () => Date.now(),
      sleep: realSleep,
      ...overrides,
    };
    this.startedAt = this.opts.now();
  }

  elapsedMs() {
    return this.opts.now() - this.startedAt;
  }

  remainingMs() {
    return this.opts.totalMs - this.elapsedMs();
  }

  /** Records an attempt that began at `startedNow` (a value of opts.now()). */
  log(entry: Omit<AttemptLog, "n" | "startedAtMs" | "elapsedMs">, startedNow: number) {
    this.attempts.push({ n: this.attempts.length + 1, startedAtMs: startedNow - this.startedAt, elapsedMs: this.opts.now() - startedNow, ...entry });
  }
}

/**
 * Whether an error from the SDK was a time-out. The SDK's own time-out error says "Request timed out", and a call aborted at its
 * deadline has no HTTP status. A network error that happens early has neither, so it is not a time-out.
 */
export function isTimeoutError(err: unknown, elapsedMs: number, timeoutMs: number): boolean {
  if (typeof (err as { status?: unknown })?.status === "number") return false;
  if (err instanceof ApiError) return false;
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : "";
  if (/timeout|abort/i.test(name) || /timed out|timeout/i.test(message)) return true;
  return elapsedMs >= timeoutMs - 250;
}

const sdkStatus = (err: unknown): number | undefined => (typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : undefined);

function budgetError(run: ReportRun): ApiError {
  const secs = Math.round(run.opts.totalMs / 1000);
  return new ApiError(
    504,
    "report_time_budget_exceeded",
    `The report used up its total time limit of ${secs} seconds (slow or busy answers from Gemini), so it was stopped. Your transcripts are kept. Retry the report. If this keeps happening, copy the details below.`,
  );
}

function timeoutError(run: ReportRun): ApiError {
  return new ApiError(
    504,
    "gemini_timeout",
    `Gemini did not answer in time, even after one retry (${run.timeoutRetries} retry used). Your transcripts are kept. Retry the report. If this keeps happening, copy the details below.`,
  );
}

/**
 * A Generate that makes the raw call under the budget. Errors come out as our error codes: gemini_timeout, report_time_budget_exceeded,
 * and the ones geminiError gives (quota, auth, unavailable and so on).
 */
export function budgetedGenerate(raw: RawCall, run: ReportRun): Generate {
  return async (system, prompt) => {
    let busyForThisCall = 0;
    for (;;) {
      const left = run.remainingMs();
      if (left < run.opts.minAttemptMs) throw budgetError(run);
      const timeoutMs = Math.min(run.opts.attemptMaxMs, left);
      const startedNow = run.opts.now();
      try {
        const result = await raw(system, prompt, timeoutMs);
        run.log({ kind: "call", timeoutMs, outcome: "ok", usage: result.usage, geminiStatus: result.geminiStatus }, startedNow);
        return result.text;
      } catch (err) {
        const elapsed = run.opts.now() - startedNow;
        const timedOut = isTimeoutError(err, elapsed, timeoutMs);
        const mapped = err instanceof ApiError ? err : geminiError(err);
        run.log({ kind: "call", timeoutMs, outcome: timedOut ? "timeout" : mapped.code === "gemini_unavailable" ? "unavailable" : mapped.code, httpStatus: sdkStatus(err) }, startedNow);

        if (timedOut) {
          if (run.timeoutRetries >= run.opts.maxTimeoutRetries) throw timeoutError(run);
          run.timeoutRetries += 1;
          continue;
        }
        if (mapped.code === "gemini_unavailable") {
          const wait = run.opts.busyDelaysMs[busyForThisCall];
          if (wait === undefined) throw mapped;
          if (run.remainingMs() - wait < run.opts.minAttemptMs) throw budgetError(run);
          busyForThisCall += 1;
          run.busyRetries += 1;
          await run.opts.sleep(wait);
          continue;
        }
        throw mapped;
      }
    }
  };
}
