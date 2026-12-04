// `npm run gemini-check`: a diagnostic you run yourself. It loads the environment the normal way (config.ts reads backend/.env at run time),
// so the key is never read by anyone else. It uses dummy data only and prints timings and counts only. See geminiCheckCore.ts.
import { geminiKey, geminiModel, geminiThinkingLevel } from "./config.js";
import { geminiRawCall } from "./gemini.js";
import { HELP_TEXT, buildSteps, formatTable, explain, introText, parseArgs, runChecks, CHECK_STEP_TIMEOUT_MS } from "./geminiCheckCore.js";

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(HELP_TEXT);
  process.exit(0);
}

const key = geminiKey();
if (!key) {
  console.log("GEMINI_API_KEY is not set. Put it in backend/.env (or set it in this shell), then run the command again. Nothing was sent.");
  process.exit(1);
}

// A model given on the command line wins over GEMINI_MODEL, for this run only. Nothing is written anywhere.
const modelSource = args.model ? "from the command line" : process.env.GEMINI_MODEL ? "from GEMINI_MODEL" : "the app's default";
if (args.model) process.env.GEMINI_MODEL = args.model;
const model = geminiModel();

console.log(introText({ model, modelSource, thinking: geminiThinkingLevel(), keepGoing: args.keepGoing }));

const steps = buildSteps();
const sizeNote = steps.find((s) => s.id === "c");
if (sizeNote) console.log(`The dummy report prompt is ${(sizeNote.system.length + sizeNote.prompt.length).toLocaleString("en-US")} characters (system ${sizeNote.system.length.toLocaleString("en-US")} + user ${sizeNote.prompt.length.toLocaleString("en-US")}).\n`);

const { results, stoppedAt } = await runChecks({
  steps,
  model,
  timeoutMs: CHECK_STEP_TIMEOUT_MS,
  keepGoing: args.keepGoing,
  // A hard stop a little after the SDK's own time limit, in case the SDK does not abort.
  call: (step, timeoutMs) => {
    const call = geminiRawCall(key, step.schema, { thinking: step.thinking })(step.system, step.prompt, timeoutMs);
    const guard = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Request timed out (hard stop of the check script)")), timeoutMs + 5_000).unref());
    return Promise.race([call, guard]);
  },
  onResult: (r) => console.log(`step ${r.step} (${r.label}): ${r.outcome} in ${r.elapsedMs.toLocaleString("en-US")} ms`),
});

console.log("\n" + formatTable(results) + "\n");
for (const line of explain(results, stoppedAt)) console.log(line);
console.log("\nPaste the table and the lines above back. They hold no model output and no key.");
process.exit(stoppedAt ? 1 : 0);
