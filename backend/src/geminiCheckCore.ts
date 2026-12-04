import { GEMINI_THINKING_LEVELS, type ThinkingSetting } from "./config.js";
import { ApiError } from "./errors.js";
import { geminiError, type RawCall, type RawResult, type ThinkingChoice } from "./gemini.js";
import { buildEvaluationInput, buildSystemInstruction, reportJsonSchemaFor, type EvaluationInput } from "./report.js";
import { isTimeoutError } from "./reportBudget.js";

// The logic of `npm run gemini-check` (src/gemini-check.ts): four small calls that show where the report call gets slow.
// DUMMY data only, and only timings and counts are ever printed. No model output, no error text from a model, no key.

/** Each step may take this long. */
export const CHECK_STEP_TIMEOUT_MS = 60_000;
/** The dummy report prompt (system plus user text) is built to be about this many characters, like the real one that timed out. */
export const DUMMY_PROMPT_CHARS = 14_000;

export interface CheckStep {
  id: "a" | "b" | "c" | "d";
  label: string;
  system: string;
  prompt: string;
  /** The JSON schema sent as response_format, or null for a plain-text answer. */
  schema: object | null;
  thinking: ThinkingChoice;
}

export interface StepResult {
  step: CheckStep["id"];
  label: string;
  model: string;
  elapsedMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  thoughtTokens: number | null;
  /** ok, timeout, or error:<code>. Never any model text. */
  outcome: string;
  /** Characters of output and whether it parsed as JSON. Counts only. */
  outputChars: number | null;
  jsonValid: boolean | null;
}

// ---- Dummy data ----

const TOPIC_SENTENCES = [
  "The prototype sorts small parcels by colour and weight using a camera above a short belt.",
  "We tested it on three hundred parcels over two weeks in a rented storage room.",
  "Most parcels went to the right bin, and the mistakes came from crumpled labels.",
  "A second camera angle cut the mistakes by about a third in the later tests.",
  "The belt speed is set by a small controller that slows down when the camera is unsure.",
  "Each bin has a light that turns green when it is full and ready to be emptied.",
  "The cost of the parts is low, and most of them can be bought from ordinary shops.",
  "A volunteer can learn to refill and reset the machine in about ten minutes.",
  "The next step is to try the machine in a real depot for a full week.",
  "We still need to measure how it behaves when the lighting changes during the day.",
];

const QUESTION_SENTENCES = [
  "How did you decide how many parcels to test before drawing a conclusion?",
  "What happens when two parcels arrive on the belt at the same moment?",
  "Why did you pick colour and weight, and not the shape of the parcel?",
  "Who would be responsible for fixing the machine if the camera fails?",
  "What would change in your design if the depot handled ten times the volume?",
];

const ANSWER_SENTENCES = [
  "We counted the mistakes in each batch and compared the batches with each other.",
  "The controller slows the belt and lets one parcel pass before the next.",
  "Colour and weight were the cheapest signals to measure reliably in our tests.",
  "The depot would train two volunteers, and we would write a one page guide.",
  "We would add more bins and a second belt, and we would test again from the start.",
];

/** Repeats `pool` in order until the text reaches `chars` characters, then cuts at a word boundary. Deterministic. */
function fill(pool: readonly string[], chars: number, join: string): string {
  let text = "";
  for (let i = 0; text.length < chars; i++) text += (text ? join : "") + pool[i % pool.length];
  if (text.length <= chars) return text;
  const cut = text.lastIndexOf(" ", chars);
  return text.slice(0, cut > 0 ? cut : chars);
}

function qaDummy(chars: number): string {
  const lines: string[] = [];
  let length = 0;
  for (let i = 0; length < chars; i++) {
    const asked = `Audience: ${QUESTION_SENTENCES[i % QUESTION_SENTENCES.length]}`;
    const answered = `Presenter: ${ANSWER_SENTENCES[i % ANSWER_SENTENCES.length]}`;
    lines.push(asked, answered);
    length += asked.length + answered.length + 2;
  }
  const text = lines.join("\n");
  if (text.length <= chars) return text;
  const cut = text.lastIndexOf(" ", chars);
  return text.slice(0, cut > 0 ? cut : chars);
}

/** An evaluation input made of invented text about a fictional parcel sorter. It contains nothing from a real session. */
export function buildDummyInput(userChars: number): EvaluationInput {
  // Rough shares of the user text: slides, background, talk, Q&A. The rest is the fixed wording around them.
  const slideCount = 6;
  const slides = Array.from({ length: slideCount }, (_, i) => ({
    page: i + 1,
    text: fill(TOPIC_SENTENCES.slice(i, i + 3), Math.floor((userChars * 0.08) / slideCount), " "),
  }));
  return {
    persona: "professor",
    background: fill(["I am a student presenting a small engineering project about sorting parcels."], Math.floor(userChars * 0.03), " "),
    slides,
    presentationTranscript: fill(TOPIC_SENTENCES, Math.floor(userChars * 0.42), " "),
    qaTranscript: qaDummy(Math.floor(userChars * 0.36)),
    durationSecs: 300,
    wordsPerMinute: 140,
    qaSource: "history",
    liveCoaching: null,
  };
}

