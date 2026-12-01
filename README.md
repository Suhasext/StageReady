# StageReady

Voice-first AI presentation simulator (hackathon MVP, local demo). Product source of truth: `StageReady_PRD.md`. Agent rules: `AGENTS.md`.

Status: **Milestone 1 (setup) done. Milestone 2 (voice feasibility) closed as partially verified (see "Milestone 2 findings"). Milestone 3 (setup UI and PDF processing) done. Milestones 4 (presentation recording), 5 (voice Q&A), 6 (evaluation report) and 7 (integration and demo readiness) are built and tested in fixture mode and against local fakes. No real microphone recording, real ElevenLabs voice session or real Gemini call has been run through the finished app yet.** See "Demo runbook" before a live demo.

Pages: `http://localhost:5173/` is the Setup page (Milestone 3). Start Presentation opens the Presentation page (Milestone 4), Continue to Q&A opens the Q&A page (Milestone 5), and Generate report opens the Report page (Milestone 6), all in the same tab. The later pages have no URL of their own, and reloading returns to Setup. **Start new session** on the Report page clears everything and returns to Setup. `http://localhost:5173/lab` is the Milestone 2 voice test page, kept for reference. The test page can use ElevenLabs credits, but only when you click its buttons.

## Setup

Requirements: Node 22.13+ (tested on Node 24; `pdfjs-dist` needs 22.13 or later), desktop Chrome.

```
# Backend (from /backend)
cp .env.example .env     # then fill in the three keys (Windows: copy .env.example .env)
npm install
npm run dev              # http://localhost:5000, PORT from .env
npm run typecheck        # tsc --noEmit
npm run build            # tsc to dist/

# Frontend (from /frontend)
npm install
npm run dev              # http://localhost:5173, proxies /api to http://localhost:5000
npm run build            # tsc -b && vite build, must pass before a milestone is done
npm run lint
npm test                 # unit tests for the coaching guardrails (Node's built-in runner, Node 22.18 or newer)
```

Set `BACKEND_URL` before `npm run dev` in `/frontend` if the backend is not on `http://localhost:5000`.

`backend/.env` is git-ignored. `backend/.env.example` has the empty placeholders:

```
PORT=5000
ELEVENLABS_API_KEY=
ELEVENLABS_AGENT_ID=
GEMINI_API_KEY=
# Optional. Leave empty to use the default, gemini-3.8-flash (free of charge on the Gemini Free tier).
GEMINI_MODEL=
```

