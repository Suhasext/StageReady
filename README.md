# StageReady

Voice-first AI presentation simulator (hackathon MVP, local demo). Product source of truth: `StageReady_PRD.md`. Agent rules: `AGENTS.md`.

Status: **Milestone 1 (setup) done. Milestone 2 (voice feasibility) closed as partially verified (see "Milestone 2 findings"). Milestone 3 (setup UI and PDF processing) done. Milestone 4 (presentation recording) built; the real-microphone run in Chrome is still to be done by the product owner. Milestone 5 (voice Q&A) built and tested in fixture mode and against local fakes; no real ElevenLabs voice session has been run with it yet.** Milestone 6 and later are not started.

Pages: `http://localhost:5173/` is the Setup page (Milestone 3). Start Presentation opens the Presentation page (Milestone 4), and Continue to Q&A opens the Q&A page (Milestone 5), all in the same tab. Neither later page has a URL of its own, and reloading returns to Setup. `http://localhost:5173/lab` is the Milestone 2 voice test page, kept for reference. The test page can use ElevenLabs credits, but only when you click its buttons.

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
```

Set `BACKEND_URL` before `npm run dev` in `/frontend` if the backend is not on `http://localhost:5000`.

`backend/.env` is git-ignored. `backend/.env.example` has the empty placeholders:

```
PORT=5000
ELEVENLABS_API_KEY=
ELEVENLABS_AGENT_ID=
GEMINI_API_KEY=
```

`GEMINI_API_KEY` is not used until Milestone 6.

## Fixture mode (no ElevenLabs calls, no credits)

Fixture mode replays the synthetic test data in `/fixtures` (see `fixtures/README.md`) instead of calling ElevenLabs. It is **off by default**.

- **Turn it on for one session:** tick the "Fixture mode" checkbox in the bar at the top of any page.
- **Make it the default:** create `frontend/.env.local` with `VITE_FIXTURE_MODE=true`, then restart `npm run dev` (Vite reads it at startup). The checkbox can still turn it off.

What it does:
- **Setup page (`/`):** shows a "Use the synthetic sample slides (fixture)" button, which loads the six fixture slides and the sample background without a PDF.
- **Presentation page:** Start recording runs a simulated recording with no microphone. End Presentation shows the fixture transcript instead of uploading to `/api/transcribe`. Duration and pace use the fixture's 62 s, and the page labels the result as synthetic.
- **Q&A page:** Start Q&A replays the synthetic Professor Q&A from `fixtures/qa-transcript.json` on its recorded timing (about 80 s), with the speaking and listening indicator. No microphone, no backend call, no ElevenLabs call. It ends the way a real agent does, with a hang-up, and goes through the same "Finalizing transcript" step. End Q&A stops it early and keeps the turns heard so far. Set `VITE_FIXTURE_SPEED=4` in `frontend/.env.local` to replay it four times faster.
- **Test page (`/lab`):**
  - Transcription returns the fixture presentation transcript (with synthetic word timestamps) instead of calling `/api/transcribe`.
  - Both Q&A buttons replay the fixture Q&A (Professor persona) instead of starting an agent session, then load the fixture conversation history.
  - Every item in the status panel stays `pending`, and the results JSON has `"fixtureMode": true`, because synthetic data verifies nothing.
- **Start recording:** on `/lab`, it still opens the microphone in fixture mode. The page uses the recording only for the format, size and duration fields.

With fixture mode off, the only automatic request is `GET /api/health`, which uses no credits. Transcription runs only after you click End Presentation (or Retry, or Transcribe recording after the safety cap), and agent sessions only after you click **Start Q&A** (or **Try again**) on the Q&A page, or a button on `/lab`.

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
6. "Q&A complete" shows the turn count, the duration and the final transcript. **Generate report** is disabled until Milestone 6.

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
| The Q&A result (clean and raw transcript, turns, turn count, duration, source, conversation id, persona, how it ended) is held in `App` React state for Milestone 6. **Generate report** is disabled. | Milestone 6 needs these values. |

## Open questions for the product owner

1. **Overrides vs dynamic variables.** ElevenLabs now recommends dynamic variables. The PRD specifies overrides, and the system prompt override works, so that is what is built. Switching later would mean putting placeholders in the dashboard prompt instead.