/** The dummy input and its prompts, sized so that system plus user text is about `totalChars`. */
export function buildDummyPrompt(totalChars: number = DUMMY_PROMPT_CHARS) {
  const system = buildSystemInstruction("professor", false);
  // Two passes: build once, then scale the text so the total lands on the target.
  let userChars = totalChars - system.length;
  let input = buildDummyInput(userChars);
  for (let pass = 0; pass < 3; pass++) {
    const actual = system.length + buildEvaluationInput(input).length;
    if (Math.abs(actual - totalChars) <= totalChars * 0.01) break;
    userChars += totalChars - actual;
    input = buildDummyInput(userChars);
  }
  const user = buildEvaluationInput(input);
  return { input, system, user, totalChars: system.length + user.length };
}

export function buildSteps(totalChars: number = DUMMY_PROMPT_CHARS): CheckStep[] {
  const dummy = buildDummyPrompt(totalChars);
  const schema = reportJsonSchemaFor(dummy.input);
  const trivialSystem = "Answer in one short line.";
  const trivialPrompt = "Say that you are ready.";
  return [
    { id: "a", label: "trivial prompt, no schema", system: trivialSystem, prompt: trivialPrompt, schema: null, thinking: null },
    { id: "b", label: "trivial prompt, report schema", system: trivialSystem, prompt: trivialPrompt, schema, thinking: null },
    { id: "c", label: "dummy ~14k chars, report schema, default thinking", system: dummy.system, prompt: dummy.user, schema, thinking: null },
    { id: "d", label: "dummy ~14k chars, report schema, thinking low", system: dummy.system, prompt: dummy.user, schema, thinking: "low" },
  ];
}

// ---- Running ----

export interface RunOptions {
  steps: CheckStep[];
  model: string;
  /** Makes one call for a step with the given time limit. */
  call: (step: CheckStep, timeoutMs: number) => Promise<RawResult>;
  now?: () => number;
  timeoutMs?: number;
  onResult?: (result: StepResult) => void;
  /** Carry on after a failed step, so a later step can be compared. The default stops at the first failure. */
  keepGoing?: boolean;
}

function outcomeFor(err: unknown, elapsedMs: number, timeoutMs: number): string {
  if (isTimeoutError(err, elapsedMs, timeoutMs)) return "timeout";
  const mapped = err instanceof ApiError ? err : geminiError(err);
  const http = typeof (err as { status?: unknown })?.status === "number" ? ` (HTTP ${(err as { status: number }).status})` : "";
  return `error:${mapped.code}${http}`;
}

/** Runs the steps in order and stops at the first one that does not end in ok (unless keepGoing is set). `stoppedAt` is the first failure. */
export async function runChecks(options: RunOptions): Promise<{ results: StepResult[]; stoppedAt: StepResult | null }> {
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? CHECK_STEP_TIMEOUT_MS;
  const results: StepResult[] = [];
  let firstFailure: StepResult | null = null;
  for (const step of options.steps) {
    const started = now();
    let result: StepResult;
    try {
      const raw = await options.call(step, timeoutMs);
      const elapsedMs = now() - started;
      let jsonValid: boolean | null = null;
      if (step.schema) {
        try {
          JSON.parse(raw.text);
          jsonValid = true;
        } catch {
          jsonValid = false;
        }
      }
      // A finished call whose answer was cut short or is not the JSON that was asked for is reported, not hidden.
      const incomplete = raw.geminiStatus !== undefined && raw.geminiStatus !== "completed";
      const outcome = incomplete ? `incomplete (status ${raw.geminiStatus})` : jsonValid === false ? "ok, but not valid JSON" : "ok";
      result = {
        step: step.id,
        label: step.label,
        model: options.model,
        elapsedMs,
        inputTokens: raw.usage?.inputTokens ?? null,
        outputTokens: raw.usage?.outputTokens ?? null,
        thoughtTokens: raw.usage?.thoughtTokens ?? null,
        outcome,
        outputChars: raw.text.length,
        jsonValid,
      };
    } catch (err) {
      const elapsedMs = now() - started;
      result = {
        step: step.id,
        label: step.label,
        model: options.model,
        elapsedMs,
        inputTokens: null,
        outputTokens: null,
        thoughtTokens: null,
        outcome: outcomeFor(err, elapsedMs, timeoutMs),
        outputChars: null,
        jsonValid: null,
      };
    }
    results.push(result);
    options.onResult?.(result);
    if (result.outcome !== "ok") {
      firstFailure ??= result;
      if (!options.keepGoing) return { results, stoppedAt: result };
    }
  }
  return { results, stoppedAt: firstFailure };
}

// ---- Printing (counts and timings only) ----

const count = (n: number | null) => (n === null ? "n/a" : n.toLocaleString("en-US"));

