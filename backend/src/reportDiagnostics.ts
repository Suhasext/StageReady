import { geminiThinkingLevel } from "./config.js";
import { coachingLogText } from "./liveCoachingReport.js";
import { slideText } from "./personas.js";
import { buildEvaluationInput, buildSystemInstruction, type EvaluationInput } from "./report.js";
import type { ReportRun } from "./reportBudget.js";

// What the report endpoint tells the page about a run, so the owner can paste it back when something is slow or fails.
// COUNTS AND TIMINGS ONLY. Nothing here may contain a word the presenter said or a word on a slide (reportDiagnostics.test.ts checks it).

export interface TextSize {
  chars: number;
  words: number;
}

export const sizeOfText = (text: string): TextSize => ({ chars: text.length, words: text.split(/\s+/).filter(Boolean).length });

export function describeInput(input: EvaluationInput) {
  return {
    persona: input.persona,
    qaSource: input.qaSource,
    durationSecs: input.durationSecs === null ? null : Math.round(input.durationSecs),
    slides: { count: input.slides.length, ...sizeOfText(slideText(input.slides)) },
    background: sizeOfText(input.background),
    presentationTranscript: sizeOfText(input.presentationTranscript),
    qaTranscript: sizeOfText(input.qaTranscript),
    coachingLog: input.liveCoaching ? { comments: input.liveCoaching.comments.length, ...sizeOfText(coachingLogText(input.liveCoaching)) } : null,
    prompt: { systemChars: buildSystemInstruction(input.persona, Boolean(input.liveCoaching)).length, userChars: buildEvaluationInput(input).length },
  };
}

export function buildDiagnostics(input: EvaluationInput, run: ReportRun, model: string) {
  return {
    model,
    /** The thinking level sent with the call, or "default" when GEMINI_THINKING_LEVEL is unset (or ignored because it is not valid). */
    thinkingLevel: geminiThinkingLevel().level ?? "default",
    input: describeInput(input),
    budget: {
      totalMs: run.opts.totalMs,
      attemptMaxMs: run.opts.attemptMaxMs,
      minAttemptMs: run.opts.minAttemptMs,
      usedMs: run.elapsedMs(),
    },
    busyRetries: run.busyRetries,
    timeoutRetries: run.timeoutRetries,
    attempts: run.attempts,
  };
}
