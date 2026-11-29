# AGENTS.md — StageReady

Instructions for coding agents (Codex and similar) working in this repository.

## Source of truth

- `StageReady_PRD.md` is the product source of truth. Read it before implementing any feature.
- If this file and the PRD conflict, the PRD wins. Tell the user about the conflict.
- Follow the milestone order in PRD Section 11. Milestone 2 (voice feasibility) was closed as partially verified by the product owner; its findings are in the README. Later milestones proceed in order.

## What this project is

StageReady is a voice-first AI presentation simulator. A user uploads a PDF deck, picks an audience persona, records their presentation, then faces a spoken Q&A with an AI audience member and receives a structured feedback report.

This is a two-person hackathon MVP for a local demo. Simple and working beats clever and complete.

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
| Evaluation | Google Gemini API |
| State | Frontend React state. No database. The backend stays stateless. |

## Repository layout

Keep this layout unless the user approves a change.

```
/frontend        React + Vite app
/backend         Express API, holds all secrets
/fixtures        Synthetic test data replayed in fixture mode
/StageReady_PRD.md
/AGENTS.md
/README.md       Setup, findings from Milestone 2, decisions log
```

## Commands

```
# Backend (from /backend)
npm install
npm run dev        # Express server, PORT from .env (default 5000)
npm run typecheck
npm run build

# Frontend (from /frontend)
npm install
npm run dev        # Vite dev server
npm run lint
npm run build      # Must pass before a milestone is considered done
```

Run the type-check, lint and build for any project you changed before finishing a task.

## Non-negotiable rules

1. Do not invent product features or expand scope. Anything in PRD Section 10 (Out of Scope) is forbidden unless the user explicitly approves it.
2. Do not add authentication, user profiles, a database, persistent history, or deployment infrastructure.
3. The Q&A must be voice. Do not substitute a text chat for the spoken interaction.
4. The AI must stay silent during the presentation. No interruptions, no live coaching.
5. A presentation ends only when the user clicks **End Presentation**. Never end it automatically on silence. The 20-minute recording cap in FR-04 is a safety limit only.
6. Never expose secret API keys in frontend code, the browser bundle, logs, or error messages.
7. Do not invent SDK methods, provider endpoints, or API parameters. If you are not sure something exists, check the official documentation. If you cannot verify it, say so and do not guess.
8. Do not silently change architectural decisions. If the PRD's approach does not work, explain why and propose the smallest alternative. Wait for approval for anything major.
9. If a requirement is ambiguous, ask before making a major decision. For minor details, pick the simplest option and note it in the README decisions log.

## Architecture rules

- **Secrets live only in `/backend/.env`.** The frontend gets agent connection credentials from `POST /api/agent/session`, never raw keys.
- **Personas:** the four personas (Professor, Investor, Beginner, Interviewer) are defined in PRD FR-03. Use one ElevenLabs agent with a per-session system prompt override, built by the backend. Do not send a first-message override: it is plan-gated and rejected on the ElevenLabs Free plan. If the system prompt override turns out not to be supported, use four agents with four IDs and record the change in the README, `.env.example`, and PRD.
- **The agent speaks first** with a fixed, generic greeting configured as the first message in the ElevenLabs dashboard. The system prompt override tells the agent to ask its first question, grounded in the presentation, after the user replies to the greeting.
- **Microphone handoff:** before the Q&A session starts, stop the MediaRecorder and call `track.stop()` on every track. Two microphone consumers in one tab cause silent failures.
- **Data flow:** PDF text is extracted in the browser. Audio goes to `/api/transcribe`, then to Scribe. The frontend starts the agent session through `/api/agent/session`. The Q&A transcript is collected through a documented SDK or API mechanism. Everything goes to `/api/evaluate` for Gemini.
- **Q&A transcript:** verify how the ElevenLabs SDK exposes it, or use the documented conversation-history API or webhook. Do not assume an undocumented method exists. Use the SDK `onMessage` callback for live display, and the conversation history API (polled until `status` is `done`) as the transcript sent to Gemini.
- **Delivery tags:** always strip bracketed delivery tags such as `[thoughtful]` or `[curious]` from agent text before it is displayed or evaluated.
- **Fixtures first:** build and test with fixtures (saved transcripts) by default. The synthetic fixtures live in `/fixtures`, and fixture mode replays them instead of calling ElevenLabs (see the README).
- **Credits:** any call to ElevenLabs that consumes credits (transcription, agent sessions) must sit behind an explicit flag or button and must never run automatically, for example on page load, in a test, or in a build step.
- **Evaluation:** use Gemini structured output with a response schema. Validate the result on the backend and retry once if malformed. Never show fabricated results when validation fails. Show an error.
- **Delivery metrics:** only report what can be computed reliably, such as words per minute from word count and recorded duration. If there is no reliable data, return Delivery as "not assessed". Never comment on tone, confidence, or body language.
- **Privacy:** do not write audio, transcripts, or PDFs to disk or logs. Keep them in memory only.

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
- Keep the README and `.env.example` current when you add or change configuration.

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
3. Verify external API behaviour against official documentation before writing the integration. Record what you verified in the README.
4. Before finishing a task, check that it meets the PRD's requirements for that feature, that the build passes, and that no secret is exposed.
5. In your summary, state what changed, what you tested, and anything you could not verify. Be explicit about limitations.

## Definition of done (summary)

A change is done when it matches the PRD, builds without errors, handles its documented failure cases, exposes no secrets, and adds no out-of-scope features. The full project definition of done is in PRD Section 12.
