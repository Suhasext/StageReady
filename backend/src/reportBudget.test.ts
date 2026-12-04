// Tests for the report's total time budget, with a fake clock and a fake Gemini call. No network, no key, no real waiting.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { REPORT_ATTEMPT_MAX_MS, REPORT_MIN_ATTEMPT_MS, REPORT_TIMEOUT_RETRIES, REPORT_TOTAL_BUDGET_MS } from "./config.js";
import { ApiError } from "./errors.js";
import type { RawCall } from "./gemini.js";
import { MalformedReportError, generateReport, type EvaluationInput } from "./report.js";
import { ReportRun, budgetedGenerate, isTimeoutError } from "./reportBudget.js";
import { buildDiagnostics } from "./reportDiagnostics.js";

class StatusError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
  }
}
/** What the SDK throws when a call passes its `timeout` option. */
class SdkTimeout extends Error {
  constructor() {
    super("Request timed out. This is a client-side timeout. You can increase the timeout by setting the `timeout` argument in your request or client http options.");
    this.name = "APIConnectionTimeoutError";
  }
}

type Step =
  | { takesMs: number; text: string; usage?: { thought: number } }
  | { takesMs: number; error: Error }
  /** Runs until the call's own time limit, then throws the SDK time-out error. */
  | "timeout";

/** A fake clock, a fake sleep that moves it, and a fake Gemini call that follows a script and moves it too. */
function harness(steps: Step[], overrides: Partial<ConstructorParameters<typeof ReportRun>[0]> = {}) {
  let t = 1_000_000;
  const waits: number[] = [];
  const limits: number[] = [];
  const run = new ReportRun({
    now: () => t,
    sleep: async (ms) => {
      waits.push(ms);
      t += ms;
    },
    ...overrides,
  });
  const raw: RawCall = async (_system, _prompt, timeoutMs) => {
    limits.push(timeoutMs);
    const step = steps[limits.length - 1];
    if (step === undefined) throw new Error("the fake ran out of steps");
    if (step === "timeout") {
      t += timeoutMs;
      throw new SdkTimeout();
    }
    t += step.takesMs;
    if ("error" in step) throw step.error;
    return { text: step.text, usage: step.usage ? { inputTokens: 100, outputTokens: 50, thoughtTokens: step.usage.thought, totalTokens: 150 + step.usage.thought } : undefined, geminiStatus: "completed" };
  };
  return { run, generate: budgetedGenerate(raw, run), waits, limits, advance: (ms: number) => void (t += ms) };
}

const expectCode = async (promise: Promise<unknown>, code: string, status?: number) => {
  await assert.rejects(promise, (err: unknown) => {
    assert.ok(err instanceof ApiError, "expected an ApiError");
    assert.equal(err.code, code);
    if (status !== undefined) assert.equal(err.status, status);
    return true;
  });
};

