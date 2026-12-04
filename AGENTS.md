# AGENTS.md — StageReady

Instructions for coding agents working in this repository.

## Source of truth

- `StageReady_PRD.md` is the product source of truth. Read it before implementing any feature.
- If this file and the PRD conflict, the PRD wins. Tell the user about the conflict.
- Follow the milestone order in PRD Section 11. Milestone 2 (voice feasibility) was closed as partially verified by the product owner; its findings are in docs/MILESTONE_2_FINDINGS.md. Later milestones proceed in order.
- PRD v2.0 adds the Live coaching mode (FR-09 to FR-13). The product owner approved Design B for the coach: Scribe Realtime, Gemini and ElevenLabs text to speech. The coach is one-way spoken feedback and is not an ElevenLabs agent session. Build it in the Milestone 9 step order. Step 3 (live spike) needs the user's approval before it runs.
- PRD v2.1: a Vercel deployment for a demo is approved, replacing "public deployment" as out of scope. The audit and plan are in docs/VERCEL_DEPLOYMENT.md. The product owner has answered the decisions (access code, lower recorder bitrate, hidden lab pages, rate limit in Log mode, two projects, Hobby). Build step 7 prepares the deployment but does not deploy.

## What this project is

StageReady is a voice-first AI presentation simulator. A user uploads a PDF deck, picks an audience persona, records their presentation, then faces a spoken Q&A with an AI audience member and receives a structured feedback report.

There are two presentation modes, chosen on the Setup page:

- **Silent** (default): the AI stays silent while the user presents. This is the original flow and must keep working exactly as it does.
- **Live coaching**: the user presents through their own PDF slides and the AI gives short spoken coaching feedback after slides, under the guardrails in PRD FR-11 and FR-12. The Q&A and report still follow.

This is a two-person hackathon MVP for a demo. It runs locally, and a Vercel demo deployment is approved (see below). Simple and working beats clever and complete.

**Priority rule:** a working end-to-end flow (upload, present, voice Q&A, report) matters more than extra features or visual polish.

## Stack

| Layer | Technology |
|---|---|
| Frontend | React + Vite, TypeScript, Tailwind CSS |
| PDF extraction | PDF.js (in the browser) |
| Audio capture | Browser MediaRecorder API (desktop Chrome is the target) |
| Backend | Node.js + Express (TypeScript preferred) |
| Transcription | ElevenLabs Scribe |
| Voice Q&A | ElevenLabs Conversational Agents via the ElevenLabs React SDK |
| Live coaching (v2.0) | ElevenLabs Scribe Realtime (speech to text), Gemini (decision and wording), ElevenLabs text to speech (voice). No agent session. |
| Evaluation | Google Gemini API |
| State | Frontend React state. No database. The backend stays stateless. |

## Repository layout

Keep this layout unless the user approves a change. The approved Vercel demo may add `vercel.json` and `.vercelignore` files under `/frontend` and `/backend` once the plan is approved.

```
/frontend        React + Vite app
/backend         Express API, holds all secrets
/fixtures        Synthetic test data replayed in fixture mode
/StageReady_PRD.md
/AGENTS.md
/README.md       Short overview, screenshots, quick start, project status
/docs            Detailed docs: DEVELOPMENT.md (setup, commands, fixture mode, runbook), DECISIONS.md (the decisions log),
                 MILESTONE_2_FINDINGS.md, LIVE_COACHING_DESIGN.md, REPORT.md, ERROR_HANDLING.md, VERCEL_DEPLOYMENT.md
/docs/screenshots  Images used in the README
```

## Commands

```
# Backend (from /backend)
npm install
npm run dev        # Express server, PORT from .env (default 5000)
npm run typecheck
npm test           # unit tests with a fake Gemini, no network
npm run gemini-check   # the owner runs this: four small Gemini calls with dummy data, timings and counts only. Agents never run it (it makes live Gemini calls).
npm run build

# Frontend (from /frontend)
npm install
npm run dev        # Vite dev server
npm run lint
npm test           # coaching guardrail unit tests (Node's built-in test runner, no extra dependency)
npm run build      # Must pass before a milestone is considered done
```

Run the type-check, lint and build for any project you changed before finishing a task.

## Non-negotiable rules

