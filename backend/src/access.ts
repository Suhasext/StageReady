import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ApiError } from "./errors.js";

/**
 * The shared demo access code (Vercel demo only, PRD v2.1). One code, no accounts, nothing stored.
 * When DEMO_ACCESS_CODE is set, every /api route except /api/health needs it in the `x-demo-code` header.
 * When it is not set, local development behaves as before. A deployed backend without a code refuses instead of staying open.
 */
export const ACCESS_HEADER = "x-demo-code";

export function demoAccessCode(): string | undefined {
  return process.env.DEMO_ACCESS_CODE?.trim() || undefined;
}

/** True on Vercel (VERCEL is set) or when NODE_ENV is production. Local `npm run dev` is neither. */
export function isDeployed(): boolean {
  return Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production";
}

/** Constant-time comparison. Both sides are hashed first, so the lengths always match and the timing does not reveal the code's length. */
export function codesMatch(supplied: string, expected: string): boolean {
  const a = createHash("sha256").update(supplied).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export type AccessDecision = { allowed: true } | { allowed: false; status: 401 | 503; code: string; message: string };

/** The access rule as a pure function, so it can be tested without a server. */
export function checkAccess(header: string | string[] | undefined, configured: string | undefined, deployed: boolean): AccessDecision {
  if (!configured) {
    if (!deployed) return { allowed: true };
    return {
      allowed: false,
      status: 503,
      code: "access_code_not_configured",
      message: "This deployment has no demo access code set (DEMO_ACCESS_CODE), so it refuses requests. Set it in the Vercel project's environment variables and redeploy.",
    };
  }
  const supplied = Array.isArray(header) ? header[0] : header;
  if (!supplied || !supplied.trim()) {
    return { allowed: false, status: 401, code: "access_code_required", message: "Enter the demo access code to use this feature." };
  }
  if (!codesMatch(supplied.trim(), configured)) {
    return { allowed: false, status: 401, code: "access_code_invalid", message: "That access code was not accepted. Check it and try again." };
  }
  return { allowed: true };
}

/**
 * Guards the whole /api tree (mounted after /api/health). New routes are covered by default.
 * The one exception: /api/evaluate with `fixture: true` replays a saved report and never calls Gemini, so it spends nothing.
 */
export function requireDemoAccess(req: Request, _res: Response, next: NextFunction): void {
  if (req.method === "POST" && req.path === "/evaluate" && (req.body as { fixture?: unknown } | undefined)?.fixture === true) {
    next();
    return;
  }
  const decision = checkAccess(req.header(ACCESS_HEADER), demoAccessCode(), isDeployed());
  if (decision.allowed) {
    next();
    return;
  }
  next(new ApiError(decision.status, decision.code, decision.message));
}