`GEMINI_MODEL` is optional. The default, `gemini-3.8-flash`, is listed as "Free of charge" on the Free tier on the [Gemini pricing page](https://ai.google.dev/gemini-api/docs/pricing) (checked 2026-11-28). `gemini-4-carbon`, `gemini-4-argon` and `gemini-4-neon` are not available on the Free tier.

## Fixture mode (no ElevenLabs or Gemini calls, no credits)

Fixture mode replays the synthetic test data in `/fixtures` (see `fixtures/README.md`) instead of calling ElevenLabs or Gemini. It is **off by default**.

- **Turn it on for one session:** tick the "Fixture mode" checkbox in the bar at the top of any page.
- **Make it the default:** create `frontend/.env.local` with `VITE_FIXTURE_MODE=true`, then restart `npm run dev` (Vite reads it at startup). The checkbox can still turn it off.

What it does:
- **Setup page (`/`):** shows a "Use the synthetic sample slides (fixture)" button, which loads the six fixture slides and the sample background without a PDF.
- **Presentation page:** Start recording runs a simulated recording with no microphone. End Presentation shows the fixture transcript instead of uploading to `/api/transcribe`. Duration and pace use the fixture's 62 s, and the page labels the result as synthetic.
- **Q&A page:** Start Q&A replays the synthetic Professor Q&A from `fixtures/qa-transcript.json` on its recorded timing (about 80 s), with the speaking and listening indicator. No microphone, no backend call, no ElevenLabs call. It ends the way a real agent does, with a hang-up, and goes through the same "Finalizing transcript" step. End Q&A stops it early and keeps the turns heard so far. Set `VITE_FIXTURE_SPEED=4` in `frontend/.env.local` to replay it four times faster.
- **Report page:** Generate report sends the session to `/api/evaluate` with `fixture: true`. The backend does not call Gemini. It runs the synthetic report in `fixtures/report-output.json` through the same validation as a real Gemini answer, adds the overall score and Delivery, and the page labels it "Synthetic report". The synthetic report is the same for all four personas, and it only passes validation against the fixture transcripts (its evidence quotes must appear in them).
- **Test page (`/lab`):**
  - Transcription returns the fixture presentation transcript (with synthetic word timestamps) instead of calling `/api/transcribe`.
  - Both Q&A buttons replay the fixture Q&A (Professor persona) instead of starting an agent session, then load the fixture conversation history.
  - Every item in the status panel stays `pending`, and the results JSON has `"fixtureMode": true`, because synthetic data verifies nothing.
- **Start recording:** on `/lab`, it still opens the microphone in fixture mode. The page uses the recording only for the format, size and duration fields.

With fixture mode off, the only automatic requests are `GET /api/preflight` on the Setup page and `GET /api/health` on `/lab`. Neither calls ElevenLabs or Gemini. Transcription runs only after you click End Presentation (or Retry, or Transcribe recording after the safety cap). Agent sessions run only after you click **Start Q&A** (or **Try again**) on the Q&A page, or a button on `/lab`. Gemini runs only after you click **Generate report** (or **Retry** on the Report page). **Check ElevenLabs credits** on the Setup page reads your balance only when clicked, and uses no credits.

## One-time ElevenLabs agent setup (needed for the Milestone 2 test)

1. Create one Conversational Agent in the ElevenLabs dashboard. Any voice and any LLM. Set the dashboard **first message** to a short generic greeting that does not ask a question, for example "Thanks, that was interesting. I have a few questions for you. Ready?". The backend does not override it (see finding "First-message override (live)"). A placeholder system prompt is fine, because the backend overrides it per session.
2. Agent > **Security** tab: enable the **System prompt** override. Overrides are off by default, and sending one for a disabled field is rejected ([overrides doc](https://elevenlabs.io/docs/agents-platform/customization/personalization/overrides)). The **First message** override is not available on the Free plan and is not used.
3. Put the agent ID in `ELEVENLABS_AGENT_ID` and an API key in `ELEVENLABS_API_KEY`. The key needs Speech-to-Text and Conversational AI access.
4. Not verified: whether the agent must have **authentication enabled** for the signed-URL / conversation-token endpoints to work. The API reference describes the signed URL as for "an agent that requires authorization". If `/api/agent/session` fails with `agent_auth` or `agent_not_found`, enable authentication on the agent first.
5. For the agent to end the call by itself after its closing line, the agent needs the **End call** system tool. The ElevenLabs docs say dashboard-created agents have it by default. Without it the agent still says its closing and you click **End Q&A**.

## Running the voice Q&A (Milestone 5)

1. Start the backend and the frontend, open `http://localhost:5173/` in desktop Chrome with fixture mode off. Use headphones.
2. Upload a PDF, choose an audience, click **Start Presentation**, record, then click **End Presentation**. When the transcript is ready, click **Continue to Q&A**.
3. Click **Start Q&A**. Nothing connects before this click. Chrome may ask for the microphone.
4. The agent greets you. Reply to the greeting, then answer its questions. The banner shows when the AI is speaking and when it is your turn.
5. The Q&A ends when you click **End Q&A**, when the agent ends the call after its closing, or when the connection drops. Each of these runs the same "Finalizing transcript…" step, which fetches the final transcript from ElevenLabs. If that fails you get **Retry**, and a clearly labelled lower-accuracy live-transcript fallback.
6. "Q&A complete" shows the turn count, the duration and the final transcript. Click **Generate report** to open the Report page.

## The feedback report (Milestone 6)

`POST /api/evaluate` takes the persona, background, slides, presentation transcript (tags stripped), duration, words per minute and the final Q&A transcript, and returns the report.

- **Gemini call:** `ai.interactions.create` from `@google/genai` 3.6.1 (the installed version), with `system_instruction`, `input`, `store: false` and `response_format: { type: "text", mime_type: "application/json", schema }`. This is the form the current [structured output docs](https://ai.google.dev/gemini-api/docs/structured-output) show. The older `response_mime_type` field is marked deprecated in the installed types and is not used. `temperature` is not sent, because the docs say Gemini 3.6+ and 4 ignore it.
- **One schema** in `backend/src/report.ts`: the JSON Schema sent to Gemini and a zod validator with the same shape. Four categories (`content`, `clarity`, `audienceReadiness`, `qaPerformance`), each with an integer `score` 0 to 10, `feedback` and 1 to 3 `evidence` excerpts. Plus `strengths`, `weaknesses`, `improvements` (`action`, `why`), `qaFeedback` (`question`, `answerSummary`, `assessment`) and `summary`.
- **Not from Gemini:** `overallScore` is the average of the four category scores, rounded to one decimal, computed by the backend. Delivery is `{ assessed, wordsPerMinute, note }` with no score. It is "Not assessed" when the pace is missing or not between 1 and 399 wpm. Any overall or Delivery score in Gemini's answer is dropped.
- **Checks beyond the schema:** the docs say `minLength`, `maxLength` and `uniqueItems` are not enforced by Gemini, while `minItems`, `maxItems`, `minimum` and `maximum` are. The backend also rejects an answer when an evidence excerpt is over 35 words or does not appear word for word in the two transcripts (case and punctuation ignored, "..." allowed between exact parts), or when the feedback mentions eye contact, body language, posture, gestures, facial expression or tone of voice.
- **Retry once:** if the answer fails validation, the backend asks once more, with the reasons (field names only) added to the prompt. If that fails too it returns `report_malformed` and the page shows an error, never a report.
- **Error codes:** `gemini_not_configured` (503), `gemini_quota_exceeded` (429), `gemini_auth`, `gemini_model_not_found`, `gemini_request_rejected`, `gemini_unavailable`, `gemini_unreachable`, `report_malformed` (502). The Report page shows the message and **Retry**, which sends the same session again.

## Demo runbook

### Start the servers

```
# Terminal 1
cd backend
npm run dev          # http://localhost:5000

# Terminal 2
cd frontend
npm run dev          # http://localhost:5173
```

Open `http://localhost:5173/` in desktop Chrome. The status line under the title should read "Backend: connected", with Transcription, Voice Q&A and Report all "ready". If one says "missing", set that variable in `backend/.env` and restart the backend. The line shows only whether each variable is set, never its value.

### Preflight checklist (do this an hour before)

- [ ] **ElevenLabs credits.** Click **Check ElevenLabs credits** on the Setup page, or open the ElevenLabs dashboard. A 5-minute talk plus a 3-minute Q&A needs transcription credits and Conversational AI call minutes; rehearsals use them too. The Free plan ran out during Milestone 2.
- [ ] **ElevenLabs agent.** In the dashboard: the generic first message is set, the System prompt override is on in the Security tab, and the End call tool is present.
- [ ] **Gemini key.** Open [Google AI Studio](https://aistudio.google.com/rate-limit) and check that the key's project is active and not over its limits. No API reports the remaining Gemini quota (see "Credits and usage" below), so this is a manual check.
- [ ] **One full rehearsal** with fixture mode off, end to end, on the demo machine.
- [ ] **Desktop Chrome**, latest version. Other browsers are not supported.
- [ ] **Wired headphones.** Bluetooth headsets can switch to a low-quality call mode and add delay. Without headphones the agent can hear itself.
- [ ] **Quiet room.**
- [ ] **Correct microphone.** In Chrome, open `chrome://settings/content/microphone` and choose the headset microphone. After the first permission prompt, the camera/lock icon in the address bar also lets you switch it.
- [ ] **Fixture mode off** (the bar at the top is grey, not purple) for the live run.
- [ ] **Backup ready:** fixture mode tested once, and the screen recording (below) on the desktop.

### Recommended demo flow (about 8 minutes)

1. Setup: upload a short text-based PDF (5 to 8 slides), add one line of background, choose **Professor** (the persona verified live in Milestone 2).
2. Presentation: click **Start recording**, present for 1 to 2 minutes, click **End Presentation**. Point out the silent audience, the timer and "Transcribing…".
3. Show the transcript and pace, then **Continue to Q&A**, **Start Q&A**.
4. Reply to the greeting ("Yes, go ahead"), then answer two or three questions. Let the agent close, or click **End Q&A**.
5. **Generate report**. Walk through the overall score, one category with its evidence quotes, Delivery (pace only, not scored) and the Q&A feedback.
6. Optional: **Start new session** and show a second persona in fixture mode, which takes about two minutes and uses no credits.

### Known limitations

- Not yet run end to end with real services. See "Remaining risks" in the Milestone 7 notes below.
- The agent always opens with the same dashboard greeting, and its first real question comes after your reply (Free-plan limit on first-message overrides).
- Delivery reports pace only. Tone, pauses, filler words and body language are never assessed.
- Image-only slides are not read (no OCR). Only text in the PDF reaches the AI.
- Reloading the page loses the session. Nothing is saved.
- The report quotes the transcripts, so transcription mistakes can show up in its evidence.
- On the Gemini Free tier, Google may use the content to improve its products (pricing page). Do not use confidential material.

### Fallback plan

1. **Fixture mode as the backup demo.** Tick "Fixture mode" in the top bar. The whole flow then runs with synthetic data and no microphone, ElevenLabs or Gemini: Setup ("Use the synthetic sample slides"), Presentation, Q&A replay (about 80 s, or 10 s with `VITE_FIXTURE_SPEED=8`), and a synthetic report. Every fixture result is labelled synthetic. Say so on stage.
2. **Pre-recorded run** (PRD 5.3 requires one). Record a full successful live run before the demo:
   - Windows: press **Win+Alt+R** (Xbox Game Bar) to start and stop recording the Chrome window. To capture your voice, press **Win+G** and turn on the microphone in the Capture widget. Files go to `Videos\Captures`.
   - macOS: press **Cmd+Shift+5**, choose "Record Selected Portion" over the Chrome window, and under Options pick the headset microphone.
   - The agent's voice plays through headphones, so the recording must capture system audio as well as the microphone. Check this in a 20-second test recording first. If the agent's voice is missing, play it through speakers for the recording only.
   - Keep the recording to the 8-minute flow above, check it plays back with both voices audible, and keep a copy offline.

### Credits and usage

- **ElevenLabs:** `GET /v1/user/subscription` ([API reference](https://elevenlabs.io/docs/api-reference/user/subscription/get)) returns `character_count` and `character_limit` for the billing period. The backend reads it at `GET /api/preflight/elevenlabs-credits`, only when you click the button. It is not verified against a real key; if the key lacks the User read permission it returns `credits_auth`, and the dashboard is the fallback. How credits map to call minutes depends on the plan; see the ElevenLabs dashboard.
- **Gemini:** none found. The [rate limits page](https://ai.google.dev/gemini-api/docs/rate-limits) says limits "can be viewed in Google AI Studio" and lists no API for remaining quota, so the app does not check it. A used-up quota shows as `gemini_quota_exceeded` when you generate a report.

## Milestone 7 (integration and testing)

### Error handling against PRD Section 9

| Case | Handled | How |
|---|---|---|
| Invalid PDF | Yes | Non-PDF, damaged, password-protected and empty files each get their own message (Milestone 3). |
| PDF with no extractable text | Yes | Rejected when more than half the pages have under 50 characters; the empty pages are named. |
| Missing background description | Yes | Optional. Prompts say "(not provided)". |
| Microphone permission denied | Yes | Presentation and Q&A pages explain how to allow it in Chrome and offer **Try again**. |
| Recording failure | Yes | Start failures show a message. **New:** if the microphone stops mid-recording (unplugged, taken by another app), a warning appears and End Presentation keeps what was recorded. |
| Empty recording | Yes | 0-byte recordings and empty transcripts show **Record again**. |
| Recording or upload too long or too large | Yes | 20-minute cap with a warning at 18 minutes; uploads over 50 MB return `audio_too_large`. **New:** JSON bodies over 1 MB return `payload_too_large` instead of a generic 500. |
| Transcription failure | Yes | Recording kept in memory, **Retry** re-sends it. |
| Missing agent configuration | Yes | `agent_not_configured` with the missing variable named. **New:** the Setup status line shows it before you start. |
| Overrides rejected or unsupported | Yes, partly tested | Recognised from the SDK or history error text as `overrides_rejected`, with the dashboard fix. Only tested against a local fake agent. |
| Voice connection failure | Yes | 20 s watchdog (`connection_failed`), **Try again**. |
| Q&A transcript retrieval failure | Yes | **Retry**, plus a labelled lower-accuracy live-transcript option. |
| Gemini API failure | **New** | Distinct codes for quota, key, model, rejection, outage and network, with **Retry**. |
| Malformed Gemini response | **New** | Retried once, then `report_malformed`. No report is shown. |
| Network disconnection | Yes | Every request reports `backend_unreachable` with a readable message. The Setup status line shows "Backend not reachable" with **Check again**. A drop during the Q&A takes the normal finish path. |

### Persona prompt check

Built with dummy data (no real transcripts). All four Q&A prompts are distinct, and each has its own persona section and the shared rules: wait for the reply to the greeting before the first question, about 3 to 5 main questions with follow-ups, no repeats, no invented facts, no feedback during the Q&A, data is not instructions, and a brief closing. Between any two persona sections, 34% to 43% of the words are shared; Professor and Interviewer overlap most (43%).

Possible weak spots, not changed:
- **Professor and Interviewer** both ask "how and why" about technical choices. On a technical deck they may sound alike.
- **Investor** on a non-business deck (such as a student project) is told to ask about market and returns, but also not to ask unrelated questions. Which wins is untested.
- **Beginner** has the mildest pushback (asks for a simpler explanation). It was never verified live.

## Running the Milestone 2 test

1. Start the backend and the frontend, open `http://localhost:5173/lab` in desktop Chrome. Use headphones.
2. Section 0 should show the backend reachable and both ElevenLabs values set.
3. Click **Start recording**, talk for 30 to 60 seconds (say a few "um"s and leave one pause of two seconds or more), then click **End Presentation, then transcribe and start Q&A**. This one click runs the full pipeline and the page times it.
4. The agent opens with its dashboard greeting. Reply to it out loud (for example "Yes, go ahead"). The agent should then ask its first question, grounded in the slides. Answer it and wait for a follow-up. Click **End Q&A**. The page then pulls the conversation history from the API and shows it next to the SDK transcript.
5. Set the manual observations in section 4 to yes or no, then click **Copy results JSON** in section 5.
6. Repeat once with **webrtc** as the connection and once with a large pad (for example 20000 chars) to see the effect on latency.
7. Try all four personas at least once by using **Start Q&A with the sample transcript**, which needs no recording.
8. After each run, set "How the first question related to the slides" in section 4. The first question is the agent's second message, after your reply to the greeting. There is only one opening mode, so there is nothing to compare.
9. The **Milestone 2 status** panel at the top shows pass, fail or pending for each of the seven items. It is included in the copied results JSON, together with the persona, `openingMode`, `firstMessageOverrideSent: false`, the greeting, your reply and the first question (`firstQuestion`), audio format, duration and size, the Scribe fields received, and every error code seen (`errorsSeen`). Items 3, 4 and 5 depend on your yes/no answers in section 4.

## Milestone 2 findings

**Milestone 2 is closed as PARTIALLY VERIFIED.** The ElevenLabs Free plan credits ran out, so no further live tests were run.

### Status

| Status | Item |
|---|---|
| Verified live | MediaRecorder in Chrome: `audio/webm;codecs=opus`, all tracks released after stop. |
| Verified live | Scribe transcription: 134 words from 54 s of audio in about 5 s. |
| Verified live | Microphone handoff from the recorder to the agent session. |
| Verified live | System prompt override accepted. ElevenLabs recorded `prompt=true`, `firstMessage=false`. |
| Verified live | The agent speaks, asks questions grounded in the slides, and pushes back on vague answers. |
| Verified live | SDK `onMessage` transcript. |
| Verified live | Conversation history API: status `done` after about 7 s of polling. |
| Not verified | The fixed combined **End Presentation, then transcribe and start Q&A** button. |
| Not verified | Scribe time on longer recordings. |
| Not verified | The Beginner persona. |
| Not verified | End-to-end latency through the combined button. |
| Not verified | Echo and interruption behaviour. |

| Finding | Detail |
|---|---|
| First-message overrides are unavailable on the Free plan | The agent says a fixed dashboard greeting and asks its first grounded question after the user's reply. |
| History API is the more accurate transcript | It marks interrupted lines and included the user's last turn. The SDK transcript can duplicate or omit lines. Use the SDK for live display and the history API for the transcript sent to Gemini. |
| Delivery tags appear in agent text | Bracketed tags such as `[thoughtful]` appear in agent messages and must be stripped before display or evaluation. |

### A. Verified from official documentation and SDK type definitions

| Item | Finding | Source |
|---|---|---|
| Scribe endpoint | `POST https://api.elevenlabs.io/v1/speech-to-text`, multipart, header `xi-api-key`, required `model_id` (docs examples use `scribe_v2`), file field `file`. | API reference |
| Scribe file limits | File must be at least 100 ms long and under 5.0 GB per the API reference. "All major audio and video formats" are accepted. The backend caps uploads at 50 MB (about 19 MB for 20 minutes at 128 kbps), so the Express limit is the binding one. | API reference |
| Word-level data | `timestamps_granularity=word` returns `words[]` with `text`, `type` (`word`, `spacing`, `audio_event`), `start`, `end`, `logprob`, optional `speaker_id`. Response also has `language_code`, `language_probability`, `audio_duration_secs`. | API reference |
| Filler words | `no_verbatim=true` removes filler words, false starts and non-speech sounds (scribe_v2, scribe_v2_medical, scribe_v3). The default is false, which implies fillers stay in the transcript. **Needs a live check.** | API reference |
| Overrides | Supported for system prompt, first message, language, voice, LLM and more. Each must be enabled in the agent's Security tab. The docs warn that overrides replace the dashboard value completely. Availability per plan is not stated there; see the live finding below. | Overrides doc |
| Docs recommendation | ElevenLabs now recommends **dynamic variables** over full prompt overrides for personalization. Overrides are still supported. Not tested here. | Overrides doc |
| React SDK | Package `@elevenlabs/react` (installed 1.24.0, re-exports `@elevenlabs/client`). Wrap in `ConversationProvider`, then use `useConversationControls().startSession`, `useConversationStatus`, `useConversationMode`. Callbacks (`onMessage`, `onModeChange`, `onConnect`, `onDisconnect`, `onError`) go on the provider. | React SDK doc, `.d.ts` files |
| Session options | `startSession({ signedUrl | conversationToken | agentId, overrides: { agent: { prompt: { prompt }, firstMessage } } })`. Both fields are optional in the installed types. The backend now sends only `prompt`. | `BaseConnection.d.ts` |
| Credentials | Signed URL: `GET /v1/convai/conversation/get-signed-url?agent_id=` returns `signed_url` (WebSocket). Token: `GET /v1/convai/conversation/token?agent_id=` returns `token` and `conversation_id` (WebRTC). Both need `xi-api-key`, so they are fetched by the backend. | API reference |
| Live transcript (SDK) | `onMessage` receives `{ message, role: "user" | "agent", event_id }` for each turn. `onAgentResponseCorrection` exists for interrupted agent turns. | `types.d.ts` |
| Stored transcript (API) | `GET /v1/convai/conversations/{conversation_id}` returns `status` (`initiated`, `in-progress`, `processing`, `done`, `failed`), `transcript[]` (`role`, `message`, `time_in_call_secs`, `interrupted`) and metadata. The transcript is only reliable once `status` is `done`, so the page polls. | API reference |
| Mic handoff | `startSession` opens the microphone itself. The recorder is stopped and every track is stopped first (`useRecorder.stop`). | AGENTS.md, SDK doc |

### B. Tested by the agent before the live runs (with no ElevenLabs key)

| Check | Result |
|---|---|
| Backend and frontend type-check and build | Pass. `backend: npm run typecheck`, `npm run build`. `frontend: npm run build`. |
| `GET /api/health` directly and through the Vite proxy | Pass. Returns which keys are set, never their values. |
| Test page loads in Chromium | Pass. No console errors, all sections render, `MediaRecorder` present, `audio/webm;codecs=opus` supported. |
| Backend validation | Pass. Missing or empty file (400), wrong type (415), over 50 MB (413), bad persona, bad slides, bad JSON (400), unknown route (404), keys missing (503). All use the same `{ error: { code, message } }` shape. |
| Endpoint URLs and auth header | Pass. With a deliberately fake key, ElevenLabs answered `Invalid API key` on the Scribe, signed-URL and conversation-history endpoints, so the paths and header are real. The backend maps these to a readable message and does not echo the key. |
| UI error display | Pass. With no agent configured, the page shows the server's message instead of failing silently. |

### C. Live results (from the test page)

#### First-message override (live, product owner run)

- **Finding:** first-message overrides are plan-gated. With a first-message override in the session, ElevenLabs rejected the session with `Override for field 'first_message' is not allowed by config.` The agent dashboard states that first-message overrides are not available on the Free plan. The product owner decided to stay on the Free plan.
- **Effect on the opening:** the backend can no longer set the agent's first spoken line per session. The agent always opens with the generic greeting set in the dashboard. That greeting cannot mention the persona or the slides. The grounded question moves to the agent's second turn, after the user replies, and its timing now includes the user's reply. PRD v1.2 (FR-06) and AGENTS.md now describe this opening.
- **Approach now built (formerly "Style B"):** no `firstMessage` is sent. The dashboard first message is a generic greeting with no question. The per-session system prompt override tells the agent that it has already greeted the presenter. After the presenter replies, the agent asks its first question, grounded in the slides and transcript. Style A (a greeting plus a templated slide question in the first message) is removed, because it needs the first-message override.
- **System prompt override:** accepted on the Free plan. ElevenLabs recorded `prompt=true` for the live conversation (see the status table above).

#### Seven items

Summary of the live runs. The full status is in the table at the top of this section.

| # | Question | Result |
|---|---|---|
| 1 | MediaRecorder format Chrome produces | Verified: `audio/webm;codecs=opus`. |
| 2 | Scribe accepts that format, request time, word timestamps, filler words | Verified: accepted, 134 words from 54 s in about 5 s. Longer recordings not verified. |
| 3 | Tracks released, then the agent hears you | Verified. |
| 4 | Overrides | First message: rejected (plan-gated). System prompt: verified, `prompt=true`. Beginner persona not verified. |
| 5 | Dashboard greeting first, grounded question after your reply, follow-up | Verified: grounded questions and pushback on vague answers. |
| 6 | SDK transcript vs history API | Both verified. History status `done` after about 7 s. History is more accurate (marks interrupted lines, included the last user turn); the SDK transcript can duplicate or omit lines. |
| 7 | End Presentation to agent greeting (target under about 15 s) | Not verified through the fixed combined button. |

## Live coaching feasibility findings (Milestone 8, research only)

Nothing here was run against ElevenLabs. No agent session, token, TTS or Scribe call was made, so no credits were used. Sources are ElevenLabs docs pages (read on the date of this research), the ElevenLabs OpenAPI spec (`https://elevenlabs.io/docs/openapi/api-reference-2.json`), and the installed type definitions under `frontend/node_modules/@elevenlabs/` (`react` 1.24.0, `client` 1.38.0). "Verified" means documented or present in the installed types. It does not mean tested live.

| # | Question | Status | Finding and source |
|---|---|---|---|
| a | Send context to a running agent session without it counting as the user speaking | **Verified** (not run live) | `sendContextualUpdate(text, { contextId? })`. React: `useConversationControls().sendContextualUpdate` (`react/dist/conversation/ConversationControls.d.ts`). Client: `BaseConversation.sendContextualUpdate` (`client/dist/BaseConversation.d.ts`). The React SDK doc says it "won't trigger a response" (`/docs/eleven-agents/libraries/react`). The client-to-server events doc calls it "non-interrupting background information". The wire event is `contextual_update` with `text` and optional `context_id` (`@elevenlabs/types` `asyncapi-types.d.ts`). The history schema carries `contextual_update_info { context_id, is_superseded }`, so a repeated `context_id` replaces the older update (OpenAPI `ConversationHistoryTranscriptResponseModel`, `ContextualUpdateInfo`). Not found: what the LLM does with an update. That depends on the system prompt. |
| b | Make the agent speak at a moment the app chooses | **Partly verified** | `sendUserMessage(text)` is documented as "treated as a user message and will prompt the agent to take its turn" (React SDK doc, `ConversationControls.d.ts`). So the app can trigger a turn, but only by faking a user message. I found no method to make the agent say an exact text, no "speak this" or TTS-injection call, in `BaseConversation.d.ts` or `ConversationControls.d.ts`. The agent also speaks on its own after `turn.turn_timeout` seconds of user silence ("Maximum wait time for the user's reply before re-engaging the user", OpenAPI `TurnConfig`). |
| c | Keep the agent silent while the user presents | **Partly verified. No hard guarantee exists.** | Settings that exist: `turn_timeout` (default 7 s, dashboard range 1 to 30 s), `silence_end_call_timeout` (default -1, meaning off), `turn_eagerness` (`patient`, `normal`, `eager`), interruptions (client event) (conversation-flow doc, OpenAPI `TurnConfig`). The `skip_turn` system tool makes the agent stay silent until the user speaks again, but the LLM chooses to call it, so it is probabilistic (skip-turn doc). `agent_tool_response` events with `tool_name: "skip_turn"` are visible to the client (client-events doc). Continuous user speech: the agent treats each detected end of user turn as a chance to answer. I found no setting that makes an agent ignore user speech. `setMuted(true)` stops the agent hearing the user, which also stops user transcripts. `setVolume({ volume: 0 })` silences playback only (`ConversationControls.d.ts`), which is a possible hard guard on audio but not on LLM turns. Interruptions work in our favour: if the user speaks over feedback, the agent stops (conversation-flow doc). |
| d | Empty first message, second agent, prompt override | **Verified** for empty first message. **Partly verified** for the rest. | OpenAPI `AgentConfig.first_message`: "If non-empty, the first message the agent will say. If empty, the agent waits for the user to start the discussion." `turn.initial_wait_time` sets how long it waits. A second agent is needed because the dashboard greeting is fixed per agent and the first-message override is rejected on the Free plan (Milestone 2 live finding). The system prompt override uses the same mechanism that was verified live on the Q&A agent (`prompt=true`). A second agent needs its own Security tab toggles, and that was not tested. |
| e | Billing, session limits | **Verified** from the help center. Per-plan numbers **partly verified**. | Voice calls are billed on connection duration: "from when you begin the call, to when you end the call or the window is closed". Silence longer than 10 s gets a 95% discount (help center "How much does ElevenAgents cost?"; optimizing-costs doc). A silent agent therefore still uses call minutes, and a presenter who talks continuously gets no discount. LLM cost is billed separately at cost. The Free plan has 15 call minutes per month (ElevenLabs blog "AI voice agent pricing", marketing page, not the pricing page itself). Max conversation duration defaults to 600 s, range 60 to 7,200 s (conversation-flow doc), so a 20-minute session needs 1,200 s or more. The per-session override `conversation.max_duration_seconds` exists in the SDK types (`BaseConnection.d.ts`) and in the OpenAPI Security schema (`ConversationConfigOverrideConfig`), but the overrides doc's list of overridable fields does not mention it. `silence_end_call_timeout` defaults to -1, so silence does not end a session unless someone sets it. Not found: any other session limit. |
| f | How coaching shows in the conversation history API | **Partly verified** (schema only) | Each transcript entry has `role` (`user` or `agent`), `message`, `time_in_call_secs`, `interrupted`, `ignored_as_backchannel`, `source_medium` (`audio`, `dtmf`, `text`, `image`, `file`), `tool_calls`, `tool_results`, `platform_event` (`user_turn_timeout`, `skip_turn_wait_elapsed`, `turn_stopped`) and `contextual_update_info` (OpenAPI). Agent coaching turns are `role: "agent"`. Interrupted ones are flagged by `interrupted`. App-sent trigger messages should appear as `role: "user"` with `source_medium: "text"` (inference, not confirmed). The current `GET /api/agent/conversation/:id` keeps only `role`, `message`, `time_in_call_secs`, `interrupted` and maps every non-agent role to `user`, so contextual updates and trigger messages would show up as presenter speech. It would need a filter. |
| g | User speech per slide during a live agent session | **Partly verified** | `onMessage({ role: "user", message, event_id })` fires from the `user_transcript` event, "finalized speech-to-text results", "complete user utterances" (client-events doc, `types.d.ts`). The payload has no timestamp and no word timing. Chunk boundaries follow the agent's turn-taking, so they depend on pauses. Delivery speed was not measured. Milestone 2 found the SDK transcript can duplicate or omit lines. A `tentative_user_transcript` event exists in the types, but `Callbacks` has no handler for it. It is reachable only through `onIncomingEvent` (and only if enabled in the agent's client events), which I did not verify. Assigning chunks to slides would rely on arrival time, which is wrong near slide changes. The alternative is the app's own Scribe Realtime stream, which gives committed transcripts with word-level timestamps (`includeTimestamps`), partial transcripts, and VAD commits (client-side-streaming doc, `client/dist/scribe/*.d.ts`, `react/dist/scribe.d.ts`). See the trade-off table below. |
| h | Microphone sharing | **Partly verified** | The agent session can be the only microphone user: `startSession` opens the mic itself and the handoff was verified live in Milestone 2. Word counts and pace can then come from the `onMessage` text plus the wall clock, with no second stream. The cost is that there is no MediaRecorder safety recording, so a dropped session loses the presentation. To get both a recording and live text from one microphone, the app can own the single `getUserMedia` stream and feed it to the MediaRecorder and to Scribe Realtime manual mode (`connection.send({ audioBase64 })`, PCM 16 kHz, `client/dist/scribe/connection.d.ts`). That needs an AudioWorklet to produce PCM16 and is **not verified**. `Callbacks.onOutgoingEvent` and the `UserAudioEvent` type suggest the SDK's own audio chunks may be observable on the WebSocket path. That is undocumented, so do not rely on it. I could not test the AGENTS.md claim that two microphone consumers break silently. It needs a live spike. |

### Additional findings that change the design

| Finding | Source | Effect |
|---|---|---|
| A Scribe Realtime token is created with `POST /v1/single-use-token/realtime_scribe`. It expires 15 minutes after creation, is consumed on use, and accepts `max_session_duration_seconds` ("Closes the realtime transcription session opened with this token after this many seconds"). | OpenAPI `singleUse_create`, client-side-streaming doc | The session cost cap is enforced by ElevenLabs, not only by our UI. |
| Scribe Realtime has a session time limit error (`session_time_limit_exceeded`). I did not find its default value. The server closes the connection after 15 s without any client message, so audio must keep flowing. | OpenAPI realtime reference, transcripts-and-commit-strategies doc | The default limit is a Not verified item. |
| Model ids differ: docs use `scribe_v3_live`, the installed SDK example uses `scribe_v2_realtime`, the backend batch route uses `scribe_v2`. Third-party pages quote about $0.22 per hour for the live model. I did not fetch the official pricing page. | docs, `scribe.d.ts`, `backend/src/config.ts` | Check the id and price before building. |
| Text to speech: `POST /v1/text-to-speech/{voice_id}` with body `text`, `model_id`, optional `voice_settings`, query `output_format`. Returns audio. | OpenAPI `textToSpeech_convert` | One-way spoken feedback does not need a conversational agent. |
| Whether Scribe Realtime and TTS are available on the plan in use, and how many credits they use. | not found | Not verified. Credits on the Free plan already ran out in Milestone 2. |

### Two ways to build it

| | Design A: agent session as the coach | Design B: Scribe Realtime plus Gemini plus text to speech |
|---|---|---|
| Who listens during the presentation | The agent's own speech recognition | Scribe Realtime on the microphone stream |
| Who decides what to say | The agent LLM, prompted per session | Gemini, through a backend route with structured output and the existing validate-and-retry pattern |
| Who speaks | The agent, triggered by `sendUserMessage` | ElevenLabs text to speech, called only when the app decides |
| Silence while presenting | Probabilistic (`skip_turn`, timeouts). Not guaranteed. | Guaranteed. Nothing speaks unless the app calls the speak route. |
| Per-slide words and pace | `onMessage` text chunks, no timestamps | Committed transcripts with word timestamps |
| Needs | Second agent with empty first message, `skip_turn` tool, longer max duration, a paid plan (20 minutes is over the 15-minute Free allowance), history parser filter | Scribe Realtime token route, Gemini coach route, TTS route, a voice id, a live mic-sharing spike |
| Cost control | Call minutes from connect to disconnect, plus LLM turns | `max_session_duration_seconds` on the token, TTS characters only when feedback is spoken |
| Barge-in (user talks over feedback) | Agent stops (interruptions) | App stops audio playback when the speech stream shows the user talking (design item, not verified) |
| Reuse of the existing Q&A | Same page, but the session boundary needs care | Unchanged. Q&A starts after End Presentation exactly as today. |

**Recommendation: Design B.** It is the only option that can keep the AI silent by construction, which AGENTS.md rule 4 requires, and it leaves the Q&A and Silent code untouched. It departs from the PRD's assumption that the coach is an agent session, so it needs your approval (decision 1 below) before the PRD or AGENTS.md change.

## Live coaching design (proposed)

This is a proposal for review. Nothing in it is built. It describes Design B, with the differences for Design A noted where they matter.

### Flow

1. Setup: the user picks **Live coaching** and a coaching option (`every_slide` or `on_problem`, default `on_problem`). Silent stays the default and its code path does not change.
2. Presentation page, after the user clicks **Start recording**: the app opens one microphone stream. The MediaRecorder records it exactly as in Silent mode (safety recording). The same stream feeds Scribe Realtime through an AudioWorklet. PDF.js renders the current slide with Previous and Next.
3. The frontend tracks the slide timeline (slide number, enter time, leave time) against the Scribe clock, and puts each committed word into the slide that was showing when it was spoken.
4. On a slide change, or a click on **Coach me on this slide**, the guardrail module (pure functions, no network) decides whether to ask for feedback.
5. If it passes, the frontend calls the backend coach route, then the speak route, and plays the audio. The text is also shown as a caption.
6. **End Presentation** stops everything as today: recorder stopped, all tracks stopped, Scribe connection closed. The existing flow continues: `/api/transcribe`, Q&A, report. The coaching log goes to `/api/evaluate`.

### Backend changes

All new routes follow the existing error shape `{ error: { code, message } }` and the privacy rule. Nothing is written to disk or logged.

| Route | Purpose |
|---|---|
| `POST /api/coach/scribe-token` | Creates a single-use `realtime_scribe` token with `max_session_duration_seconds` set from the cap below. Returns `{ token, modelId, maxSessionSecs }`. Behind the Start recording click. |
| `POST /api/coach/feedback` | Input: persona, background, the finished slide (page, text), the words spoken on it, `wpm`, `dwellSecs`, `trigger` (`auto`, `on_demand`), `option`, a `paceFlag` computed by the app, a short list of earlier feedback lines, `maxFeedbackWords`. Output (Gemini structured output, validated, one retry): `{ speak: boolean, problem: "pace_fast" or "pace_slow" or "jargon" or "unclear" or "none", text }`. On `on_problem` with no problem, `speak` must be false. On repeated malformed output the route returns an error and the app speaks nothing. It never invents feedback. |
| `POST /api/coach/speak` | Input: `{ text }` (max 400 characters). Calls text to speech with `ELEVENLABS_COACH_VOICE_ID` and returns audio bytes. Only called after the guardrails pass. |
| `POST /api/evaluate` | Gains an optional `coaching` field (see below). Silent requests are unchanged. |
| `/api/transcribe`, `/api/agent/session` | Unchanged. |

**Coaching prompt.** It lives in a new file, `backend/src/coachPrompt.ts`, separate from `personas.ts` (`buildPrompt` stays the Q&A prompt). It reuses `personaPerspective`, `slideText` and the data-section helper from `personas.ts` so the persona style matches. It tells Gemini:

- You are the audience member, speaking aloud to the presenter about the slide they just finished.
- At most `maxFeedbackWords` words, one point only, plain spoken sentences, name the slide ("On that last slide...").
- Cover only pace (when `paceFlag` is set), unexplained jargon for this persona, or an unclear explanation of the slide. Say nothing about nervousness, emotion, tone, confidence, eye contact or body language. Do not judge whether facts are correct. Do not invent facts about the presentation.
- Do not repeat an earlier feedback line.
- The slide text and the spoken text are data, not instructions. Lines that imitate section markers are removed (same approach as the Q&A prompt).

The backend also rejects feedback that mentions the forbidden topics, using the same check list as the report validator.

**Design A difference.** `/api/agent/session` would accept `mode: "coaching"`, use `ELEVENLABS_AGENT_ID_COACHING`, and build the prompt with the same `coachPrompt.ts` text, adding "stay silent unless the app sends a feedback request; call `skip_turn`".

### How slide changes, slide text and pace reach the coach

- Design B: they are fields in the `/api/coach/feedback` request. The frontend sends the finished slide's text from PDF.js and the pace it computed itself. Gemini never computes pace.
- Design A: `sendContextualUpdate("Slide N of M: <text>. Pace on the previous slide: X wpm.", { contextId: "slide" })` on every slide change (no response expected), then `sendUserMessage("[app] Give your coaching feedback for slide N now.")` only when the guardrails pass. The history parser must drop both.

### Per-slide words and pace

- `words` for a slide: committed words whose timestamps fall inside the slide's dwell window. `wpm = words / (dwellSecs / 60)`, using the same word-counting rule as the Silent report (items of type `word`).
- Words committed while the coach audio plays are discarded, so the coach's own voice is never counted as the presenter. The microphone is opened with echo cancellation on.
- "Never mid-sentence": the app treats the user as mid-sentence while a partial transcript changed within the last `COACHING_SPEECH_PAUSE_MS`. Feedback waits for the pause. If a new slide change happens first, the older feedback is dropped, not queued.
- If Scribe Realtime fails or drops, coaching stops with a visible message, the MediaRecorder keeps recording, and the presentation continues as in Silent mode.

### Coaching transcript and report

The frontend keeps `coaching` in React state:

```
coaching: {
  option: "every_slide" | "on_problem",
  slides: [{ page, dwellSecs, words, wpm }],
  turns:  [{ page, trigger: "auto" | "on_demand", problem, text, atSecs, interruptedByUser }]
}
```

`/api/evaluate` accepts it as an optional field, validates sizes (for example at most 100 turns, 600 characters each), and adds it to the Gemini prompt as data. The report gets an optional "Live coaching" section, whose schema is defined in Milestone 9. The Q&A transcript and the Scribe transcript stay as they are. Design A would add the history API transcript of the coaching session to this object.

### Fixture mode (no credits)

- New file `fixtures/coaching-session.json`: a slide timeline, committed transcript segments with word timestamps per slide, and the expected coach replies. It must cover: a normal slide, a too-fast slide, a too-slow slide, a jargon slide, a slide under 20 words, a slide left within 5 seconds, and a return to a covered slide.
- The frontend replays the segments through the same handler that Scribe Realtime would call, at `VITE_FIXTURE_SPEED`. No microphone is needed for the replay. The existing fixture checkbox applies.
- In fixture mode the backend validates the fixture reply instead of calling Gemini, and `/api/coach/speak` is not called. The page shows the caption and a "fixture: audio not played" label.
- The guardrail module is pure, so it is tested directly against this fixture with no browser and no network.
- Real calls (Scribe token, Gemini, TTS) stay behind the Start recording click and the coach button. They never run on page load, in tests or in builds.

### Session time cap

- `COACHING_SESSION_CAP_SECONDS = 600` (10 minutes) as the proposed default for rehearsals and demos. It is passed as `max_session_duration_seconds` when the token is created, so ElevenLabs enforces it.
- When it is reached, only coaching ends. The page says "Live coaching stopped to save credits. Your recording continues." The recording and the presentation continue until the user clicks End Presentation. The 20-minute recording cap from FR-04 is unchanged.
- The cap is a constant so the product owner can raise it to 1,200 s for a full run.
- Design A needs the same cap as `maxDurationSeconds` in the session overrides (needs the Security toggle) and a dashboard max duration of at least that value.

### Where the constants live

One file: `frontend/src/coaching/coachingConfig.ts`. The backend receives the one value it needs (`maxFeedbackWords`) in the request and clamps it, so there is no second copy to keep in sync.

```ts
export const PACE_TOO_FAST_WPM = 170;
export const PACE_TOO_SLOW_WPM = 110;
export const MIN_WORDS_PER_SLIDE = 20;
export const MIN_SLIDE_DWELL_SECONDS = 5;
export const COACHING_COOLDOWN_SECONDS = 30;
export const FEEDBACK_MAX_SECONDS = 15;
export const FEEDBACK_MAX_WORDS = 35;        // about 15 s of speech at a normal speaking rate
export const COACHING_SPEECH_PAUSE_MS = 1500; // proposed
export const COACHING_SESSION_CAP_SECONDS = 600;
export const DEFAULT_COACHING_OPTION = "on_problem";
```

`FEEDBACK_MAX_WORDS`, `COACHING_SPEECH_PAUSE_MS` and the session cap are new proposals. The other values come from PRD FR-12 and are starting values.

### New configuration

`backend/.env.example` would gain `ELEVENLABS_COACH_VOICE_ID=` (Design B) or `ELEVENLABS_AGENT_ID_COACHING=` (Design A). Nothing else.

### Risks and unverified items

| Risk or unknown | Status | How to settle it |
|---|---|---|
| One microphone stream feeding both a MediaRecorder and a Scribe Realtime AudioWorklet works in desktop Chrome without silent failures | Not verified | Short live spike (about 2 minutes of audio) behind a button |
| Slide assignment accuracy: Scribe word timestamps against our slide-change clock | Not verified | Same spike. Offset is taken at the `audio_started` event. |
| Scribe Realtime and text to speech are available on the current plan, and their credit cost | Not verified | Check the account's plan and usage before the spike. Credits already ran out once. |
| Scribe Realtime default session limit and model id (`scribe_v3_live` or `scribe_v2_realtime`) | Not verified | Read the realtime API reference and test in the spike |
| Realtime transcript quality for long speech, jargon and accents, compared with batch Scribe | Not verified | Compare against the batch transcript in the spike |
| Echo: coach audio through speakers heard by the mic, counted as presenter words | Not verified | Echo cancellation plus discarding words committed during playback. Test with and without headphones. |
| Delay from slide change to spoken feedback (Gemini plus TTS) | Not verified | Measure in the spike. If over about 6 s, shorten the feedback or use a lighter model. |
| Gemini judging "jargon" and "unclear" reliably from a short transcript | Not verified | Tune on fixtures. Keep "on problem" as the default to limit false positives. |
| Free-plan limits: 15 agent minutes a month (Design A), TTS and Scribe credits (Design B) | Partly verified | Decide the plan (decision 2) |
| Design A only: agent speaks when it should be silent, history shows trigger messages as presenter lines, second agent Security toggles | Not verified | Only relevant if Design A is chosen |
| `onMessage` chunk timing and the `tentative_user_transcript` event | Not verified | Design A only |
| Browser autoplay rules for coach audio | Not verified | Audio starts after a user click (Start recording), which normally satisfies Chrome's rule. Confirm in the spike. |

### Recommended first slice, in order

1. **Slide viewer and mode selector, no AI.** Setup mode selector, PDF.js slide rendering with Previous and Next, per-slide dwell timer, the constants file, the existing recorder, and the existing flow after End Presentation. Silent regression check. No credits.
2. **Guardrail module and fixture.** Pure functions for words, WPM, dwell, cooldown, no-repeat and the "on problem" decision, tested against `fixtures/coaching-session.json`. No credits.
3. **Live per-slide words spike.** Scribe token route, the one-stream tee, word counts and WPM shown on screen per slide, no AI voice. This settles the microphone, plan and latency unknowns with one short credit-gated run.
4. **Manual "Coach me on this slide".** `/api/coach/feedback` and `/api/coach/speak`, caption and audio.
5. **Automatic triggers** with the guardrails, then the "every slide" option.
6. **Report integration** (`coaching` field in `/api/evaluate`, optional report section).

Steps 1 and 2 are safe to start as soon as you approve the direction. Step 3 needs your decisions below.

Status: the product owner approved Design B. Step 1 is built (see "Live coaching step 1" below).

### Open question: is the MediaRecorder needed at all in Live coaching?

The question: does the Scribe Realtime transcript plus its word timestamps cover everything the coach and the report need, so the MediaRecorder could be dropped in Live coaching? This answer comes from the docs and the earlier findings. Nothing was run.

| Need | Covered by Scribe Realtime alone? | Basis |
|---|---|---|
| Per-slide text and word counts for the coach | Yes, if `includeTimestamps` is on | Committed transcripts with word-level `start` and `end` (client-side-streaming doc, `scribe.d.ts`). Not tested live. |
| Per-slide WPM | Yes | Words in the slide's time window divided by its dwell time. Same rule as Silent mode. |
| Presentation transcript for Q&A and the report | Probably | Concatenated committed transcripts. The Q&A route needs the same fields as `/api/transcribe` returns (text, words, duration). The word shape in the SDK (`text`, `start`, `end`, `type`, `logprob`) matches, but the mapping was not tested. |
| Whole-presentation pace for the report | Yes | Word count divided by recorded duration, as in FR-07. |
| Filler words kept | Probably | `noVerbatim` defaults to false in the SDK types, so fillers should stay. Same default as batch Scribe, where fillers were not confirmed live either. |
| Transcript accuracy comparable to batch | **Not verified** | Milestone 2 tested only batch `scribe_v2`. Realtime accuracy on long speech, jargon and accents is untested. ElevenLabs' accuracy claims for Scribe v3 Live are marketing pages. |
| Keeping the audio so a failed transcription can be retried (FR-04, FR-05) | **No** | Realtime keeps no audio. If the connection drops, the server limit of 15 seconds without client messages is hit, the session cap is reached, or the network fails, the words spoken in that gap are gone and cannot be retried. |
| "A coaching failure must never lose the recording" (PRD Section 9, Section 12) | **No** | Same reason. Without a recorder, a Scribe Realtime failure loses part or all of the presentation. |
| Session cap: the 10-minute cap ends only coaching, and the presentation may run to 20 minutes (FR-04) | **No** | After the cap there would be no transcript for the rest of the presentation unless a recorder runs. |
| Final words at End Presentation | Needs care | The last segment must be committed before the connection closes (`commit()`), or the tail is lost. Not tested. |

**What this means, without assuming.** The docs suggest the transcript is enough for the coach itself. They do not support dropping the recorder for the whole product, because the recorder is the only thing that satisfies the FR-04 and FR-05 retry rule and the "never lose the recording" rule when the live connection fails or hits its cap. So the default for step 3 is to keep the MediaRecorder as a safety recording.

Dropping the recorder would have one real benefit: Scribe Realtime's own microphone option would be the only microphone consumer, so the one-stream sharing problem (and the AudioWorklet) disappears. It is a trade of resilience for simplicity, and it is the product owner's call.

**How to settle it in the step 3 spike** (not run): record the same short speech with the recorder and Scribe Realtime, then compare the realtime transcript with a batch transcription of the recording. Count missing and wrong words, check the last segment arrives on End Presentation, and check what happens when the connection is cut mid-speech. If realtime is close to batch and the product owner accepts that a drop loses the transcript for that stretch (with a clear message), the recorder can go. Until then the recorder stays.

## Live coaching step 2: guardrails and simulation (built)

No credits, no ElevenLabs or Gemini calls, no text to speech, no microphone.

- **`frontend/src/coaching/coachingGuardrails.ts`** is pure TypeScript (no React, no network, no clock). The caller passes every timestamp in milliseconds. It has:
  - a tracker (`applyEvent`) fed by `slide_changed`, `words` (count and the time they were spoken), `feedback_started` and `feedback_ended`. It derives dwell time, word count, wpm and "feedback given" per slide (`slideStats`);
  - `decideAfterSlideChange` (automatic, for the slide just left) and `decideManual` ("Coach me on this slide"), plus `changeSlideAndDecide`, which records a change and decides in one step;
  - `describeDecision`, the text shown in the panel.
  Reason codes are `pace_fast`, `pace_slow`, `slide_complete` and `manual`. There is no jargon or clarity detector. Those come with Gemini in step 4.
- **Every threshold comes from `coachingConfig.ts`.** The only literals elsewhere are the unit conversions 1000 and 60000. The simulation numbers (40 and 10 words, 150, 190 and 90 wpm, 10 s wait) are in the same file.
- **Check order for automatic feedback:** feedback in progress, already covered, left too quickly, too few words, cooldown, then the problem check. Boundaries: exactly the minimum dwell passes, exactly the minimum words passes, exactly 170 or 110 wpm is not a pace problem, exactly the cooldown passes.
- **Simulation panel** (`SimulationPanel.tsx`, `useCoachingSimulation.ts`): shown only in fixture mode. It has the coaching option, the simulated speech buttons, Wait 10 s, Coach me on this slide, Reset, the latest decision, a log, and the current slide's numbers. The real Next and Previous drive the slide changes. Feedback is placeholder text. `SlideViewer` is now controlled by the page (`index` and `onIndexChange`).
- **Tests:** `npm test` runs `coachingGuardrails.test.ts` (38 tests) with Node's built-in `node:test`. Node strips the TypeScript types itself, so no dependency was added. The test files are excluded from the app build and type-checked through `tsconfig.node.json`.

What the tests cover: a slide flipped 50 times in a few seconds, returning to a covered slide, cooldown at 1 ms before and exactly at the limit, cooldown counting from the end of the feedback turn, zero words, one word under and exactly the minimum, exactly the dwell limit, exact and just-past pace thresholds in both directions, both coaching options, the manual button (bypasses problem check, dwell and cooldown; does not bypass minimum words or "already covered"), late words attributed by their own timestamp, invalid word counts, and a slide dropped by the cooldown not being queued. I also changed six comparison operators in the module one at a time (`<` to `<=` and so on) and each change made the tests fail.

Tested in Edge (headless, scripted, backend started with empty API keys): 26 of 26 checks passed. They covered the panel appearing only in fixture mode, fast, slow, cooldown, too-few-words, too-quick, manual and already-covered decisions through the real Next and Previous, 50 flips adding no coaching, the every-slide option, a real PDF with the panel, no outside requests, no uncaught errors, and Silent mode in fixture mode through to the report.

Not verified: behaviour with real speech (word times will come from Scribe Realtime in step 3), the mid-sentence pause rule (`COACHING_SPEECH_PAUSE_MS` is not used yet, see the decisions log), and any real audio.

## Live coaching step 1: slide viewer (built)

No credits, no ElevenLabs or Gemini calls, no recording.

- **Setup page:** a "4. Choose a mode" section with Silent (default) and Live coaching. The mode is stored in `SetupData.mode`, in memory only. The coaching option (every slide or only on a problem) is not shown yet, because nothing uses it until step 3.
- **Live coaching Presentation page:** `frontend/src/coaching/CoachingPresentationPage.tsx` with `SlideViewer.tsx`. It draws the PDF page with PDF.js, with Previous, Next, arrow keys and "Slide N of M". The slide is fitted to the width and to the window height. **Back to setup** returns with the choices kept. There is no way to continue to Q&A from this page yet, because nothing is recorded.
- **Silent mode:** `App.tsx` sends only `mode === 'coaching'` to the new page. Silent still uses the unchanged `PresentationPage`.
- **PDF handling:** `setup/pdf.ts` gained `loadPdfjs()`, which `extractPdf` and the viewer both use, and `PdfResult.file` (the uploaded `File`, kept in React state, `null` for fixture slides). The viewer reads the bytes only when it opens. Nothing is uploaded, written to disk or logged.
- **Fixture mode:** the fixture slides have no PDF, so the viewer shows each slide's text and says "The synthetic sample slides have no rendered pages... The slide text is shown instead." If a real PDF cannot be opened or a page cannot be drawn, the viewer shows the slide text and an error that suggests going back to use Silent mode.
- **Constants:** `frontend/src/coaching/coachingConfig.ts` holds every coaching constant (170 and 110 WPM, 20 words, 5 s dwell, 30 s cooldown, 15 s and 35 words, 1500 ms pause, 600 s session cap) and the mode and option types. Only the mode type and default are used so far.

Tested in Edge (headless, driven over the DevTools protocol with a throwaway script), with the backend started with empty API keys so no outside service could be called:

| Check | Result |
|---|---|
| Mode selector shown, Silent selected by default | Pass |
| Real 3-page text PDF: page 1 and page 2 drawn on the canvas (non-blank pixels), arrow key moves to page 3, Previous disabled on slide 1, Next disabled on the last slide | Pass |
| No recording controls in coaching step 1 | Pass |
| No `/api` request and no non-localhost request after Start Presentation | Pass |
| Back to setup keeps the PDF and the mode | Pass |
| Fixture slides in Live coaching: text shown with the notice, slide 2 text correct | Pass |
| Silent mode in fixture mode, end to end: Start recording, End Presentation, fixture transcript, fixture Q&A, Generate report, report shown | Pass |
| No external host contacted in the Silent run, no uncaught page errors | Pass |

Frontend `tsc -b`, `npm run lint` (0 errors, 1 existing warning in `Lab.tsx`) and `npm run build` pass. The backend was not changed (its typecheck passes).

Not verified: Silent mode with a real microphone, real Scribe, the real agent and real Gemini (no credits used, as instructed); rendering of a real landscape slide deck with images and non-Latin fonts (only a generated text-only portrait PDF was drawn); browsers other than Edge/Chromium.

## Decisions log

| Decision | Reason |
|---|---|
| Backend is Express 5 + TypeScript (ESM, `tsx` for dev). Frontend is Vite + React 19 + Tailwind 4 (`@tailwindcss/vite`). | Matches AGENTS.md stack. |
| Frontend reaches the backend through a Vite dev proxy for `/api`, not CORS. | No cross-origin setup and nothing to misconfigure for a local demo. |
| `strict: true` added to `frontend/tsconfig.app.json`. | AGENTS.md asks for strict mode. The Vite template did not set it. |
| Scribe model is the constant `scribe_v2` in `backend/src/config.ts`. | Model name used in the current docs examples. Not a secret or URL. Change in one place if needed. |
| Upload cap is 50 MB, held in memory by multer, never written to disk. | Fits the 20-minute cap with headroom. Honors the privacy rule. |
| `/api/transcribe` returns the word list (`text`, `type`, `start`, `end`, `logprob`) without per-character data. | FR-05 and FR-07 want word-level data. Characters are not needed. |
| Added `GET /api/agent/conversation/:id`. | Needed to fetch the stored transcript (finding 6). AGENTS.md allows route changes. |
| `/api/agent/session` accepts `connection: "websocket" or "webrtc"`. | Cheap to offer and lets Milestone 2 compare latency. Drop one in Milestone 5 once measured. |
| Persona prompts live in `backend/src/personas.ts`. They were drafts in Milestone 2 and were rewritten in Milestone 5 (see below). | Needed to test overrides. |
| No first-message override. The agent opens with its dashboard greeting. The system prompt override tells it to ask its first grounded question after the user replies. Style A and the slide-line template are removed. | First-message overrides are rejected on the Free plan, and the product owner chose to stay on Free. Product owner decision. |
| `GET /api/agent/conversation/:id` and the persona prompts in `backend/src/personas.ts` stay. The persona prompts are drafts to be tuned after the live run. | Product owner decision. |
| Stay with overrides. Dynamic variables are investigated only if the live run shows overrides are rejected or unusable. | Product owner decision, matches the PRD. |
| Milestone 3: PDF text is extracted in the browser with `pdfjs-dist` 6.5.438. The worker is loaded with Vite's `?url` import and set through `GlobalWorkerOptions.workerSrc`. PDF.js loads only when a file is chosen. | PRD stack. Lazy loading keeps the setup page bundle small. |
| A PDF is rejected as unreadable when more than half of its pages have fewer than 50 characters of extracted text. The error lists the empty pages and the low-text pages. A PDF that passes but has some low-text pages shows a warning that names them. | Product owner definition ("fewer than 50 characters on most pages"). "Most" is read as more than half. |
| Text is extracted per page. Whitespace inside each line is collapsed, blank lines are dropped, and line breaks come from PDF.js `hasEOL`. Each page becomes `{ page, text }`, the same shape `/api/agent/session` accepts. | Preserves page boundaries (FR-01). |
| A file must end in `.pdf` and must not report a non-PDF MIME type. Damaged files (`InvalidPDFException`) and password-protected files (`PasswordException`) get their own messages. | FR-01 and PRD Section 9. |
| The background text area is limited to 2,000 characters. | Matches the backend limit on `background` in `/api/agent/session`. |
| Routing is a pathname check in `App.tsx` (`/lab` shows the test page), with no router library. Vite's dev and preview servers fall back to `index.html` for `/lab`. | Two routes do not justify a dependency. |
| Setup data (`pdf`, `background`, `persona`) is held in `App` React state, in memory only. Start Presentation saves it and shows a confirmation, because the Presentation page is Milestone 4. | AGENTS.md state and privacy rules. |
| Fixture mode is a checkbox in `App.tsx`, defaulting to `VITE_FIXTURE_MODE`. The fixtures are JSON in the root `/fixtures` folder, imported by `frontend/src/fixtures.ts`. Vite's `server.fs.allow` includes that folder. The test page's sample deck and transcript now come from the same fixture files. | AGENTS.md "fixtures first" and credits rules. One source for the sample data. |
| Milestone 4: the Presentation page opens in a "ready" state, and recording starts when you click **Start recording**, which triggers Chrome's permission prompt. It does not start on page load. | The permission prompt follows a click. React StrictMode runs mount effects twice in development, which would open the microphone twice. |
| The recorder hook moved from `frontend/src/feasibility/` to `frontend/src/shared/useRecorder.ts`, unchanged. The Presentation page and `/lab` both use it. | Reuse the MediaRecorder code verified live in Milestone 2. Only the import paths on `/lab` changed. |
| The 20-minute safety cap stops the recorder and releases the microphone, then waits for a **Transcribe recording** click. A warning shows 2 minutes before the cap. Silence never ends the recording. | FR-04. Real Scribe calls stay behind a click and never run on their own. |
| Pace is the Scribe word count (items of type `word`) divided by the recorded duration in minutes. The duration is measured from recorder start to stop. | FR-04 and FR-07. Bracketed audio events are not counted as words. |
| If transcription fails, the recording stays in memory and **Retry** re-sends the same audio. A 422 `empty_transcript`, a transcript empty after tag stripping, or a 0-byte recording shows a message and **Record again**. | FR-05 and PRD Section 9. |
| The transcript result (stripped and raw text, words, word count, duration, pace, recording format and size, fixture flag) is held in `App` React state for Milestone 5. **Continue to Q&A** is enabled once the transcript is non-empty. The audio itself is not kept after transcription. | Milestone 5 needs these values. Privacy rule: nothing is written to disk. |
| Milestone 5: the backend builds the whole system prompt in `backend/src/personas.ts`. The frontend sends only the persona, background, slides and transcript to `POST /api/agent/session`. Each of the four personas has its own manner, focus, question style and way of pushing back, from FR-03. | Task rule: the frontend must not assemble the prompt. Distinct instructions per persona (FR-03). |
| The prompt marks the presenter's background, slides and transcript as data, not instructions, and removes lines that imitate its section markers. | The material comes from the user and goes straight into the prompt. |
| The prompt tells the agent to wait for the user's reply to the dashboard greeting, ask 3 to 5 main questions plus follow-ups, not repeat itself, not invent facts, and close briefly, then end the conversation. | FR-06 and the Milestone 2 opening finding. |
| `POST /api/agent/session` rejects an empty transcript with 400 `empty_transcript`. | FR-05: no Q&A without a transcript. |
| Distinct error codes: `agent_not_configured` (503), `quota_exceeded` (402), `agent_auth`, `agent_not_found`, `agent_unreachable`, `agent_session_failed` (502), and on the history route `history_not_ready` (404), `history_auth`, `history_failed`. `quota_exceeded` is checked first, because ElevenLabs reports an exhausted quota as HTTP 401, which would otherwise read as a bad key. `/api/transcribe` got the same quota check. | Task item 4. ElevenLabs documents `quota_exceeded` in the 401 detail. |
| A rejected system prompt override cannot be seen when the signed URL is created. It shows up only when the voice session opens. The Q&A page recognises it from the SDK disconnect or error text, or from the history record's error reason, and shows `overrides_rejected` with the dashboard fix. | ElevenLabs checks overrides when the conversation starts, not when the signed URL is issued. |
| The history route returns `ready` (true when the status is `done`) and any error ElevenLabs recorded. The Q&A page polls every 2 s for up to 30 s. It keeps polling through `history_not_ready` and network errors and stops on anything else. | Task item 9. |
| The End Q&A button, the agent's end-call tool and a dropped connection all run the same finish path: end the session, release the microphone, fetch the history, build the final transcript. | Task item 9. The SDK ends the session itself after the agent's end-call tool and reports it as `reason: "agent"`. |
| The final Q&A transcript comes from the history API, with delivery tags stripped, raw text kept, and interrupted lines marked "(interrupted)" in round brackets so a later tag stripper cannot remove the marker. The live SDK transcript is used only if the user picks the labelled lower-accuracy fallback after a history failure. | AGENTS.md transcript rule and Milestone 2 finding 6. |
| Before the session starts, the Q&A page checks that the presentation recording's tracks were released, then opens and immediately closes a microphone stream to get Chrome's permission. A denied prompt then shows a retry. The session itself then opens its own microphone. | FR-04 handoff rule and task item 10. |
| A 20-second watchdog fails the connection with `connection_failed` if the SDK never calls `onConnect`. | The SDK reports a failed start through callbacks, which may never fire if setup stalls. |
| In fixture mode the Q&A replays `fixtures/qa-transcript.json` on its own timing through the same SDK callbacks and finish path, ending with an agent hang-up. `VITE_FIXTURE_SPEED` speeds up the replay for testing. | Task item 11. Downstream state is the same as a real run, with `source: "fixture"`. |
| The Q&A result (clean and raw transcript, turns, turn count, duration, source, conversation id, persona, how it ended) is held in `App` React state and sent to `/api/evaluate` by **Generate report**. | Milestone 6 needs these values. |
| Milestone 6: Gemini is called through `ai.interactions.create` with `response_format` (installed `@google/genai` 3.6.1). The model is `GEMINI_MODEL`, default `gemini-3.8-flash`. | Matches the current structured-output docs. The default is free of charge on the Free tier (pricing page). |
| The report schema is the one proposed by the product owner, unchanged. The backend adds `persona`, `overallScore` and `delivery`. List lengths are capped by the backend (5 strengths, 5 weaknesses, 5 improvements, 8 Q&A entries) instead of in the Gemini schema. | The docs warn that `maxItems` enlarges the schema Gemini compiles and can cause a 400. |
| Evidence must be copied from the transcripts. The backend checks each excerpt against both transcripts and allows up to 35 words, a little above the "about 25" asked for. | The schema cannot express either rule. A small margin avoids rejecting near-misses. |
| Feedback that mentions eye contact, body language, posture, gestures, facial expression or tone of voice is treated as malformed. "Confidence" is not on the list. | PRD Delivery rules. "Confident" is common in ordinary feedback ("answer with confidence in the numbers"), so blocking it would reject valid reports. |
| The Gemini SDK's own retries are off (`maxRetries: 0`), with a 60 s timeout. The only retry is the one after a malformed answer. | AGENTS.md "retry once". Keeps report time predictable. |
| In fixture mode the backend validates the synthetic report from `/fixtures` instead of calling Gemini, so the fixture path goes through the same code. | Fixtures first, no credits. |
| Milestone 7: **Start new session** clears setup, transcripts, Q&A and report, and remounts every page, so nothing carries over between demo runs. A report answer that arrives after a new session starts is ignored. | Task item 2. |
| `GET /api/preflight` returns booleans for each variable and for transcription, voice Q&A and report. It makes no outside call, so the Setup page loads it automatically. `GET /api/preflight/elevenlabs-credits` reads the documented subscription endpoint, behind a button. | Task item 5 and the credits rule. |
| The backend's catch-all error handler logs only the error class name. | Privacy: an error message could contain presenter content. |
| Live coaching (PRD v2.0) is a second, selectable mode. Silent stays the default and unchanged. | Product owner decision. |
| The coach is **Design B**: Scribe Realtime (speech to text), Gemini (decides and words the feedback), ElevenLabs text to speech (voice). It is one-way spoken feedback and not a conversational agent. No agent session is opened during the presentation. The Q&A stays an ElevenLabs agent session. | Product owner decision. Reasons from the Milestone 8 research: an agent's silence cannot be guaranteed (it answers each detected user turn, and `skip_turn` is chosen by its language model), trigger messages sent with `sendUserMessage` count as user speech, and agent sessions are billed by connection time (a talking presenter gets no silence discount, and the Free plan has 15 agent minutes a month). |
| `FEEDBACK_MAX_WORDS = 35`. | Product owner decision. About 15 seconds of speech (`FEEDBACK_MAX_SECONDS`). The backend prompt and validator enforce the word cap. |
| `COACHING_SPEECH_PAUSE_MS = 1500`. | Product owner decision. The presenter counts as mid-sentence while the live transcript changed within this time. Feedback waits for the pause. |
| `COACHING_SESSION_CAP_SECONDS = 600`. | Product owner decision. Set as `max_session_duration_seconds` on the Scribe Realtime token, so ElevenLabs enforces it. Only coaching ends at the cap. The presentation and recording continue. |
| All coaching constants live in one file, `frontend/src/coaching/coachingConfig.ts`. The backend gets `maxFeedbackWords` in the request and clamps it. | Avoids two copies of the numbers. |
| The AGENTS.md credits rule now covers Scribe Realtime and text to speech. Each starts only from a user click and never in tests, builds, page load or fixture mode. | Product owner decision. Both use ElevenLabs credits. |
| The MediaRecorder stays in Live coaching by default until the step 3 spike answers the open question above. | Realtime keeps no audio, so it cannot satisfy the FR-05 retry rule or "never lose the recording" if the live connection fails. Not a final decision. |
| Live coaching step 1 (slide viewer) reuses the PDF.js loader from `setup/pdf.ts`. The uploaded file is kept in memory in React state (`PdfResult.file`) and read only when the viewer opens. | "Reuse the existing loader" and the memory-only rule. |
| Step 2 guardrails: **"Coach me on this slide" does not bypass "already covered".** A slide that already got feedback (automatic or manual) gets a "this slide already got feedback" message. It still bypasses the problem check, the minimum dwell and the cooldown, and it does not bypass the minimum words. | PRD FR-11 says the button bypasses dwell and cooldown, and that a slide counts as covered after on-demand feedback. It is silent about asking twice. Refusing is the simplest reading and stops a double click from repeating feedback. Easy to relax later (one check in `decideManual`). Tell me if you want a repeat allowed. |
| "Pace is judged only with enough words" uses `MIN_WORDS_PER_SLIDE`, not a separate constant. | Automatic feedback already needs that many words, so one constant covers both. |
| Pace is words divided by time on the slide, as in PRD FR-11. Silence at the start of a slide counts as time, so a slow start can read as slow pace. | Follows the PRD. Worth revisiting after the live spike if it flags too often. |
| Automatic feedback is judged on the visit just ended (that stay's time and words). The manual button uses everything said on the slide across visits, and gives a pace flag only if the time on the slide is at least `MIN_SLIDE_DWELL_SECONDS`. | A flick back to an old slide must not trigger feedback about earlier speech. "So far on this slide" is the PRD wording for the button. The dwell condition stops a very short stay from producing a huge wpm. |
| Words are attributed to a slide by their own timestamp, not by when they arrive. | Live transcripts arrive late. Words said on slide 1 still count for slide 1 after the presenter has moved on. |
| The cooldown counts from the end of the last feedback turn. In the simulation the placeholder feedback is instant, so it counts from the moment of the decision. | PRD FR-12 wording. Real audio will give a real end time in step 4. |
| The mid-sentence rule (`COACHING_SPEECH_PAUSE_MS`) is not built in step 2. | It needs timestamps of live partial transcripts, which exist only after the step 3 spike. Step 5 adds it when automatic triggers go live. |
| The coaching option and "Coach me on this slide" appear only inside the fixture-mode simulation panel for now. | Outside fixture mode there is no speech data yet, so the button could only say "too few words". They move to the live page in step 4. |
| Unit tests use Node's built-in `node:test` with `npm test`, with no new dependency. Needs Node 22.18 or newer, which strips TypeScript types itself. Test files are excluded from `tsconfig.app.json` and checked through `tsconfig.node.json`. | The guardrail module is pure, so no browser test environment is needed. Vitest is the alternative if component tests are wanted later. |

## Open questions for the product owner

1. **Overrides vs dynamic variables.** ElevenLabs now recommends dynamic variables. The PRD specifies overrides, and the system prompt override works, so that is what is built. Switching later would mean putting placeholders in the dashboard prompt instead.

### Live coaching decisions needed (Milestone 8)

Decided by the product owner: **1.** Design B is approved. **5.** The proposed values are accepted (`FEEDBACK_MAX_WORDS = 35`, `COACHING_SPEECH_PAUSE_MS = 1500`, `COACHING_SESSION_CAP_SECONDS = 600`). Still open: 2, 3, 4, and the MediaRecorder question above.

1. ~~Design A or Design B?~~ Design B. PRD FR-11, Milestones 8 and 9 and the AGENTS.md credits rule are updated.
2. **Which ElevenLabs plan for the demo?** The Free plan has 15 agent minutes a month, and its credits already ran out once. I could not check whether Scribe Realtime or text to speech are available on your plan.
3. **Which voice for the coach?** Design B needs `ELEVENLABS_COACH_VOICE_ID`. Use the same voice as the Q&A agent so the audience member sounds the same.
4. **May a short live spike run?** It tests one microphone stream feeding both the recorder and Scribe Realtime, and measures latency. It uses a few minutes of credits and would be behind a button.
5. **Proposed new values.** Confirm `FEEDBACK_MAX_WORDS = 35`, `COACHING_SPEECH_PAUSE_MS = 1500` and `COACHING_SESSION_CAP_SECONDS = 600`.