describe("the budget constants", () => {
  it("fit inside Vercel Hobby's 300 s maximum with a margin", () => {
    assert.ok(REPORT_TOTAL_BUDGET_MS <= 300_000 - 20_000, `${REPORT_TOTAL_BUDGET_MS}`);
    assert.ok(REPORT_ATTEMPT_MAX_MS < REPORT_TOTAL_BUDGET_MS);
    assert.ok(REPORT_MIN_ATTEMPT_MS > 0 && REPORT_MIN_ATTEMPT_MS < REPORT_ATTEMPT_MAX_MS);
  });

  it("allow two full-length calls (a timeout and its retry) inside the budget", () => {
    assert.ok(REPORT_ATTEMPT_MAX_MS * (1 + REPORT_TIMEOUT_RETRIES) <= REPORT_TOTAL_BUDGET_MS);
  });

  it("live in config.ts and nowhere else (one constant)", () => {
    const sources = ["./reportBudget.ts", "./routes/evaluate.ts", "./gemini.ts"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8"));
    for (const source of sources) assert.doesNotMatch(source, /270_?000|120_?000/);
  });
});

describe("budgetedGenerate: the time limit of each call", () => {
  it("gives the first call the per-call maximum, not the whole budget", async () => {
    const h = harness([{ takesMs: 5_000, text: "ok" }]);
    assert.equal(await h.generate("s", "p"), "ok");
    assert.deepEqual(h.limits, [REPORT_ATTEMPT_MAX_MS]);
  });

  it("derives the limit from what is left once time has passed", async () => {
    const h = harness([{ takesMs: 1_000, text: "ok" }]);
    h.advance(REPORT_TOTAL_BUDGET_MS - 50_000);
    await h.generate("s", "p");
    assert.deepEqual(h.limits, [50_000]);
  });

  it("refuses to start a call with less than the minimum left, with report_time_budget_exceeded", async () => {
    const h = harness([{ takesMs: 1, text: "ok" }]);
    h.advance(REPORT_TOTAL_BUDGET_MS - (REPORT_MIN_ATTEMPT_MS - 1));
    await expectCode(h.generate("s", "p"), "report_time_budget_exceeded", 504);
    assert.deepEqual(h.limits, [], "no call was made");
  });

  it("starts a call with exactly the minimum left", async () => {
    const h = harness([{ takesMs: 1, text: "ok" }]);
    h.advance(REPORT_TOTAL_BUDGET_MS - REPORT_MIN_ATTEMPT_MS);
    assert.equal(await h.generate("s", "p"), "ok");
    assert.deepEqual(h.limits, [REPORT_MIN_ATTEMPT_MS]);
  });
});

describe("budgetedGenerate: a timeout is retried once", () => {
  it("retries a timeout once and returns the second answer", async () => {
    const h = harness(["timeout", { takesMs: 30_000, text: "second" }]);
    assert.equal(await h.generate("s", "p"), "second");
    assert.equal(h.limits.length, 2);
    assert.equal(h.run.timeoutRetries, 1);
    assert.equal(h.run.busyRetries, 0);
    assert.deepEqual(
      h.run.attempts.map((a) => a.outcome),
      ["timeout", "ok"],
    );
  });

  it("gives the retry only what is left: the first timeout used its whole limit", async () => {
    const h = harness(["timeout", { takesMs: 1_000, text: "ok" }]);
    await h.generate("s", "p");
    assert.equal(h.limits[0], REPORT_ATTEMPT_MAX_MS);
    assert.equal(h.limits[1], Math.min(REPORT_ATTEMPT_MAX_MS, REPORT_TOTAL_BUDGET_MS - REPORT_ATTEMPT_MAX_MS));
  });

  it("fails with gemini_timeout (504) after the second timeout, and makes no third call", async () => {
    const h = harness(["timeout", "timeout", { takesMs: 1, text: "never" }]);
    await expectCode(h.generate("s", "p"), "gemini_timeout", 504);
    assert.equal(h.limits.length, 2);
  });

  it("uses the timeout retry once for the whole report, not once per call", async () => {
    // The report makes a second call after malformed output. A timeout there must not get a fresh retry.
    const h = harness(["timeout", { takesMs: 1_000, text: "first answer" }, "timeout", { takesMs: 1, text: "never" }]);
    assert.equal(await h.generate("s", "p"), "first answer");
    await expectCode(h.generate("s", "p"), "gemini_timeout");
    assert.equal(h.limits.length, 3);
  });

  it("never lets all calls and waits together run past the total budget", async () => {
    const h = harness(["timeout", "timeout"]);
    await expectCode(h.generate("s", "p"), "gemini_timeout");
    assert.ok(h.run.elapsedMs() <= REPORT_TOTAL_BUDGET_MS, `${h.run.elapsedMs()} ms`);
  });
});

describe("budgetedGenerate: the busy (503) retries are separate", () => {
  it("retries a 503 after 2 s then 5 s and does not count them as timeout retries", async () => {
    const h = harness([
      { takesMs: 500, error: new StatusError(503) },
      { takesMs: 500, error: new StatusError(503) },
      { takesMs: 500, text: "ok" },
    ]);
    assert.equal(await h.generate("s", "p"), "ok");
    assert.deepEqual(h.waits, [2_000, 5_000]);
    assert.equal(h.run.busyRetries, 2);
    assert.equal(h.run.timeoutRetries, 0);
  });

  it("gives up after three busy retries with gemini_unavailable", async () => {
    const busy = { takesMs: 100, error: new StatusError(503) };
    const h = harness([busy, busy, busy, busy, { takesMs: 1, text: "never" }]);
    await expectCode(h.generate("s", "p"), "gemini_unavailable", 502);
    assert.deepEqual(h.waits, [2_000, 5_000, 10_000]);
    assert.equal(h.limits.length, 4);
  });

  it("can use a timeout retry and busy retries in the same report", async () => {
    const h = harness(["timeout", { takesMs: 100, error: new StatusError(503) }, { takesMs: 100, text: "ok" }]);
    assert.equal(await h.generate("s", "p"), "ok");
    assert.equal(h.run.timeoutRetries, 1);
    assert.equal(h.run.busyRetries, 1);
  });

  it("counts the waits against the budget and stops with report_time_budget_exceeded when too little is left to wait and try again", async () => {
    const h = harness([{ takesMs: 25_000, error: new StatusError(503) }, { takesMs: 1, text: "never" }], { totalMs: 40_000 });
    // After the first call 15 s are left. A 2 s wait would leave 13 s, under the 15 s minimum.
    await expectCode(h.generate("s", "p"), "report_time_budget_exceeded", 504);
    assert.deepEqual(h.waits, []);
    assert.equal(h.limits.length, 1);
  });
});

describe("budgetedGenerate: other errors", () => {
  it("does not retry a rate limit (429), a bad key (401) or a network error", async () => {
    for (const [error, code] of [
      [new StatusError(429), "gemini_quota_exceeded"],
      [new StatusError(401), "gemini_auth"],
      [new Error("getaddrinfo ENOTFOUND"), "gemini_unreachable"],
    ] as const) {
      const h = harness([{ takesMs: 10, error }, { takesMs: 1, text: "never" }]);
      await expectCode(h.generate("s", "p"), code);
      assert.equal(h.limits.length, 1, code);
      assert.equal(h.run.timeoutRetries, 0);
    }
  });
});

describe("isTimeoutError", () => {
  it("recognises the SDK time-out, an abort, and an unexplained failure at the deadline", () => {
    assert.equal(isTimeoutError(new SdkTimeout(), 100, 120_000), true);
    assert.equal(isTimeoutError(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }), 100, 120_000), true);
    assert.equal(isTimeoutError(new Error("socket hang up"), 119_900, 120_000), true);
  });

  it("does not treat an HTTP error, an early network error or one of our own errors as a time-out", () => {
    assert.equal(isTimeoutError(new StatusError(504), 120_000, 120_000), false);
    assert.equal(isTimeoutError(new Error("getaddrinfo ENOTFOUND"), 40, 120_000), false);
    assert.equal(isTimeoutError(new ApiError(502, "gemini_unreachable", "x"), 120_000, 120_000), false);
  });
});

