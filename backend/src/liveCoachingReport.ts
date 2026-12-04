import * as z from "zod";
import { COACH_REASONS, type CoachReason } from "./coachFeedback.js";
import { ApiError } from "./errors.js";

// The Live coaching part of the feedback report (PRD FR-13). It is optional: a Silent session sends no coaching log,
// and its report is exactly as before. The section has no score and does not change overallScore.

export const COACHING_OPTIONS = ["every_slide", "on_problem"] as const;
const LOG_LIMITS = { comments: 100, commentChars: 600, slides: 200 };

export interface CoachingComment {
  slide: number;
  reason: CoachReason;
  /** Empty when the coach had nothing to add or the request failed. */
  comment: string;
  /** Seconds into the presentation. Null when unknown. */
  atSecs: number | null;
}

export interface CoachingSlideStat {
  slide: number;
  words: number;
  dwellSecs: number;
  wordsPerMinute: number | null;
}

export interface LiveCoachingInput {
  option: (typeof COACHING_OPTIONS)[number];
  comments: CoachingComment[];
  slides: CoachingSlideStat[];
}

const isWhole = (v: unknown, min: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min;
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const bad = (message: string) => new ApiError(400, "invalid_live_coaching", message);

/** Validates the optional `liveCoaching` field of /api/evaluate. Undefined or null means a Silent session. */
export function parseLiveCoaching(value: unknown): LiveCoachingInput | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw bad("'liveCoaching' must be an object.");
  const v = value as { option?: unknown; comments?: unknown; slides?: unknown };
  if (typeof v.option !== "string" || !(COACHING_OPTIONS as readonly string[]).includes(v.option)) {
    throw bad(`'liveCoaching.option' must be one of: ${COACHING_OPTIONS.join(", ")}.`);
  }
  if (!Array.isArray(v.comments) || !Array.isArray(v.slides)) throw bad("'liveCoaching.comments' and 'liveCoaching.slides' must be arrays.");
  if (v.comments.length > LOG_LIMITS.comments) throw new ApiError(413, "live_coaching_too_long", `At most ${LOG_LIMITS.comments} coaching comments are accepted.`);
  if (v.slides.length > LOG_LIMITS.slides) throw new ApiError(413, "live_coaching_too_long", `At most ${LOG_LIMITS.slides} slides are accepted.`);

  const comments = v.comments.map((item, i): CoachingComment => {
    const c = item as { slide?: unknown; reason?: unknown; comment?: unknown; atSecs?: unknown };
    if (!isWhole(c?.slide, 1)) throw bad(`'liveCoaching.comments[${i}].slide' must be a whole number from 1.`);
    if (typeof c.reason !== "string" || !(COACH_REASONS as readonly string[]).includes(c.reason)) {
      throw bad(`'liveCoaching.comments[${i}].reason' must be one of: ${COACH_REASONS.join(", ")}.`);
    }
    if (typeof c.comment !== "string") throw bad(`'liveCoaching.comments[${i}].comment' must be a string.`);
    if (c.comment.length > LOG_LIMITS.commentChars) {
      throw new ApiError(413, "live_coaching_too_long", `A coaching comment is longer than ${LOG_LIMITS.commentChars} characters.`);
    }
    return { slide: c.slide, reason: c.reason as CoachReason, comment: c.comment.trim(), atSecs: isNumber(c.atSecs) && c.atSecs >= 0 ? c.atSecs : null };
  });
  const slides = v.slides.map((item, i): CoachingSlideStat => {
    const s = item as { slide?: unknown; words?: unknown; dwellSecs?: unknown; wordsPerMinute?: unknown };
    if (!isWhole(s?.slide, 1)) throw bad(`'liveCoaching.slides[${i}].slide' must be a whole number from 1.`);
    if (!isWhole(s.words, 0)) throw bad(`'liveCoaching.slides[${i}].words' must be a whole number, zero or more.`);
    if (!isNumber(s.dwellSecs) || s.dwellSecs < 0) throw bad(`'liveCoaching.slides[${i}].dwellSecs' must be a number of seconds, zero or more.`);
    return { slide: s.slide, words: s.words, dwellSecs: s.dwellSecs, wordsPerMinute: isNumber(s.wordsPerMinute) && s.wordsPerMinute >= 0 ? s.wordsPerMinute : null };
  });
  return { option: v.option as LiveCoachingInput["option"], comments, slides };
}

