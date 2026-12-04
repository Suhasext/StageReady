# Development guide

Commands, environment variables, fixture mode, the one-time ElevenLabs agent setup, running the voice Q&A and the demo runbook. The short version is in the README quick start.

Back to the [README](../README.md).

## Setup

Requirements: Node 22.13+ (tested on Node 24; `pdfjs-dist` needs 22.13 or later), desktop Chrome.

```
# Backend (from /backend)
cp .env.example .env     # then fill in the three keys (Windows: copy .env.example .env)
npm install
npm run dev              # http://localhost:5000, PORT from .env
npm run typecheck        # tsc --noEmit
npm run build            # tsc to dist/ (test files excluded, see tsconfig.build.json)
npm test                 # backend unit tests (Gemini retry, coaching comments), fake model, no network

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

`GEMINI_THINKING_LEVEL` is optional too (`low`, `medium` or `high`; empty keeps the model's default). See [Gemini check and GEMINI_THINKING_LEVEL](REPORT.md#gemini-check-and-gemini_thinking_level-build-step-9). `GEMINI_MODEL` is optional. The default, `gemini-3.8-flash`, is listed as "Free of charge" on the Free tier on the [Gemini pricing page](https://ai.google.dev/gemini-api/docs/pricing) (checked 2026-11-28). `gemini-4-carbon`, `gemini-4-argon` and `gemini-4-neon` are not available on the Free tier.

## Fixture mode (no ElevenLabs or Gemini calls, no credits)

Fixture mode replays the synthetic test data in `/fixtures` (see [fixtures/README.md](../fixtures/README.md)) instead of calling ElevenLabs or Gemini. It is **off by default**.

- **Turn it on for one session:** open the **Dev / Lab** drawer (the paperclip button at the bottom right of any page) and tick **Fixture mode**. A "Fixture mode" badge then shows in the top bar. The drawer's checkbox can turn it off again.
- **Make it the default:** create `frontend/.env.local` with `VITE_FIXTURE_MODE=true`, then restart `npm run dev` (Vite reads it at startup). The drawer's checkbox can still turn it off.

What it does:
- **Home and Setup pages:** **Try with Sample Deck** (Home) and **Use the sample deck instead** (Setup) load the six fixture slides and the sample background without a PDF. They work with fixture mode on or off.
- **Presentation page:** Start recording runs a simulated recording with no microphone. End Presentation shows the fixture transcript instead of uploading to `/api/transcribe`. Duration and pace use the fixture's 62 s, and the page labels the result as synthetic.
- **Q&A page:** Start Q&A replays the synthetic Professor Q&A from `fixtures/qa-transcript.json` on its recorded timing (about 80 s), with the speaking and listening indicator. No microphone, no backend call, no ElevenLabs call. It ends the way a real agent does, with a hang-up, and goes through the same "Finalizing transcript" step. End Q&A stops it early and keeps the turns heard so far. Set `VITE_FIXTURE_SPEED=4` in `frontend/.env.local` to replay it four times faster.
- **Report page:** Generate report sends the session to `/api/evaluate` with `fixture: true`. The backend does not call Gemini. It runs the synthetic report in `fixtures/report-output.json` through the same validation as a real Gemini answer, adds the overall score and Delivery, and the page labels it "Synthetic report". The synthetic report is the same for all four personas, and it only passes validation against the fixture transcripts (its evidence quotes must appear in them).
- **Test page (`/lab`)** (available in `npm run dev`, and in a production build only when it was built with `VITE_ENABLE_LABS=true`):
  - Transcription returns the fixture presentation transcript (with synthetic word timestamps) instead of calling `/api/transcribe`.
  - Both Q&A buttons replay the fixture Q&A (Professor persona) instead of starting an agent session, then load the fixture conversation history.
  - Every item in the status panel stays `pending`, and the results JSON has `"fixtureMode": true`, because synthetic data verifies nothing.
- **Start recording:** on `/lab`, it still opens the microphone in fixture mode. The page uses the recording only for the format, size and duration fields.

With fixture mode off, nothing is requested automatically when a page loads. `GET /api/preflight` runs when you open the Dev / Lab drawer, `GET /api/health` runs just before the first action that spends credits (to learn whether an access code is needed), and `/lab` calls `GET /api/health` too. None of them calls ElevenLabs or Gemini. Transcription runs only after you click End Presentation (or Retry, or Transcribe recording after the safety cap). Agent sessions run only after you click **Start Q&A** (or **Try again**) on the Q&A page, or a button on `/lab`. Gemini runs only after you click **Generate report** (or **Retry** on the Report page). **Check ElevenLabs credits** in the Dev / Lab drawer reads your balance only when clicked, and uses no credits.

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

Open `http://localhost:5173/` in desktop Chrome, then open the **Dev / Lab** drawer (bottom right). Its status line should read "Backend: connected", with Transcription, Voice Q&A and Report all "ready". If one says "missing", set that variable in `backend/.env` and restart the backend. The line shows only whether each variable is set, never its value.

