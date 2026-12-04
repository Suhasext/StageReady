// Tests for `npm run gemini-check` and for GEMINI_THINKING_LEVEL. A fake call stands in for Gemini: no network, no key, no real waiting.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GEMINI_THINKING_LEVELS, geminiThinkingLevel } from "./config.js";
import { buildInteractionParams } from "./gemini.js";
import {
  CHECK_STEP_TIMEOUT_MS,
  DUMMY_PROMPT_CHARS,
  buildDummyPrompt,
  buildSteps,
  explain,
  formatTable,
  introText,
  parseArgs,
  runChecks,
  type CheckStep,
} from "./geminiCheckCore.js";
import type { RawResult } from "./gemini.js";
import { buildDiagnostics } from "./reportDiagnostics.js";
import { ReportRun } from "./reportBudget.js";
import { reportJsonSchemaFor } from "./report.js";

class SdkTimeout extends Error {
  constructor() {
    super("Request timed out. This is a client-side timeout.");
    this.name = "APIConnectionTimeoutError";
  }
}
class StatusError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
  }
}

const MODEL_SECRET = "TOPSECRETMODELOUTPUT";

/** A fake call that follows a script and moves a fake clock. */
function harness(script: (RawResult | Error | "timeout")[]) {
  let t = 0;
  const calls: { step: CheckStep; timeoutMs: number }[] = [];
  const call = async (step: CheckStep, timeoutMs: number): Promise<RawResult> => {
    calls.push({ step, timeoutMs });
    const next = script[calls.length - 1];
    if (next === undefined) throw new Error("the fake ran out of steps");
    t += next === "timeout" ? timeoutMs : 2_000;
    if (next === "timeout") throw new SdkTimeout();
    if (next instanceof Error) throw next;
    return next;
  };
  return { call, calls, now: () => t };
}

const ok = (over: Partial<RawResult> = {}): RawResult => ({
  text: JSON.stringify({ note: MODEL_SECRET }),
  usage: { inputTokens: 120, outputTokens: 80, thoughtTokens: 300, totalTokens: 500 },
  geminiStatus: "completed",
  ...over,
});

describe("the dummy prompt", () => {
  it("is about 14,000 characters, system plus user text", () => {
    const { totalChars } = buildDummyPrompt();
    assert.ok(Math.abs(totalChars - DUMMY_PROMPT_CHARS) <= DUMMY_PROMPT_CHARS * 0.02, `${totalChars}`);
  });

  it("is deterministic and invented (it names no real session)", () => {
    assert.equal(buildDummyPrompt().user, buildDummyPrompt().user);
    assert.match(buildDummyPrompt().user, /parcel/);
  });

  it("scales to another size", () => {
    const { totalChars } = buildDummyPrompt(6_000);
    assert.ok(Math.abs(totalChars - 6_000) <= 150, `${totalChars}`);
  });
});

describe("the four steps", () => {
  const steps = buildSteps();

  it("run in the order a, b, c, d", () => {
    assert.deepEqual(
      steps.map((s) => s.id),
      ["a", "b", "c", "d"],
    );
  });

  it("a has no schema, b has the report schema with a trivial prompt, c and d have the real report schema with the long prompt", () => {
    const [a, b, c, d] = steps;
    assert.equal(a?.schema, null);
    assert.ok(b?.schema && c?.schema && d?.schema);
    assert.deepEqual(b?.schema, reportJsonSchemaFor({ liveCoaching: null }));
    assert.deepEqual(c?.schema, b?.schema);
    assert.ok((b?.prompt.length ?? 0) < 100);
    assert.equal(c?.prompt, d?.prompt);
    assert.ok((c?.prompt.length ?? 0) > 10_000);
  });

  it("c uses the model's default thinking (forced, whatever the environment says) and d uses low", () => {
    assert.equal(steps[2]?.thinking, null);
    assert.equal(steps[3]?.thinking, "low");
    assert.equal(steps[0]?.thinking, null);
  });
});