// ---- The report section: JSON Schema for Gemini and a zod validator with the same shape ----

export const CHANGE_VALUES = ["improved", "no_change", "worse", "not_enough_data"] as const;

const changeJson = (what: string) => ({
  type: "object",
  description: what,
  properties: {
    change: { type: "string", enum: [...CHANGE_VALUES], description: "Use not_enough_data unless the log and transcript clearly show a change." },
    note: { type: "string", description: "One or two sentences that say what in the data supports this." },
  },
  required: ["change", "note"],
});

export const LIVE_COACHING_JSON_SCHEMA = {
  type: "object",
  description: "Live coaching only. Not scored. Based only on the LIVE COACHING LOG and the transcripts.",
  properties: {
    summary: { type: "string", description: "Two or three sentences on what the live coach flagged and how the presentation went after it." },
    flagged: { type: "array", description: "0 to 5 short items, one per thing the coach flagged. Empty if the coach made no comment.", items: { type: "string" } },
    paceAfterFeedback: changeJson("Whether the per-slide pace moved towards a normal pace on the slides after a pace comment."),
    clarityAfterFeedback: changeJson("Whether explanations became clearer on the slides after a jargon or clarity comment."),
    evidence: {
      type: "array",
      maxItems: 3,
      description: "0 to 3 short excerpts copied word for word from the presentation transcript, the Q&A transcript or a coaching comment in the log.",
      items: { type: "string" },
    },
  },
  required: ["summary", "flagged", "paceAfterFeedback", "clarityAfterFeedback", "evidence"],
} as const;

const prose = z.string().trim().min(1).max(2000);
const change = z.object({ change: z.enum(CHANGE_VALUES), note: prose });

export const liveCoachingSchema = z.object({
  summary: prose,
  flagged: z.array(prose),
  paceAfterFeedback: change,
  clarityAfterFeedback: change,
  evidence: z.array(z.string().trim().min(1)).max(3),
});
export type LiveCoachingReport = z.infer<typeof liveCoachingSchema>;

export const FLAGGED_CAP = 5;

/** Every text field of the section, for the checks that apply to all report prose. */
export function liveCoachingProse(s: LiveCoachingReport): string[] {
  return [s.summary, ...s.flagged, s.paceAfterFeedback.note, s.clarityAfterFeedback.note];
}

// ---- Prompt ----

const round = (n: number) => Math.round(n);

/** The coaching log as plain lines for the prompt. It goes inside a marked data section. */
export function coachingLogText(log: LiveCoachingInput): string {
  const option = log.option === "every_slide" ? "feedback allowed after every slide" : "feedback only when a problem was detected";
  const slides = log.slides
    .slice()
    .sort((a, b) => a.slide - b.slide)
    .map((s) => `Slide ${s.slide}: ${s.words} words, ${round(s.dwellSecs)} seconds on the slide, ${s.wordsPerMinute === null ? "pace not available" : `${round(s.wordsPerMinute)} words per minute`}`);
  const comments = log.comments.map(
    (c) =>
      `After slide ${c.slide}${c.atSecs === null ? "" : ` (at ${round(c.atSecs)} s)`}, reason ${c.reason}: ${c.comment ? `"${c.comment}"` : "(the coach said nothing)"}`,
  );
  return [`Coaching option: ${option}`, "", "Per-slide pace:", ...(slides.length ? slides : ["(none)"]), "", "Coaching comments, in order:", ...(comments.length ? comments : ["(none)"])].join("\n");
}

export const LIVE_COACHING_RULE =
  "11. This session used Live coaching: an AI coach gave short comments during the presentation. Fill liveCoaching from the LIVE COACHING LOG and the transcripts only. Summarise what the coach flagged. For paceAfterFeedback compare the per-slide pace before and after pace comments; for clarityAfterFeedback compare the explanations before and after jargon or clarity comments. Use not_enough_data when there were no such comments or too few slides afterwards. Do not give it a score. A comment in the log may be quoted as evidence, word for word without its quotation marks.";
