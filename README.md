# StageReady

StageReady is a voice-first AI presentation simulator. You upload your slides as a PDF, pick an audience persona (Professor, Investor, Beginner or Interviewer), and present. An AI audience member then asks you questions out loud, grounded in your slides and what you actually said, and you get a structured feedback report. It is a two-person hackathon MVP that runs locally, and a Vercel demo deployment is prepared but not made.

**Upload a PDF deck → pick an audience → present → answer a spoken Q&A → read the report.**

## Screenshots

<!-- docs/screenshots/Home_Page.png currently shows the FINISHED Q&A view, not the home page. Replace the file with a screenshot of the home page (or keep it and leave the caption as is). -->
![The finished Q&A screen: the Professor audience, 39 turns, the transcript and a Generate report button](docs/screenshots/Home_Page.png)
*The finished Q&A: duration, turn count, the transcript and **Generate report**.*

![The Setup page: slide preview, background note, audience persona cards and the Silent or Live coaching choice](docs/screenshots/Setup_Page.png)
*Setup: your slides, a short note about you, the audience persona and the mode.*

![The Stage page in Silent mode: transcript ready, with word count, duration and pace](docs/screenshots/Stage_Page.png)
*Stage (Silent mode, fixture data): the transcript, word count and pace after End Presentation.*

![The Q&A page with the Professor listening, and the live conversation below](docs/screenshots/QnA_Page.png)
*Q&A (fixture mode): the AI audience, whose turn it is, and the conversation so far.*

<!-- REPORT SCREENSHOT PLACEHOLDER. Add the file docs/screenshots/Report_Page.png when report generation works again, then replace this whole comment with:
![The Report page: overall score, category scores with evidence, strengths and recommendations](docs/screenshots/Report_Page.png)
*Report: ...one-line caption...*
-->

## Two modes

**Silent (default).** The AI audience says nothing while you present. You press Start recording, talk, and press **End Presentation**. The recording is transcribed after you end it (ElevenLabs Scribe), and the spoken Q&A and the report follow. Nothing ends the presentation except that click (a 20-minute safety cap aside).

**Live coaching.** You present by moving through your own slides in the browser. Your voice is transcribed live (Scribe Realtime), the app measures your pace, and after a slide Gemini decides whether anything is worth saying about pace, unexplained jargon or an unclear explanation. If so, the coach speaks two or three short sentences (ElevenLabs text to speech). Guardrails keep it quiet: at least 20 words and 5 seconds on a slide, a 30 second cooldown, no repeat for a covered slide, never mid-sentence, never on a timer. It never comments on tone, confidence or body language and never judges facts. Choose "Only when a problem is detected" (default) or "Every slide", or press **Coach me on this slide**. Coaching is capped at 10 minutes per session and is one-way. The Q&A and report then work as in Silent mode.

## What's new compared with the original hackathon version

The original version (the `main` branch, Milestones 1 to 7) was Setup, a Silent presentation, a voice Q&A and a report, in a plain UI. This branch adds:

- **Live coaching mode** as described above, with a slide viewer, a guardrail module, Scribe Realtime and text-to-speech wiring, and a fixture simulation that needs no keys.
- **A redesigned UI** (a hand-made rehearsal notebook look):
  - Warm paper pages with a faint grain, wobbly hand-drawn cards, Patrick Hand headings, Inter body text and JetBrains Mono timers, and soft clay buttons that squash when pressed. Motion is switched off for people who prefer reduced motion.
  - A **home page** with a PDF drop zone, a tap-through preview of the four audiences and a **Try with Sample Deck** button.
  - A **sticky top bar** with the steps Home → Setup → Stage → Q&A → Report (clickable once unlocked), a sound toggle and a "Fixture mode" badge when fixture mode is on.
  - **Setup** in two columns: a first-page preview of your PDF and a ruled-note box on the left, persona and mode cards on the right.
  - **Stage** as a wide slide area plus a side column with the timer, microphone status and, in Live coaching, **Coach's margin notes**: the coach's comments as sticky notes. Silent mode has no slide viewer.
  - **Q&A** with an audience card that shows the persona, a voice state (AI Speaking, Listening or Thinking), a waveform and a collapsible transcript.
  - **Report** as a scorecard with hand-circled scores, sticky-note question reviews and collapsible timing details.
  - A **Dev / Lab drawer** (bottom right) that holds the Fixture mode switch, the backend status check and, in development builds only, the links to the two lab pages.
  - Small synthesized **sound effects** (no audio files) with a mute toggle. They stay silent while the microphone is open.
- **Navigation:** every screen has a URL hash (`#/`, `#/setup`, `#/stage`, `#/qa`, `#/report`), so the browser Back and Forward buttons work. Your slides, notes, transcripts and report are kept when you go back and forth, Back buttons sit on each screen, and leaving a live recording or voice session asks first.
- **Report reliability:** the report call has one total time budget (270 s), one retry after a time-out, and Details with sizes and timings (never content). `GEMINI_THINKING_LEVEL` and `npm run gemini-check` help find slow calls.
- **Vercel demo preparation (not deployed):** a shared demo access code, recordings at 24 kbps so they fit Vercel's 4.5 MB request limit, hidden lab pages, and config files for two Vercel projects.