1. Do not invent product features or expand scope. Anything in PRD Section 10 (Out of Scope) is forbidden unless the user explicitly approves it. Live coaching (PRD v2.0) is approved only as written in FR-09 to FR-13.
2. Do not add authentication, user profiles, a database, or persistent history. Deployment: a Vercel deployment for a demo is approved (see "Vercel demo deployment" below). Do not add any other hosting or deployment infrastructure. A shared demo access code (`DEMO_ACCESS_CODE`) is approved for the Vercel demo only: no accounts, profiles or database. Any other form of authentication still needs the user's explicit approval.
3. The Q&A must be voice. Do not substitute a text chat for the spoken interaction.
4. **Silent mode:** the AI must stay silent during the presentation. No interruptions, no live coaching.
   **Live coaching mode (exception, and the only one):** the AI may speak during the presentation only when all of these hold:
   - It is triggered by a slide change or by the user clicking **Coach me on this slide**. Never on a timer, never in reaction to silence.
   - The user is not mid-sentence.
   - The feedback is about the slide just finished, and is at most two or three short spoken sentences.
   - The guardrails in PRD FR-12 pass (minimum words, minimum dwell, cooldown, no repeat for a covered slide). The button bypasses dwell and cooldown but not the minimum words.
   - The feedback covers only pace (computed by the app), jargon, and unclear explanation. It never comments on nervousness, emotion, tone, confidence, or body language, and never judges factual correctness.
   - Dropped feedback is not queued.
   Guardrail values are named constants in one config file, not inline numbers.
5. **Both modes:** a presentation ends only when the user clicks **End Presentation**. Never end it automatically on silence, on coaching activity, or when the last slide is reached. The 20-minute recording cap in FR-04 is a safety limit only. A coaching failure (agent connection, rejected override, rendering) must never stop or discard the recording.
6. Never expose secret API keys in frontend code, the browser bundle, logs, or error messages.
7. Do not invent SDK methods, provider endpoints, or API parameters. If you are not sure something exists, check the official documentation. If you cannot verify it, say so and do not guess.
8. Do not silently change architectural decisions. If the PRD's approach does not work, explain why and propose the smallest alternative. Wait for approval for anything major.
9. If a requirement is ambiguous, ask before making a major decision. For minor details, pick the simplest option and note it in the decisions log (docs/DECISIONS.md).

## Architecture rules

- **Secrets live only in `/backend/.env`.** The frontend gets agent connection credentials from `POST /api/agent/session`, never raw keys.
- **Personas:** the four personas (Professor, Investor, Beginner, Interviewer) are defined in PRD FR-03. Use one ElevenLabs agent with a per-session system prompt override, built by the backend. Do not send a first-message override: it is plan-gated and rejected on the ElevenLabs Free plan. If the system prompt override turns out not to be supported, use four agents with four IDs and record the change in the decisions log (docs/DECISIONS.md), `.env.example`, and PRD.
- **The agent speaks first** with a fixed, generic greeting configured as the first message in the ElevenLabs dashboard. The system prompt override tells the agent to ask its first question, grounded in the presentation, after the user replies to the greeting.
- **Microphone handoff:** before the Q&A session starts, stop the MediaRecorder and call `track.stop()` on every track. Two microphone consumers in one tab cause silent failures.
- **Data flow:** PDF text is extracted in the browser. Audio goes to `/api/transcribe`, then to Scribe. The frontend starts the agent session through `/api/agent/session`. The Q&A transcript is collected through a documented SDK or API mechanism. Everything goes to `/api/evaluate` for Gemini.
- **Q&A transcript:** verify how the ElevenLabs SDK exposes it, or use the documented conversation-history API or webhook. Do not assume an undocumented method exists. Use the SDK `onMessage` callback for live display, and the conversation history API (polled until `status` is `done`) as the transcript sent to Gemini.
- **Delivery tags:** always strip bracketed delivery tags such as `[thoughtful]` or `[curious]` from agent text before it is displayed or evaluated.
- **Fixtures first:** build and test with fixtures (saved transcripts) by default. The synthetic fixtures live in `/fixtures`, and fixture mode replays them instead of calling ElevenLabs (see docs/DEVELOPMENT.md).
- **Credits:** any call to ElevenLabs that consumes credits must sit behind an explicit flag or button and must never run automatically, for example on page load, in a test, or in a build step. This covers batch transcription (Scribe), agent sessions, **Scribe Realtime** (creating its token and opening the connection) and **text to speech**. Each of these starts only from a user click (for example Start recording or Coach me on this slide), never on page load, in tests, in builds, or in fixture mode.
- **Evaluation:** use Gemini structured output with a response schema. Validate the result on the backend and retry once if malformed. Never show fabricated results when validation fails. Show an error.
- **Delivery metrics:** only report what can be computed reliably, such as words per minute from word count and recorded duration. If there is no reliable data, return Delivery as "not assessed". Never comment on tone, confidence, or body language.
- **Privacy:** do not write audio, transcripts, or PDFs to disk or logs. Keep them in memory only.
- **Live coaching technical approach (Design B, approved):** Scribe Realtime transcribes the presenter, the backend asks Gemini whether feedback is due, and ElevenLabs text to speech speaks it. Do not open an ElevenLabs agent session for coaching. Some parts are still unverified live (see the open items in docs/LIVE_COACHING_DESIGN.md): sharing one microphone with the recorder, slide assignment from word timestamps, plan availability, the Scribe Realtime session limit and model id. Do not write code that depends on them, and do not assume SDK behaviour, until the live spike (Milestone 9 step 3) is approved and its results are in docs/LIVE_COACHING_DESIGN.md.
- **Live coaching credits:** Scribe Realtime and text to speech consume ElevenLabs credits. The Scribe Realtime token route and connection start only from the user clicking Start recording in Live coaching mode. Text to speech is called only after the guardrails pass, or when the user clicks Coach me on this slide. Neither runs on page load, in tests, in builds, or in fixture mode. Fixture mode replays a saved coaching session instead. Every Scribe Realtime token must set `max_session_duration_seconds` from `COACHING_SESSION_CAP_SECONDS`.
- **Silent mode regression:** any Live coaching change must leave the Silent flow untouched. Check it before finishing.

