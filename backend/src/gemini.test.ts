// Tests for the Gemini retry wrapper. A fake model call stands in for Gemini, so there is no network and no key.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COACH_JSON_SCHEMA, generateCoachComment, type CoachInput } from "./coachFeedback.js";
import { ApiError } from "./errors.js";
import { UNAVAILABLE_RETRY_DELAYS_MS, geminiError, withUnavailableRetry, type Generate } from "./gemini.js";

/** The @google/genai SDK errors carry the HTTP status as `status`. */
class StatusError extends Error {
  constructor(
    public readonly status: number,
    message = `HTTP ${status}`,
  ) {
    super(message);
  }
}

/** A fake model: each call takes the next step, which either throws or returns text. */
function fake(steps: (number | string | Error)[]) {
  const calls: { system: string; prompt: string }[] = [];
  const generate: Generate = async (system, prompt) => {
    calls.push({ system, prompt });
    const step = steps[calls.length - 1];
    if (step === undefined) throw new Error("the fake ran out of steps");
    if (typeof step === "number") throw new StatusError(step);
    if (step instanceof Error) throw step;
    return step;
  };
  return { generate, calls };
}

function recorder() {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
}

const expectApiError = async (promise: Promise<unknown>, code: string, status: number) => {
  await assert.rejects(promise, (err: unknown) => {
    assert.ok(err instanceof ApiError, "expected an ApiError");
    assert.equal(err.code, code);
    assert.equal(err.status, status);
    return true;
  });
};

describe("withUnavailableRetry", () => {
  it("uses waits of 2 s, 5 s and 10 s", () => {
    assert.deepEqual([...UNAVAILABLE_RETRY_DELAYS_MS], [2_000, 5_000, 10_000]);
  });

  it("returns at once when the first call works, without waiting", async () => {
    const { generate, calls } = fake(['{"ok":true}']);
    const r = recorder();
    assert.equal(await withUnavailableRetry(generate, undefined, r.sleep)("s", "p"), '{"ok":true}');
    assert.equal(calls.length, 1);
    assert.deepEqual(r.waits, []);
  });

  it("retries a 503 and succeeds, waiting 2 s then 5 s", async () => {
    const { generate, calls } = fake([503, 503, "done"]);
    const r = recorder();
    assert.equal(await withUnavailableRetry(generate, undefined, r.sleep)("s", "p"), "done");
    assert.equal(calls.length, 3);
    assert.deepEqual(r.waits, [2_000, 5_000]);
  });

  it("sends the same system instruction and prompt on every retry", async () => {
    const { generate, calls } = fake([500, "done"]);
    await withUnavailableRetry(generate, undefined, recorder().sleep)("the system", "the prompt");
    assert.deepEqual(calls[0], calls[1]);
  });

  it("gives up after three retries (four calls) with gemini_unavailable", async () => {
    const { generate, calls } = fake([503, 503, 503, 503, "never reached"]);
    const r = recorder();
    await expectApiError(withUnavailableRetry(generate, undefined, r.sleep)("s", "p"), "gemini_unavailable", 502);
    assert.equal(calls.length, 4);
    assert.deepEqual(r.waits, [2_000, 5_000, 10_000]);
  });

  it("does not retry a rate limit or quota error (429)", async () => {
    const { generate, calls } = fake([429, "never reached"]);
    const r = recorder();
    await expectApiError(withUnavailableRetry(generate, undefined, r.sleep)("s", "p"), "gemini_quota_exceeded", 429);
    assert.equal(calls.length, 1);
    assert.deepEqual(r.waits, []);
  });

  it("does not retry a bad key, a missing model, a rejected request or a network error", async () => {
    const cases: [number | Error, string][] = [
      [401, "gemini_auth"],
      [403, "gemini_auth"],
      [404, "gemini_model_not_found"],
      [400, "gemini_request_rejected"],
      [new Error("fetch failed"), "gemini_unreachable"],
    ];
    for (const [step, code] of cases) {
      const { generate, calls } = fake([step, "never reached"]);
      const r = recorder();
      await assert.rejects(withUnavailableRetry(generate, undefined, r.sleep)("s", "p"), (err: unknown) => err instanceof ApiError && err.code === code);
      assert.equal(calls.length, 1, code);
      assert.deepEqual(r.waits, [], code);
    }
  });

  it("recovers when a 503 is followed by a different error: that error is thrown at once", async () => {
    const { generate, calls } = fake([503, 429, "never reached"]);
    const r = recorder();
    await expectApiError(withUnavailableRetry(generate, undefined, r.sleep)("s", "p"), "gemini_quota_exceeded", 429);
    assert.equal(calls.length, 2);
    assert.deepEqual(r.waits, [2_000]);
  });

  it("maps a 5xx status other than 503 to gemini_unavailable too", () => {
    assert.equal(geminiError(new StatusError(500)).code, "gemini_unavailable");
    assert.equal(geminiError(new StatusError(503)).code, "gemini_unavailable");
    assert.equal(geminiError(new StatusError(429)).code, "gemini_quota_exceeded");
  });
});

describe("retry for unavailable and retry for malformed output are separate", () => {
  const input: CoachInput = {
    persona: "professor",
    background: "",
    slide: { page: 2, text: "Approach: per-room smart meters" },
    spokenText: "we put a sensor in every room",
    dwellSecs: 20,
    words: 30,
    wordsPerMinute: 90,
    reason: "pace_slow",
    maxFeedbackWords: 35,
  };
  const good = JSON.stringify({ speak: true, comment: "On slide 2, you spent a long time on the sensors. Move on to the cost sooner." });

  it("a 503, then malformed output, then a valid answer: two prompts rejected or retried, one wait", async () => {
    const { generate, calls } = fake([503, "not json", good]);
    const r = recorder();
    const result = await generateCoachComment(input, withUnavailableRetry(generate, undefined, r.sleep));
    assert.equal(result.attempts, 2);
    assert.equal(result.reply.speak, true);
    assert.equal(calls.length, 3);
    assert.deepEqual(r.waits, [2_000]);
    assert.match(calls[2]?.prompt ?? "", /previous answer was rejected/);
  });

  it("the schema sent to Gemini asks for the two fields", () => {
    assert.deepEqual([...COACH_JSON_SCHEMA.required], ["speak", "comment"]);
  });
});