## Quick start

Requirements: Node 22.13 or newer (tested on Node 24; 22.18 or newer to run the frontend unit tests) and desktop Chrome. Real mode also needs an ElevenLabs account with a Conversational AI agent, and a Gemini API key.

```
cd backend
copy .env.example .env      # macOS or Linux: cp .env.example .env
npm install
npm run dev                 # http://localhost:5000

cd frontend                 # in a second terminal
npm install
npm run dev                 # http://localhost:5173, proxies /api to the backend
```

`backend/.env` is git-ignored. Fill in four variables: `PORT` (default 5000), `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID` and `GEMINI_API_KEY`. Optional: `GEMINI_MODEL`, `GEMINI_THINKING_LEVEL`, `ELEVENLABS_COACH_VOICE_ID` (needed for the coach's voice) and `DEMO_ACCESS_CODE` (Vercel demo only). The one-time ElevenLabs agent setup and all commands are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

**Try it without keys or credits:** open the **Dev / Lab** drawer at the bottom right and tick **Fixture mode**. The whole flow then replays the synthetic data in `/fixtures` (no microphone, no ElevenLabs, no Gemini), and every result is labelled synthetic.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS, PDF.js (in the browser), the browser MediaRecorder API |
| Backend | Node.js, Express (TypeScript). It holds all secrets and keeps no data. |
| Speech to text | ElevenLabs Scribe (after the talk) and Scribe Realtime (Live coaching) |
| Voice Q&A | ElevenLabs Conversational Agents, through `@elevenlabs/react` |
| Coach voice | ElevenLabs text to speech (Live coaching) |
| Report and coach comments | Google Gemini, with structured output validated on the backend |
| State | React state in the browser. No database, no accounts, nothing stored. |

## Project status

**Checked:** the backend and frontend type-check, lint (one old warning) and build, and the unit tests pass (last run: 119 backend, 138 frontend). The built app was driven by a script with a fake microphone and no real services: both modes run end to end in fixture mode, the access code dialog and the recording size checks work, and the lab pages are hidden. The first screenshot above (the finished Q&A) shows a transcript whose source is ElevenLabs conversation history, so a real voice Q&A has been run; it is not part of the automated checks.

**Not verified yet:**
- **A real Gemini report has never generated.** The call timed out twice at 120 s. A diagnostic, `npm run gemini-check`, was added to find the cause; its results are not in yet.
- **Live coaching with real services** (the live transcript, coach comments from Gemini and spoken audio) has not been tested end to end against real Gemini and real text to speech.
- **The Vercel deployment has not been made.** Only the preparation and the deploy guide exist.
- Scribe accuracy at the reduced 24 kbps recording bitrate.

The full lists, with the reasons, are in the detailed docs below.

## Repository layout and checks

```
frontend/    React + Vite app (the whole UI)
backend/     Express API. It holds every secret and stores nothing.
fixtures/    Synthetic test data replayed in fixture mode
docs/        Detailed docs and docs/screenshots/
```

In each of `backend/` and `frontend/`: `npm run typecheck` (backend) or `npx tsc -b` (frontend), `npm run lint` (frontend), `npm test` and `npm run build`. The backend also has `npm run gemini-check`, a diagnostic that **you** run (it makes live Gemini calls with dummy data); see [docs/REPORT.md](docs/REPORT.md).
## Documentation

| Document | What is in it |
|---|---|
| [StageReady_PRD.md](StageReady_PRD.md) | The product requirements (source of truth) |
| [AGENTS.md](AGENTS.md) | Rules for coding agents working in this repository |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Commands, environment, fixture mode, ElevenLabs agent setup, running the Q&A, demo runbook |
| [docs/REPORT.md](docs/REPORT.md) | The report schema and Gemini call, time budget, diagnostics, `GEMINI_THINKING_LEVEL`, `npm run gemini-check` |
| [docs/LIVE_COACHING_DESIGN.md](docs/LIVE_COACHING_DESIGN.md) | Live coaching research, design, build steps and the hook interface |
| [docs/DECISIONS.md](docs/DECISIONS.md) | The decisions log, open questions and the old status header |
| [docs/ERROR_HANDLING.md](docs/ERROR_HANDLING.md) | PRD Section 9 cases and the persona prompt check |
| [docs/MILESTONE_2_FINDINGS.md](docs/MILESTONE_2_FINDINGS.md) | What the voice feasibility work verified, and what it did not |
| [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md) | The Vercel audit, limits, access code, recording sizes and the click-by-click deploy guide |
| [fixtures/README.md](fixtures/README.md) | The synthetic test data used by fixture mode |

Screenshots are in `docs/screenshots/`.
