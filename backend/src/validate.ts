import { ApiError } from "./errors.js";
import type { Slide } from "./personas.js";

export const LIMITS = { slides: 200, slideChars: 40_000, background: 2_000, transcript: 60_000 };

export function parseSlides(value: unknown): Slide[] {
  if (!Array.isArray(value)) throw new ApiError(400, "invalid_slides", "'slides' must be an array of { page, text }.");
  if (value.length > LIMITS.slides) throw new ApiError(400, "too_many_slides", `At most ${LIMITS.slides} slides are supported.`);
  const slides = value.map((item): Slide => {
    const s = item as { page?: unknown; text?: unknown };
    if (typeof s?.page !== "number" || typeof s?.text !== "string") {
      throw new ApiError(400, "invalid_slides", "Each slide needs a numeric 'page' and a string 'text'.");
    }
    return { page: s.page, text: s.text };
  });
  if (slides.reduce((n, s) => n + s.text.length, 0) > LIMITS.slideChars) {
    throw new ApiError(413, "slides_too_long", `Slide text is longer than ${LIMITS.slideChars} characters.`);
  }
  return slides;
}

export function optionalString(value: unknown, field: string, max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ApiError(400, "invalid_field", `'${field}' must be a string.`);
  if (value.length > max) throw new ApiError(413, "field_too_long", `'${field}' is longer than ${max} characters.`);
  return value;
}