## Backend API routes

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/transcribe` | Receive presentation audio, return transcript |
| POST | `/api/agent/session` | Return agent connection details with persona prompt and context applied |
| POST | `/api/evaluate` | Return the structured feedback report |
| GET | `/api/health` | Health check |

Routes may change if an SDK requires it, but the functional requirements must still hold.

## Code conventions

- TypeScript with strict mode where practical. Avoid `any`.
- Keep files small and components focused. No premature abstractions.
- Handle every failure listed in PRD Section 9 with a clear, human-readable message. Never fail silently.
- Validate input on backend routes (file type and size, required fields). Return consistent JSON error shapes.
- Use environment variables for all configuration. Never hardcode keys, agent IDs, or URLs.
- Keep UI styling simple. Clear interaction states matter (recording, AI speaking, listening, processing, error). Do not spend time on decorative animation.
- Keep the README quick start, docs/DEVELOPMENT.md and `.env.example` current when you add or change configuration.

## Vercel demo deployment

A Vercel deployment is approved **for a demo only** (PRD v2.1). Everything else in this file still applies.

- The plan, the limits that were checked, the local-development dependencies and the open decisions are in docs/VERCEL_DEPLOYMENT.md. Read it first.
- Do not run `vercel` or deploy, and do not push a branch for the purpose of deploying, unless the user asks.
- Do not call ElevenLabs or Gemini while preparing or testing a deployment, except a test the user approves. The 4.5 MB request limit test must use a dummy file that Vercel rejects before the function runs, or run with the keys unset.
- Secrets live only in the Vercel dashboard environment variables (use the Secret type) and in `/backend/.env` locally. Never commit `.env*`, the `.vercel/` folder or files made by `vercel env pull`. Never give a secret a `VITE_` prefix.
- The privacy rule stands: audio, transcripts and PDFs stay in memory. Storing audio in any service (for example Vercel Blob) needs the user's approval.
- The credits rule stands, and a public URL makes it more important. No credit-spending route may be reachable by strangers. Approved for the Vercel demo only: the shared access code on every credit-spending or configuration route, the lower recorder bitrate (with the 20-minute cap kept if the measured size fits), and hiding the lab pages in the deployed build. The WAF rate-limit rule is documented only. Local development must behave as before: with no `DEMO_ACCESS_CODE` set, nothing asks for a code. Fixture-mode requests that spend no credits never need the code.
- The Silent and Live coaching behaviour, End Presentation and the 20-minute cap rules do not change for a deployment unless the user approves a specific change.
## Environment and secrets

- `/backend/.env` is never committed. `.env` must be in `.gitignore`.
- Keep `.env.example` with empty placeholders:

```
PORT=5000
ELEVENLABS_API_KEY=
ELEVENLABS_AGENT_ID=
GEMINI_API_KEY=
GEMINI_MODEL=      # optional, default gemini-3.8-flash
```

## How to work

1. Read the relevant PRD section and the current milestone before starting.
2. Make small, incremental changes. Build and test each feature before moving on.
3. Verify external API behaviour against official documentation before writing the integration. Record what you verified in the matching file under docs/ (decisions in docs/DECISIONS.md).
4. Before finishing a task, check that it meets the PRD's requirements for that feature, that the build passes, and that no secret is exposed.
5. In your summary, state what changed, what you tested, and anything you could not verify. Be explicit about limitations.

## Definition of done (summary)

A change is done when it matches the PRD, builds without errors, handles its documented failure cases, exposes no secrets, and adds no out-of-scope features. The full project definition of done is in PRD Section 12.
