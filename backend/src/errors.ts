import type { NextFunction, Request, Response as ExpressResponse } from "express";
import { redact } from "./config.js";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly detail?: string,
    /** Counts and timings only, never content (see reportDiagnostics.ts). Sent to the page so the owner can paste it back. */
    public readonly diagnostics?: unknown,
  ) {
    super(message);
  }
}

export function errorHandler(err: unknown, _req: Request, res: ExpressResponse, _next: NextFunction): void {
  if (err instanceof ApiError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.detail ? { detail: redact(err.detail).slice(0, 400) } : {}),
        ...(err.diagnostics !== undefined ? { diagnostics: err.diagnostics } : {}),
      },
    });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: { code: "invalid_json", message: "The request body is not valid JSON." } });
    return;
  }
  if ((err as { type?: unknown })?.type === "entity.too.large") {
    res.status(413).json({ error: { code: "payload_too_large", message: "The request is too large. Use a shorter deck or presentation." } });
    return;
  }
  // Only the error class name is logged: messages could contain presenter content.
  console.error("Unhandled error:", err instanceof Error ? err.name : typeof err);
  res.status(500).json({ error: { code: "internal_error", message: "Something went wrong on the server." } });
}

/** Pulls a short human-readable message out of an ElevenLabs error body without echoing the whole payload. */
export async function upstreamDetail(res: Response): Promise<string> {
  return (await upstreamInfo(res)).message;
}

export interface UpstreamInfo {
  /** The `detail.status` machine code ElevenLabs sends on some errors, such as "quota_exceeded". */
  status?: string;
  message: string;
}

/** Reads an ElevenLabs error body into a short message plus its `detail.status` code when there is one. */
export async function upstreamInfo(res: Response): Promise<UpstreamInfo> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "detail" in body) {
      const detail = (body as { detail: unknown }).detail;
      if (typeof detail === "string") return { message: detail };
      if (detail && typeof detail === "object" && !Array.isArray(detail)) {
        const d = detail as { status?: unknown; message?: unknown };
        const status = typeof d.status === "string" ? d.status : undefined;
        if (typeof d.message === "string") return { status, message: d.message };
        if (status) return { status, message: status };
      }
      if (Array.isArray(detail) && detail[0] && typeof detail[0] === "object" && "msg" in detail[0]) {
        return { message: String((detail[0] as { msg: unknown }).msg) };
      }
    }
  } catch {
    // fall through
  }
  return { message: `HTTP ${res.status}` };
}

/** ElevenLabs reports an exhausted quota as HTTP 401 with `detail.status` "quota_exceeded", so check this before treating a 401 as a bad key. */
export function isQuotaError(info: UpstreamInfo): boolean {
  return info.status === "quota_exceeded" || /quota/i.test(info.message);
}

export const QUOTA_MESSAGE =
  "Your ElevenLabs quota is used up, so this request was refused. Wait for the quota to reset or upgrade the plan, then retry. Fixture mode lets you test without credits.";