describe("runChecks", () => {
  it("runs all four steps in order, each with a 60 s limit", async () => {
    const h = harness([ok(), ok(), ok(), ok()]);
    const { results, stoppedAt } = await runChecks({ steps: buildSteps(), model: "m", call: h.call, now: h.now });
    assert.equal(stoppedAt, null);
    assert.deepEqual(
      h.calls.map((c) => c.step.id),
      ["a", "b", "c", "d"],
    );
    assert.ok(h.calls.every((c) => c.timeoutMs === 60_000 && c.timeoutMs === CHECK_STEP_TIMEOUT_MS));
    assert.deepEqual(
      results.map((r) => r.elapsedMs),
      [2_000, 2_000, 2_000, 2_000],
    );
  });

  it("stops at the first failure and does not run the later steps", async () => {
    const h = harness([ok(), "timeout", ok(), ok()]);
    const { results, stoppedAt } = await runChecks({ steps: buildSteps(), model: "m", call: h.call, now: h.now });
    assert.equal(stoppedAt?.step, "b");
    assert.equal(stoppedAt?.outcome, "timeout");
    assert.equal(stoppedAt?.elapsedMs, 60_000);
    assert.equal(results.length, 2);
    assert.equal(h.calls.length, 2);
  });

  it("with keepGoing it runs every step and still reports the first failure", async () => {
    const h = harness(["timeout", ok(), "timeout", ok()]);
    const { results, stoppedAt } = await runChecks({ steps: buildSteps(), model: "m", call: h.call, now: h.now, keepGoing: true });
    assert.equal(results.length, 4);
    assert.equal(stoppedAt?.step, "a");
  });

  it("names the outcome: timeout, an error code with its HTTP status, or a cut-off answer", async () => {
    const quota = await runChecks({ steps: buildSteps().slice(0, 1), model: "m", call: harness([new StatusError(429)]).call, now: () => 0 });
    assert.equal(quota.stoppedAt?.outcome, "error:gemini_quota_exceeded (HTTP 429)");
    const missing = await runChecks({ steps: buildSteps().slice(0, 1), model: "m", call: harness([new StatusError(404)]).call, now: () => 0 });
    assert.equal(missing.stoppedAt?.outcome, "error:gemini_model_not_found (HTTP 404)");
    const cut = await runChecks({ steps: buildSteps().slice(0, 1), model: "m", call: harness([ok({ geminiStatus: "incomplete" })]).call, now: () => 0 });
    assert.equal(cut.stoppedAt?.outcome, "incomplete (status incomplete)");
    const notJson = await runChecks({ steps: buildSteps().slice(1, 2), model: "m", call: harness([ok({ text: "not json" })]).call, now: () => 0 });
    assert.equal(notJson.stoppedAt?.outcome, "ok, but not valid JSON");
  });

  it("records token counts and leaves n/a when Gemini gave none", async () => {
    const h = harness([ok({ usage: undefined })]);
    const { results } = await runChecks({ steps: buildSteps().slice(0, 1), model: "m", call: h.call, now: h.now });
    assert.equal(results[0]?.inputTokens, null);
    assert.match(formatTable(results), /n\/a/);
  });
});

describe("what is printed", () => {
  it("holds timings and counts only: never the model's text", async () => {
    const h = harness([ok(), ok(), ok(), ok()]);
    const { results, stoppedAt } = await runChecks({ steps: buildSteps(), model: "gemini-test", call: h.call, now: h.now });
    const printed = [introText({ model: "gemini-test", modelSource: "the app's default", thinking: geminiThinkingLevel("") }), formatTable(results), ...explain(results, stoppedAt)].join("\n");
    assert.ok(!printed.includes(MODEL_SECRET));
    assert.ok(!printed.includes("storage room") && !printed.includes("camera above"), "no dummy prompt text either");
    for (const word of ["step", "model", "elapsed ms", "input tokens", "output tokens", "thinking tokens", "outcome", "gemini-test"]) assert.ok(printed.includes(word), word);
  });

  it("says plainly that it uses free-tier quota, no ElevenLabs credits, and dummy data", () => {
    const text = introText({ model: "m", modelSource: "from the command line", thinking: geminiThinkingLevel("low") });
    assert.match(text, /Gemini quota/);
    assert.match(text, /free tier/);
    assert.match(text, /NO ElevenLabs calls and uses NO ElevenLabs credits/);
    assert.match(text, /DUMMY/);
    assert.match(text, /never what the model wrote/);
    assert.match(text, /60 s/);
  });

  it("explains a stop at each step without quoting anything from the model", () => {
    const base = { model: "m", elapsedMs: 60_000, inputTokens: null, outputTokens: null, thoughtTokens: null, outputChars: null, jsonValid: null, label: "" };
    for (const step of ["a", "b", "c", "d"] as const) {
      const r = { ...base, step, outcome: "timeout" };
      const lines = explain([r], r).join(" ");
      assert.match(lines, new RegExp(`Stopped at step ${step}`));
    }
    const c = { ...base, step: "c" as const, outcome: "timeout" };
    const dOk = { ...base, step: "d" as const, outcome: "ok", elapsedMs: 9_000 };
    assert.match(explain([c, dOk], c).join(" "), /GEMINI_THINKING_LEVEL=low/);
  });
});