### Preflight checklist (do this an hour before)

- [ ] **ElevenLabs credits.** Click **Check ElevenLabs credits** in the Dev / Lab drawer, or open the ElevenLabs dashboard. A 5-minute talk plus a 3-minute Q&A needs transcription credits and Conversational AI call minutes; rehearsals use them too. The Free plan ran out during Milestone 2.
- [ ] **ElevenLabs agent.** In the dashboard: the generic first message is set, the System prompt override is on in the Security tab, and the End call tool is present.
- [ ] **Gemini key.** Open [Google AI Studio](https://aistudio.google.com/rate-limit) and check that the key's project is active and not over its limits. No API reports the remaining Gemini quota (see "Credits and usage" below), so this is a manual check.
- [ ] **One full rehearsal** with fixture mode off, end to end, on the demo machine.
- [ ] **Desktop Chrome**, latest version. Other browsers are not supported.
- [ ] **Wired headphones.** Bluetooth headsets can switch to a low-quality call mode and add delay. Without headphones the agent can hear itself.
- [ ] **Quiet room.**
- [ ] **Correct microphone.** In Chrome, open `chrome://settings/content/microphone` and choose the headset microphone. After the first permission prompt, the camera/lock icon in the address bar also lets you switch it.
- [ ] **Fixture mode off** (no "Fixture mode" badge in the top bar) for the live run.
- [ ] **Backup ready:** fixture mode tested once, and the screen recording (below) on the desktop.

### Recommended demo flow (about 8 minutes)

1. Setup: upload a short text-based PDF (5 to 8 slides), add one line of background, choose **Professor** (the persona verified live in Milestone 2).
2. Presentation: click **Start recording**, present for 1 to 2 minutes, click **End Presentation**. Point out the silent audience, the timer and "Transcribing…".
3. Show the transcript and pace, then **Continue to Q&A**, **Start Q&A**.
4. Reply to the greeting ("Yes, go ahead"), then answer two or three questions. Let the agent close, or click **End Q&A**.
5. **Generate report**. Walk through the overall score, one category with its evidence quotes, Delivery (pace only, not scored) and the Q&A feedback.
6. Optional: **Start new session** and show a second persona in fixture mode, which takes about two minutes and uses no credits.

### Known limitations

- Not yet run end to end with real services. See the Milestone 7 notes in [ERROR_HANDLING.md](ERROR_HANDLING.md).
- The agent always opens with the same dashboard greeting, and its first real question comes after your reply (Free-plan limit on first-message overrides).
- Delivery reports pace only. Tone, pauses, filler words and body language are never assessed.
- Image-only slides are not read (no OCR). Only text in the PDF reaches the AI.
- Reloading the page loses the session. Nothing is saved.
- The report quotes the transcripts, so transcription mistakes can show up in its evidence.
- On the Gemini Free tier, Google may use the content to improve its products (pricing page). Do not use confidential material.

### Fallback plan

1. **Fixture mode as the backup demo.** Switch on **Fixture mode** in the Dev / Lab drawer. The whole flow then runs with synthetic data and no microphone, ElevenLabs or Gemini: Setup ("Try with Sample Deck"), Presentation, Q&A replay (about 80 s, or 10 s with `VITE_FIXTURE_SPEED=8`), and a synthetic report. Every fixture result is labelled synthetic. Say so on stage.
2. **Pre-recorded run** (PRD 5.3 requires one). Record a full successful live run before the demo:
   - Windows: press **Win+Alt+R** (Xbox Game Bar) to start and stop recording the Chrome window. To capture your voice, press **Win+G** and turn on the microphone in the Capture widget. Files go to `Videos\Captures`.
   - macOS: press **Cmd+Shift+5**, choose "Record Selected Portion" over the Chrome window, and under Options pick the headset microphone.
   - The agent's voice plays through headphones, so the recording must capture system audio as well as the microphone. Check this in a 20-second test recording first. If the agent's voice is missing, play it through speakers for the recording only.
   - Keep the recording to the 8-minute flow above, check it plays back with both voices audible, and keep a copy offline.

### Credits and usage

- **ElevenLabs:** `GET /v1/user/subscription` ([API reference](https://elevenlabs.io/docs/api-reference/user/subscription/get)) returns `character_count` and `character_limit` for the billing period. The backend reads it at `GET /api/preflight/elevenlabs-credits`, only when you click the button. It is not verified against a real key; if the key lacks the User read permission it returns `credits_auth`, and the dashboard is the fallback. How credits map to call minutes depends on the plan; see the ElevenLabs dashboard.
- **Gemini:** none found. The [rate limits page](https://ai.google.dev/gemini-api/docs/rate-limits) says limits "can be viewed in Google AI Studio" and lists no API for remaining quota, so the app does not check it. A used-up quota shows as `gemini_quota_exceeded` when you generate a report.