// ---- generateReport and the record of attempts ----

const fixtures = new URL("../../fixtures/", import.meta.url);
const readJson = (name: string) => JSON.parse(readFileSync(new URL(name, fixtures), "utf8"));
const transcript: string = readJson("presentation-transcript.json").text;
const qa = readJson("qa-transcript.json") as { turns: { role: string; message: string }[] };
const qaTranscript = qa.turns.map((t) => `${t.role === "agent" ? "Audience" : "Presenter"}: ${t.message}`).join("\n");
const good = JSON.stringify(readJson("report-output.json").output);
const input: EvaluationInput = {
  persona: "professor",
  background: "I am a student who SECRETBACKGROUNDWORD",
  slides: [{ page: 1, text: "SECRETSLIDEWORD CampusWatt" }],
  presentationTranscript: transcript,
  durationSecs: 62,
  wordsPerMinute: 160,
  qaTranscript,
  qaSource: "fixture",
  liveCoaching: null,
};

describe("the report under the budget", () => {
  it("records each call and each validation, with counts and timings only", async () => {
    const h = harness([{ takesMs: 40_000, text: "not json", usage: { thought: 900 } }, { takesMs: 55_000, text: good, usage: { thought: 1200 } }]);
    const { attempts } = await generateReport(input, h.generate, (_n, outcome, issueCount) => h.run.log({ kind: "validation", outcome, issueCount }, 0));
    assert.equal(attempts, 2);
    const log = h.run.attempts;
    assert.deepEqual(
      log.map((a) => `${a.kind}:${a.outcome}`),
      ["call:ok", "validation:malformed", "call:ok", "validation:ok"],
    );
    assert.equal(log[0]?.elapsedMs, 40_000);
    assert.equal(log[2]?.elapsedMs, 55_000);
    assert.equal(log[0]?.usage?.thoughtTokens, 900);
    assert.equal(log[1]?.issueCount, 1);
    assert.equal(log[0]?.geminiStatus, "completed");
  });

  it("shares one budget across the malformed retry: the second call gets only what is left", async () => {
    const h = harness([{ takesMs: 100_000, text: "not json" }, { takesMs: 10_000, text: good }]);
    await generateReport(input, h.generate);
    assert.equal(h.limits[0], REPORT_ATTEMPT_MAX_MS);
    assert.equal(h.limits[1], REPORT_ATTEMPT_MAX_MS, "170 s are left, so the per-call maximum applies");
    const h2 = harness([{ takesMs: 119_000, text: "not json" }, { takesMs: 10_000, text: good }]);
    h2.advance(60_000);
    await generateReport(input, h2.generate);
    assert.equal(h2.limits[1], REPORT_TOTAL_BUDGET_MS - 60_000 - 119_000, "the second call is cut to what is left");
  });

  it("ends with report_time_budget_exceeded when malformed output leaves too little time for the second call", async () => {
    const h = harness([{ takesMs: 110_000, text: "not json" }, { takesMs: 1, text: good }]);
    h.advance(REPORT_TOTAL_BUDGET_MS - 110_000 - (REPORT_MIN_ATTEMPT_MS - 1));
    await expectCode(generateReport(input, h.generate), "report_time_budget_exceeded", 504);
  });

  it("still reports malformed output after two answers, as before", async () => {
    const h = harness([{ takesMs: 1, text: "nope" }, { takesMs: 1, text: "nope" }]);
    await assert.rejects(generateReport(input, h.generate), (err: unknown) => err instanceof MalformedReportError);
  });

  it("builds details that hold sizes, token counts and timings but no presenter content", async () => {
    const h = harness([{ takesMs: 41_000, text: good, usage: { thought: 2000 } }]);
    await generateReport(input, h.generate, (_n, outcome, issueCount) => h.run.log({ kind: "validation", outcome, issueCount }, 0));
    const diagnostics = buildDiagnostics(input, h.run, "gemini-test");
    const text = JSON.stringify(diagnostics);
    for (const secret of ["SECRETBACKGROUNDWORD", "SECRETSLIDEWORD", "CampusWatt", transcript.slice(0, 40), qaTranscript.slice(0, 40)]) {
      assert.ok(!text.includes(secret), `the details contain: ${secret.slice(0, 20)}`);
    }
    assert.equal(diagnostics.model, "gemini-test");
    assert.equal(diagnostics.input.presentationTranscript.chars, transcript.length);
    assert.equal(diagnostics.input.presentationTranscript.words, transcript.split(/\s+/).filter(Boolean).length);
    assert.equal(diagnostics.input.slides.count, 1);
    assert.equal(diagnostics.input.coachingLog, null);
    assert.equal(diagnostics.budget.totalMs, REPORT_TOTAL_BUDGET_MS);
    assert.equal(diagnostics.attempts[0]?.usage?.thoughtTokens, 2000);
    assert.ok(diagnostics.input.prompt.userChars > transcript.length);
    // Only these kinds of values appear: numbers, null, short code strings.
    const walk = (v: unknown): void => {
      if (v === null || typeof v === "number" || typeof v === "boolean") return;
      if (typeof v === "string") return assert.ok(v.length < 60, `a long string in the details: ${v.slice(0, 30)}`);
      if (Array.isArray(v)) return v.forEach(walk);
      Object.values(v as object).forEach(walk);
    };
    walk(diagnostics);
  });
});
