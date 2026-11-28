import type { NextFunction, Request, Response as ExpressResponse } from "express";
import { redact } from "./config.js";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly detail?: string,
  ) {
    super(message);
  }
}

export function errorHandler(err: unknown, _req: Request, res: ExpressResponse, _next: NextFunction): void {
  if (err instanceof ApiError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.detail ? { detail: redact(err.detail).slice(0, 400) } : {}) },
    });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: { code: "invalid_json", message: "The request body is not valid JSON." } });
    return;
  }
  res.status(500).json({ error: { code: "internal_error", message: "Something went wrong on the server." } });
}

/** Pulls a short human-readable message out of an ElevenLabs error body without echoing the whole payload. */
export async function upstreamDetail(res: Response): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "detail" in body) {
      const detail = (body as { detail: unknown }).detail;
      if (typeof detail === "string") return detail;
      if (detail && typeof detail === "object" && "message" in detail) {
        const message = (detail as { message: unknown }).message;
        if (typeof message === "string") return message;
      }
      if (Array.isArray(detail) && detail[0] && typeof detail[0] === "object" && "msg" in detail[0]) {
        return String((detail[0] as { msg: unknown }).msg);
      }
    }
  } catch {
    // fall through
  }
  return `HTTP ${res.status}`;
}