describe("parseArgs", () => {
  it("reads a model as a plain argument, --model=x or --model x", () => {
    assert.equal(parseArgs(["gemini-3.6-flash"]).model, "gemini-3.6-flash");
    assert.equal(parseArgs(["--model=gemini-3.6-flash"]).model, "gemini-3.6-flash");
    assert.equal(parseArgs(["--model", "gemini-3.6-flash"]).model, "gemini-3.6-flash");
    assert.equal(parseArgs([]).model, undefined);
  });
  it("reads --keep-going and --help", () => {
    assert.deepEqual(parseArgs(["--keep-going"]), { model: undefined, help: false, keepGoing: true });
    assert.equal(parseArgs(["-h"]).help, true);
  });
});

describe("GEMINI_THINKING_LEVEL", () => {
  it("is unset by default, so behaviour is unchanged", () => {
    assert.deepEqual(geminiThinkingLevel(undefined), { level: undefined, warning: null });
    assert.deepEqual(geminiThinkingLevel(""), { level: undefined, warning: null });
    assert.deepEqual(geminiThinkingLevel("   "), { level: undefined, warning: null });
  });

  it("accepts low, medium and high, in any case and with spaces", () => {
    for (const level of GEMINI_THINKING_LEVELS) assert.equal(geminiThinkingLevel(level).level, level);
    assert.equal(geminiThinkingLevel(" HIGH ").level, "high");
  });

  it("ignores anything else with a clear message that does not repeat the value", () => {
    for (const bad of ["minimal", "xhigh", "none", "0", "low,high", "sk_1234567890abcdef"]) {
      const s = geminiThinkingLevel(bad);
      assert.equal(s.level, undefined, bad);
      assert.match(s.warning ?? "", /GEMINI_THINKING_LEVEL is not one of low, medium, high/);
      assert.ok(!(s.warning ?? "").includes(bad), "the bad value is not echoed");
    }
  });

  it("is sent as generation_config.thinking_level when set, and left out when not", () => {
    const base = { model: "m", system: "s", prompt: "p", schema: { type: "object" } };
    assert.deepEqual(buildInteractionParams({ ...base, thinking: "low" }).generation_config, { thinking_level: "low" });
    const none = buildInteractionParams({ ...base, thinking: null });
    assert.ok(!("generation_config" in none), "null forces the model default");
  });

  it("follows the environment when the call does not choose, and null overrides the environment", () => {
    const before = process.env.GEMINI_THINKING_LEVEL;
    try {
      process.env.GEMINI_THINKING_LEVEL = "high";
      const base = { model: "m", system: "s", prompt: "p", schema: { type: "object" } };
      assert.deepEqual(buildInteractionParams({ ...base, thinking: undefined }).generation_config, { thinking_level: "high" });
      assert.ok(!("generation_config" in buildInteractionParams({ ...base, thinking: null })));
      assert.deepEqual(buildInteractionParams({ ...base, thinking: "low" }).generation_config, { thinking_level: "low" });
      process.env.GEMINI_THINKING_LEVEL = "bogus";
      assert.ok(!("generation_config" in buildInteractionParams({ ...base, thinking: undefined })), "a bad value is ignored");
      delete process.env.GEMINI_THINKING_LEVEL;
      assert.ok(!("generation_config" in buildInteractionParams({ ...base, thinking: undefined })), "unset keeps today's request exactly");
    } finally {
      if (before === undefined) delete process.env.GEMINI_THINKING_LEVEL;
      else process.env.GEMINI_THINKING_LEVEL = before;
    }
  });

  it("keeps the rest of the request as it was: model, system, input, JSON response format, store false", () => {
    const params = buildInteractionParams({ model: "m", system: "s", prompt: "p", schema: { type: "object" }, thinking: undefined });
    assert.equal(params.model, "m");
    assert.equal(params.system_instruction, "s");
    assert.equal(params.input, "p");
    assert.deepEqual(params.response_format, { type: "text", mime_type: "application/json", schema: { type: "object" } });
    assert.equal(params.store, false);
    assert.ok(!("response_format" in buildInteractionParams({ model: "m", system: "s", prompt: "p", schema: null, thinking: null })));
  });

  it("shows up in the report details as the level, or as default", () => {
    const before = process.env.GEMINI_THINKING_LEVEL;
    const run = new ReportRun();
    const input = buildDummyPrompt(3_000).input;
    try {
      delete process.env.GEMINI_THINKING_LEVEL;
      assert.equal(buildDiagnostics(input, run, "m").thinkingLevel, "default");
      process.env.GEMINI_THINKING_LEVEL = "low";
      assert.equal(buildDiagnostics(input, run, "m").thinkingLevel, "low");
      process.env.GEMINI_THINKING_LEVEL = "nonsense";
      assert.equal(buildDiagnostics(input, run, "m").thinkingLevel, "default");
    } finally {
      if (before === undefined) delete process.env.GEMINI_THINKING_LEVEL;
      else process.env.GEMINI_THINKING_LEVEL = before;
    }
  });
});