export function formatTable(results: StepResult[]): string {
  const rows = results.map((r) => [
    r.step,
    r.model,
    count(r.elapsedMs),
    count(r.inputTokens),
    count(r.outputTokens),
    count(r.thoughtTokens),
    r.outputChars === null ? r.outcome : `${r.outcome} (output ${count(r.outputChars)} chars${r.jsonValid === null ? "" : r.jsonValid ? ", JSON valid" : ", JSON NOT valid"})`,
  ]);
  const header = ["step", "model", "elapsed ms", "input tokens", "output tokens", "thinking tokens", "outcome"];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i]?.length ?? 0)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ").trimEnd();
  return [line(header), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

/** What the result suggests. It only reasons from the step that stopped the run. */
export function explain(results: StepResult[], stoppedAt: StepResult | null): string[] {
  if (!stoppedAt) {
    const c = results.find((r) => r.step === "c");
    const d = results.find((r) => r.step === "d");
    const lines = ["All four steps finished. Gemini can answer this prompt shape, so the failure in the app is not the model or the schema alone."];
    if (c && d) {
      const diff = c.elapsedMs - d.elapsedMs;
      lines.push(
        diff > 1000
          ? `Thinking "low" was ${count(diff)} ms faster than the default (${count(c.thoughtTokens)} against ${count(d.thoughtTokens)} thinking tokens). Setting GEMINI_THINKING_LEVEL=low would help.`
          : `Thinking "low" did not change the time much (${count(c.elapsedMs)} ms against ${count(d.elapsedMs)} ms), so thinking is probably not the cause.`,
      );
    }
    return lines;
  }
  const where: Record<StepResult["step"], string> = {
    a: "Even the trivial plain-text call failed. The problem is the model, the key, the quota, the network or the API itself, not the report schema or the prompt size. Try another model: npm run gemini-check -- --model=<other model id>.",
    b: "The plain call worked but the same trivial prompt with the report schema failed. The report schema (response_format) is the likely cause: the model may be struggling to produce output that fits it.",
    c: results.some((r) => r.step === "d")
      ? results.find((r) => r.step === "d")?.outcome === "ok"
        ? "The report-sized prompt failed with the default thinking level but finished with thinking low. Thinking is the likely cause: set GEMINI_THINKING_LEVEL=low."
        : "The report-sized prompt failed with both the default thinking level and thinking low. Thinking alone is not the cause. The prompt size, the output length or the report schema is."
      : "The trivial calls worked, including the schema, but the report-sized prompt failed with the default thinking level. Prompt size, output length or thinking is the likely cause. To also run step d (thinking low), run: npm run gemini-check -- --keep-going",
    d: "The default thinking level (step c) finished but thinking low failed. That is unusual. Run the check again to see if it repeats.",
  };
  return [`Stopped at step ${stoppedAt.step}: ${stoppedAt.outcome}.`, where[stoppedAt.step]];
}

export function introText(args: { model: string; modelSource: string; thinking: ThinkingSetting; keepGoing?: boolean }): string {
  const thinking = args.thinking.warning
    ? "set to a value that is not valid, so it is ignored in the app"
    : args.thinking.level
      ? `${args.thinking.level} (used by the app, but each step below sets its own level)`
      : "not set (the app uses the model's default)";
  return [
    "StageReady Gemini check",
    "=======================",
    "This uses your Gemini quota (the free tier, if that is your plan). It makes NO ElevenLabs calls and uses NO ElevenLabs credits.",
    "It sends DUMMY text about a fictional parcel sorter. Your own transcripts are never read or sent.",
    "It prints timings and counts only, never what the model wrote.",
    "",
    `Model: ${args.model} (${args.modelSource})`,
    `GEMINI_THINKING_LEVEL in the environment: ${thinking}. Allowed values: ${GEMINI_THINKING_LEVELS.join(", ")}.`,
    `Each step has a ${CHECK_STEP_TIMEOUT_MS / 1000} s time limit. ${args.keepGoing ? "The run carries on after a failed step (--keep-going)." : "The run stops at the first step that fails."}`,
    "",
  ].join("\n");
}

/** Reads `npm run gemini-check -- <model>` or `-- --model=<model>` or `-- --model <model>`. */
export function parseArgs(argv: string[]): { model?: string; help: boolean; keepGoing: boolean } {
  let model: string | undefined;
  let help = false;
  let keepGoing = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--keep-going") keepGoing = true;
    else if (arg.startsWith("--model=")) model = arg.slice("--model=".length).trim() || undefined;
    else if (arg === "--model") model = argv[++i]?.trim() || undefined;
    else if (!arg.startsWith("-") && model === undefined) model = arg.trim() || undefined;
  }
  return { model, help, keepGoing };
}

export const HELP_TEXT = [
  "Usage: npm run gemini-check [-- <model id>]",
  "       npm run gemini-check -- --model=<model id>",
  "       npm run gemini-check -- --keep-going     (carry on after a failed step)",
  "",
  "Runs four small Gemini calls with dummy data and prints timings and token counts. See the README, \"Gemini check\".",
].join("\n");
