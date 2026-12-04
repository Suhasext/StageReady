# The report and the Gemini call

How the report is built (schema, Gemini call, checks, error codes), the one time budget, the diagnostics shown on the Report page, the optional thinking level and the `npm run gemini-check` diagnostic.

Back to the [README](../README.md).

## The feedback report (Milestone 6)

`POST /api/evaluate` takes the persona, background, slides, presentation transcript (tags stripped), duration, words per minute and the final Q&A transcript, and returns the report.

- **Gemini call:** `ai.interactions.create` from `@google/genai` 3.6.1 (the installed version), with `system_instruction`, `input`, `store: false` and `response_format: { type: "text", mime_type: "application/json", schema }`. This is the form the current [structured output docs](https://ai.google.dev/gemini-api/docs/structured-output) show. The older `response_mime_type` field is marked deprecated in the installed types and is not used. `temperature` is not sent, because the docs say Gemini 3.6+ and 4 ignore it.
- **One schema** in `backend/src/report.ts`: the JSON Schema sent to Gemini and a zod validator with the same shape. Four categories (`content`, `clarity`, `audienceReadiness`, `qaPerformance`), each with an integer `score` 0 to 10, `feedback` and 1 to 3 `evidence` excerpts. Plus `strengths`, `weaknesses`, `improvements` (`action`, `why`), `qaFeedback` (`question`, `answerSummary`, `assessment`) and `summary`.
- **Not from Gemini:** `overallScore` is the average of the four category scores, rounded to one decimal, computed by the backend. Delivery is `{ assessed, wordsPerMinute, note }` with no score. It is "Not assessed" when the pace is missing or not between 1 and 399 wpm. Any overall or Delivery score in Gemini's answer is dropped.
- **Checks beyond the schema:** the docs say `minLength`, `maxLength` and `uniqueItems` are not enforced by Gemini, while `minItems`, `maxItems`, `minimum` and `maximum` are. The backend also rejects an answer when an evidence excerpt is over 35 words or does not appear word for word in the two transcripts (case and punctuation ignored, "..." allowed between exact parts), or when the feedback mentions eye contact, body language, posture, gestures, facial expression or tone of voice.
- **Retry once:** if the answer fails validation, the backend asks once more, with the reasons (field names only) added to the prompt. If that fails too it returns `report_malformed` and the page shows an error, never a report.
- **One time budget (build step 8):** every Gemini attempt, wait and retry shares 270 s, one retry follows a time-out, and each call gets min(120 s, time left). See [Report timeout and diagnostics](#report-timeout-and-diagnostics-build-step-8).
- **Error codes:** `gemini_not_configured` (503), `gemini_quota_exceeded` (429), `gemini_auth`, `gemini_model_not_found`, `gemini_request_rejected`, `gemini_unavailable`, `gemini_unreachable`, `report_malformed` (502), and since step 8 `gemini_timeout` and `report_time_budget_exceeded` (504). Every answer carries `diagnostics` (counts and timings only). The Report page shows the message, a **Details** section and **Retry**, which sends the same session again.

## Report timeout and diagnostics (build step 8)

### Report timeout: what was found, what changed, what is not known

The owner's real run failed with `gemini_unreachable` after a 60 s timeout on a ~5 minute Q&A. No live call was made for this work, so the cause is **not measured yet**. What the code and docs show:

- **The old path hid a slow answer behind a network-sounding error.** Each attempt had a fixed 60 s SDK timeout. When the SDK gives up it throws `APIConnectionTimeoutError` ("Request timed out. This is a client-side timeout.") with no HTTP status, and the old mapping turned every status-less error into `gemini_unreachable` ("Could not reach Gemini (network error or timeout)"). So the message fits a call that simply ran past 60 s. It is consistent with that, not proof.
- **Likely driver: output plus thinking, not input.** A 5-minute Q&A is a few hundred words. The whole prompt (slides, background, both transcripts) is probably 3,000 to 8,000 tokens, far under the model's 1,048,576 input limit. The answer is a long JSON (four categories with feedback and evidence, up to 8 question reviews, up to 5 strengths, weaknesses and improvements; the saved fixture report is 5.2 kB, about 1,300 tokens, for a much shorter session). On top of that `gemini-3.8-flash` thinks by default. These are estimates. The new details record the real input sizes and the real thought and output token counts, which will settle it.

Verified in the **installed types** (`@google/genai` 3.6.1, `genai.d.ts`):
- `interactions.create(params, options)` takes `options.timeout` (milliseconds) and `options.maxRetries`.
- `generation_config` accepts `max_output_tokens` and `thinking_level` (`"minimal" | "low" | "medium" | "high" | "xhigh"`).
- The returned interaction has `usage` with `total_input_tokens`, `total_output_tokens`, `total_thought_tokens`, `total_tokens`, and a `status` (it is `incomplete` when `max_output_tokens` cuts the answer).

Verified in the **Gemini docs** (https://aistudio.google.com/docs/thinking and https://aistudio.google.com/docs/models/gemini-3.8-flash; `ai.google.dev` redirects to `aistudio.google.com`):
- `gemini-3.8-flash`: thinking is on by default at `medium`. Supported levels are `low`, `medium`, `high`. `minimal` is **not** supported on this model.
- `max_output_tokens` counts thinking tokens. Reaching it ends the answer with status `incomplete` and truncated or empty output, and the docs advise lowering `thinking_level` rather than setting a small `max_output_tokens`.
- Token limits: input 1,048,576, output 65,536.

**Not verified:** how long this model takes for this prompt, how many thought tokens it spends, and whether the 60 s limit was hit by thinking, by output length or by Gemini being slow that minute. No setting was changed: not the model, not `thinking_level`, not `max_output_tokens`.

What changed:
- **Diagnostics (counts and timings only).** Every `/api/evaluate` answer, success or error, now carries `diagnostics`: the model id; input size per section in characters and words (slides with slide count, background, presentation transcript, Q&A transcript, coaching log with comment count, the prompt's total characters); the budget used; and every attempt in order with its start offset, elapsed time, time limit given, outcome (`ok`, `timeout`, `unavailable`, an error code, `fixture`), HTTP status when there was one, Gemini token counts (input, output, thought, total) and Gemini's status. Validation results appear as their own entries with only the number of rules broken. A test checks that marker words from the background, slides and transcripts never appear in the details, and that every string in them is short. Nothing with content is logged.
- **Report page.** An error shows the code and a **Details** section (the same text, with a **Copy details** button). A finished report has a collapsed **Report timing details** with the same numbers for a successful run, so a slow success is measurable too.
- **One total time budget** (all constants in `backend/src/config.ts`): `REPORT_TOTAL_BUDGET_MS` 270 s (Vercel Hobby allows 300 s; 30 s are kept back), `REPORT_ATTEMPT_MAX_MS` 120 s, `REPORT_MIN_ATTEMPT_MS` 15 s, `REPORT_TIMEOUT_RETRIES` 1. Each call gets the lesser of 120 s and what is left. No call starts with under 15 s left. The waits between busy retries come out of the same budget.
- **Three retries, kept apart:** a timeout is retried once for the whole report (new code on a second timeout: `gemini_timeout`, 504); busy answers (5xx) keep their 3 retries after 2, 5 and 10 s; malformed output keeps its one extra call. When the budget runs out the error is `report_time_budget_exceeded` (504) with a message that says so. The old codes are unchanged. The old fixed 60 s limit is gone: the first call may now take up to 120 s.
- **Tests (no network):** `backend/src/reportBudget.test.ts` uses a fake clock and a fake Gemini call. It covers the constants fitting 300 s, the per-call limit being derived from what is left, a timeout retried exactly once (and once per report, not once per call), busy retries counted separately and paid for from the budget, the budget error, other errors not retried, and the diagnostics holding no content.

**Not built, needs your approval.** If the first details show that thought or output tokens dominate, the smallest options are, in order:
1. Report-only `thinking_level: "low"` through an optional `GEMINI_THINKING_LEVEL` variable (one setting, no split). **Built in step 9 as an optional setting that is off by default, and it applies to the coach too.** The docs list `low` for this model. It may change the depth of the feedback, so it should be tried on a few real sessions.
2. If that is not enough, the smallest split: two calls at the same time. Call A returns the four scored categories and the summary. Call B returns `qaFeedback`, `strengths`, `weaknesses`, `improvements` and, for Live coaching, the coaching section. Each answer is about half as long and is validated on its own, and the backend merges them. A needs both transcripts and slides, and B needs both too, so input tokens double (small). If either call fails the report fails. It would use the same total budget.

### Retry and "Back to Q&A" on the Report page (confirmed, nothing to fix)

- **Retry does not clear anything.** It calls the same function with the setup, presentation transcript and Q&A result still in `App` memory. Confirmed in the browser with a test proxy that turned the first `/api/evaluate` answer into a 504 carrying the real details: the error page showed the code and Details, **Retry** produced the report from the same session, and the transcripts were untouched.
- **Back to Q&A after a finished Q&A shows the finished transcript, not a restart.** Confirmed in the browser: "Q&A complete", the full transcript and **Generate report** are shown again.

## Gemini check and GEMINI_THINKING_LEVEL (build step 9)

The report call timed out twice at 120 s with no HTTP error, on a prompt of about 14,000 characters, and a real Gemini report has never succeeded in this project. Nothing here was measured against Gemini: no live call was made. This step adds one setting and one tool so the cause can be found with a few real calls that you run yourself.

### GEMINI_THINKING_LEVEL

- **Optional.** `low`, `medium` or `high` (any case). **Unset means exactly today's behaviour**: nothing is added to the request.
- **Where it applies:** the report call and the coach comment calls (both go through `geminiRawCall`). It is sent as `generation_config.thinking_level` in the `interactions.create` request. The installed `@google/genai` 3.6.1 types show `generation_config.thinking_level` with the values `minimal`, `low`, `medium`, `high`, `xhigh`. The current Gemini docs (https://aistudio.google.com/docs/thinking) list `low`, `medium` and `high` for `gemini-3.8-flash`, which thinks at `medium` by default, and say `minimal` is not supported on it. So only those three are accepted.
- **Bad values are ignored, not fatal.** Any other value is dropped, the model's default is used, and the message "GEMINI_THINKING_LEVEL is not one of low, medium, high, so it is ignored…" is shown in three places: a warning in the backend console at start-up, `warnings` in `/api/preflight`, and the report details, which say `thinkingLevel: "default"`. The message never repeats the bad value. Ignoring was chosen over rejecting so that a typo cannot stop every report and every coach comment.
- **Visible in the details.** Every report's diagnostics now has `thinkingLevel` (`"low"`, `"medium"`, `"high"` or `"default"`).
- **Documented in** `backend/.env.example`, in the environment variable table of [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md), and in PRD Section 6.
- **Not verified live:** that the API accepts `thinking_level` on this model with `response_format` together, and what it does to the quality of the report. The check below tests the request shape once.

### `npm run gemini-check`

A diagnostic you run yourself, from `/backend`. It loads `backend/.env` the normal way when it runs (the key never passes through anyone else), uses **dummy text only** (an invented parcel-sorting project, 14,000 characters) and prints **timings and counts only**: never any model output and never an error message from the model. It says at the top that it uses your Gemini quota (the free tier, if that is your plan) and makes **no ElevenLabs calls and uses no ElevenLabs credits**. Each step has a 60 s limit and the run stops at the first failure.

| Step | Prompt | Response format | Thinking |
|---|---|---|---|
| a | trivial ("say that you are ready") | none (plain text) | model default |
| b | the same trivial prompt | the real report JSON schema | model default |
| c | dummy text, about 14,000 characters (system plus user) | the real report JSON schema | model default (forced, whatever `GEMINI_THINKING_LEVEL` says) |
| d | the same as c | the real report JSON schema | `low` |

It prints one table (step, model, elapsed ms, input tokens, output tokens, thinking tokens, outcome) and a short explanation of what the stop point suggests. How to read it:
- **a fails or is slow:** the problem is the model, the key, the quota, the network or the API, not the report schema or the prompt size.
- **a works, b fails:** the report schema as `response_format` is the likely cause.
- **b works, c fails:** the long prompt, the long output or the thinking is the cause. Run again with `--keep-going` to also run d.
- **c works but is slow, d is much faster:** thinking dominates. Set `GEMINI_THINKING_LEVEL=low`.
- **c and d both work:** Gemini is fine with this shape, so look at the real data, not the model.

**Run it (Windows PowerShell):**

```powershell
cd C:\Users\Vishruth\Desktop\StageReady\backend
npm run gemini-check
```

Other forms:

```powershell
# try another model for this run only (nothing is written to .env)
npm run gemini-check -- --model=gemini-3.6-flash
# carry on after a failed step, so step d runs even if step c timed out
npm run gemini-check -- --keep-going
# if PowerShell swallows the "--", use the environment instead (the shell value wins over .env):
$env:GEMINI_MODEL = "gemini-3.6-flash"; npm run gemini-check; Remove-Item Env:GEMINI_MODEL
```

The docs' model list (https://aistudio.google.com/docs/models) names `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite` among the Gemini 3 models. Which of them your key can use on the Free tier was **not** checked, so a model that is not available shows as `error:gemini_model_not_found (HTTP 404)` or `gemini_auth`.

**What to paste back:** the `Model:` line, the line "The dummy report prompt is N characters", the table, and the lines after it ("Stopped at step…" or "All four steps finished…"). They hold no key, no model text and none of your transcripts. The run makes at most four requests of free-tier quota and takes at most four minutes.

**Tested without Gemini:** `backend/src/geminiCheckCore.test.ts` uses a fake call and fake clock to check the step order and parameters (schema, thinking), the 60 s limit per step, stopping at the first failure, `--keep-going`, how time-outs and HTTP errors are named, that nothing from the model reaches the printed text, the dummy prompt size, the argument parsing and the `GEMINI_THINKING_LEVEL` rules. The script itself was run only with no key (it prints "GEMINI_API_KEY is not set… Nothing was sent.") and with `--help`.

### Does `interactions.create` stream? (report only, not built)

**Yes.** Verified two ways.
- **Installed types** (`@google/genai` 3.6.1, `genai.d.ts`): `create(params with stream: true, options)` returns `APIPromise<Stream<InteractionSSEEvent>>`. The event types are `interaction.created`, `interaction.status_update`, `step.start`, `step.delta`, `step.stop`, `interaction.completed` and an error event. `interaction.completed` carries the final status and the token usage. Events have an `event_id` that is meant for resuming a stream. `generation_config.thinking_summaries` (`"auto"` or `"none"`) turns on short summaries of the model's reasoning, which arrive as `thought_summary` deltas.
- **Docs** (https://aistudio.google.com/docs/structured-output, "Streaming results"): structured output can be streamed. The JavaScript example passes `response_format` with `stream: true` and reads `step.delta` events whose `delta.type` is `"text"`. The streamed chunks are valid partial JSON strings that join into the final JSON. The thinking page shows the same event names.

**Could partial output give the Report page real progress? Yes, in three levels,** none built:
1. **Heartbeat.** The first event shows that Gemini has accepted the request, and time to the first text shows how long it thinks before it writes. The page could say "Gemini is thinking" and then "Gemini is writing", instead of only a timer. This alone would tell the two kinds of delay apart.
2. **Thought summaries.** With `thinking_summaries: "auto"` the page could show what Gemini says it is working on. These summaries are written about the presenter's material, so they must not be logged.
3. **Progress through the report.** The text deltas are JSON in a fixed order. Counting characters, or noting which top-level keys have appeared, would give a real bar ("scores written, Q&A review 3 of 8…").

**What it would take:** the backend would stream its own answer too (Express `res.write`, which the Vercel Express page lists as supported and which is not subject to the 4.5 MB response limit, though the 300 s function limit still applies to streamed responses), and the page's `request()` helper would need a reader for it. The access code, the time budget and the details would carry over. Validation still happens once, on the finished text.

**Not verified:** whether streaming would fix this timeout. If the model stalls before the first event, a stream stalls too. It would however stop an intermediate timer from cutting an idle connection and would show where the time goes. I also could not find in the types whether the SDK's `timeout` for a stream limits the whole stream or only the wait for the first byte. A small follow-up that needs no UI would be a fifth step in `gemini-check` that streams the same prompt and prints time to first event, time to first text and event counts. Say if you want it.
