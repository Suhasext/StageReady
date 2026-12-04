// Tests for the demo access code. No server and no network.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkAccess, codesMatch, requireDemoAccess } from "./access.js";
import { ApiError } from "./errors.js";

describe("checkAccess", () => {
  it("allows everything when no code is set and the backend is not deployed (local development)", () => {
    assert.deepEqual(checkAccess(undefined, undefined, false), { allowed: true });
    assert.deepEqual(checkAccess("anything", undefined, false), { allowed: true });
  });

  it("refuses with 503 when deployed without a code, so a missing variable never leaves the credits open", () => {
    const d = checkAccess("anything", undefined, true);
    assert.equal(d.allowed, false);
    if (!d.allowed) {
      assert.equal(d.status, 503);
      assert.equal(d.code, "access_code_not_configured");
    }
  });

  it("answers 401 access_code_required when the header is missing or blank", () => {
    for (const header of [undefined, "", "   "]) {
      const d = checkAccess(header, "s3cret-code", false);
      assert.equal(d.allowed, false);
      if (!d.allowed) {
        assert.equal(d.status, 401);
        assert.equal(d.code, "access_code_required");
      }
    }
  });

  it("answers 401 access_code_invalid for a wrong code, including one that is only a prefix or has extra characters", () => {
    for (const header of ["wrong", "s3cret-cod", "s3cret-code-and-more", "S3CRET-CODE"]) {
      const d = checkAccess(header, "s3cret-code", false);
      assert.equal(d.allowed, false);
      if (!d.allowed) {
        assert.equal(d.status, 401);
        assert.equal(d.code, "access_code_invalid");
      }
    }
  });

  it("accepts the right code, with surrounding whitespace ignored, and the first value if the header repeats", () => {
    assert.deepEqual(checkAccess("s3cret-code", "s3cret-code", true), { allowed: true });
    assert.deepEqual(checkAccess("  s3cret-code \n", "s3cret-code", false), { allowed: true });
    assert.deepEqual(checkAccess(["s3cret-code", "other"], "s3cret-code", false), { allowed: true });
  });

  it("never puts the configured code or the supplied code in a message", () => {
    const d = checkAccess("guess-123", "s3cret-code", false);
    assert.equal(d.allowed, false);
    if (!d.allowed) {
      assert.ok(!d.message.includes("s3cret-code"));
      assert.ok(!d.message.includes("guess-123"));
    }
  });
});

describe("codesMatch", () => {
  it("compares equal and different strings correctly, including different lengths", () => {
    assert.equal(codesMatch("abc", "abc"), true);
    assert.equal(codesMatch("abc", "abd"), false);
    assert.equal(codesMatch("abc", "abcd"), false);
    assert.equal(codesMatch("", "abc"), false);
  });

  it("is built on crypto.timingSafeEqual over fixed-length digests (the source is the evidence, timing itself is not measured)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("./access.ts", import.meta.url), "utf8");
    assert.match(source, /timingSafeEqual\(a, b\)/);
    assert.match(source, /createHash\("sha256"\)/);
    // No plain string comparison of the code anywhere.
    assert.doesNotMatch(source, /supplied\s*===\s*configured|configured\s*===\s*supplied|supplied\.trim\(\)\s*===|=== expected/);
  });
});

describe("requireDemoAccess", () => {
  function run(opts: { code?: string; header?: string; path?: string; method?: string; body?: unknown; deployed?: boolean }) {
    const before = { code: process.env.DEMO_ACCESS_CODE, vercel: process.env.VERCEL, node: process.env.NODE_ENV };
    if (opts.code === undefined) delete process.env.DEMO_ACCESS_CODE;
    else process.env.DEMO_ACCESS_CODE = opts.code;
    delete process.env.VERCEL;
    if (opts.deployed) process.env.VERCEL = "1";
    else delete process.env.NODE_ENV;
    try {
      let result: unknown = "not called";
      const req = {
        method: opts.method ?? "POST",
        path: opts.path ?? "/transcribe",
        body: opts.body,
        header: (name: string) => (name === "x-demo-code" ? opts.header : undefined),
      };
      requireDemoAccess(req as never, {} as never, (err?: unknown) => {
        result = err ?? "next";
      });
      return result;
    } finally {
      for (const [key, value] of [
        ["DEMO_ACCESS_CODE", before.code],
        ["VERCEL", before.vercel],
        ["NODE_ENV", before.node],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it("passes through when no code is set locally", () => {
    assert.equal(run({}), "next");
  });

  it("blocks a credit route without the code, and lets it through with the code", () => {
    const blocked = run({ code: "abc123", path: "/transcribe" });
    assert.ok(blocked instanceof ApiError);
    assert.equal((blocked as ApiError).code, "access_code_required");
    assert.equal(run({ code: "abc123", header: "abc123", path: "/transcribe" }), "next");
  });

  it("lets a fixture evaluate request through without the code, because it replays a saved report and spends nothing", () => {
    assert.equal(run({ code: "abc123", path: "/evaluate", body: { fixture: true } }), "next");
  });

  it("still blocks a real evaluate request, and treats fixture: 'true' (a string) as real", () => {
    for (const body of [{ fixture: false }, {}, undefined, { fixture: "true" }]) {
      const blocked = run({ code: "abc123", path: "/evaluate", body });
      assert.ok(blocked instanceof ApiError, JSON.stringify(body));
    }
  });

  it("does not let the fixture shortcut open any other route", () => {
    for (const path of ["/transcribe", "/agent/session", "/coach/speak", "/preflight", "/evaluate/other"]) {
      const blocked = run({ code: "abc123", path, body: { fixture: true } });
      assert.ok(blocked instanceof ApiError, path);
    }
    assert.ok(run({ code: "abc123", path: "/evaluate", method: "GET", body: { fixture: true } }) instanceof ApiError);
  });

  it("refuses with 503 when deployed with no code", () => {
    const blocked = run({ deployed: true });
    assert.ok(blocked instanceof ApiError);
    assert.equal((blocked as ApiError).status, 503);
  });
});
