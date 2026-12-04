# StageReady — Product Requirements Document (PRD)

**Version:** 2.2  
**Status:** v1 flow ready for implementation. Milestone 2 closed as partially verified (see README). Live coaching mode (FR-09 to FR-13) is approved in scope. Milestone 8 research is done and Design B is approved (Scribe Realtime, Gemini, text to speech). Milestone 9 builds it in steps. A Vercel deployment for a demo is approved (v2.1) with a shared demo access code, a lower recorder bitrate and hidden lab pages, for the demo only; the plan and deploy guide are in the README and nothing is deployed yet  
**Product type:** Voice-first AI presentation simulator  
**Target:** Hackathon MVP  
**Primary platform:** Web application (local demo; a Vercel demo deployment is approved in v2.1)

---

## 1. Product Overview

### 1.1 What is StageReady?

StageReady is an AI-powered presentation simulator that allows users to practise presenting in front of a simulated audience.

Users upload their presentation slides as a PDF, provide a short description of their background and presentation, and select an audience persona.

The user then delivers their presentation verbally. Once finished, an AI audience member asks relevant questions through voice interaction, listens to the user's answers, and asks follow-up questions.

Finally, the application generates a feedback report evaluating the user's presentation and their responses.

**Modes (v2.0).** The user chooses one of two presentation modes on the Setup page:
- **Silent** (default): the behaviour described above. The AI stays silent while the user presents.
- **Live coaching**: the user presents while stepping through their own slides, and the AI audience member gives short spoken coaching feedback after slides, under strict guardrails (FR-09 to FR-13). The Q&A and report still follow.

Everything in this PRD that does not mention Live coaching describes Silent mode and is unchanged.

### 1.2 Core idea

StageReady should feel like practising in front of a real audience rather than interacting with a conventional chatbot.

**The primary differentiator is voice-based audience simulation, contextual questioning, and presentation evaluation.**

### 1.3 Problem being solved

People often practise presentations alone and lack:
- An audience that asks relevant questions.
- Opportunities to practise answering unexpected questions.
- Feedback on their explanations and communication.
- An objective assessment of how well they communicate their ideas.

StageReady aims to simulate this experience.

---

## 2. Target Users

- Students preparing for college presentations, project demonstrations, and vivas.
- Professionals preparing for meetings and presentations.
- Startup founders practising investor pitches.
- Individuals preparing for interviews or technical explanations.

---

## 3. Core User Journey

1. User opens StageReady.
2. User uploads a PDF presentation.
3. User enters a short background and presentation description.
4. User selects an audience persona.
5. User starts the presentation.
6. The application records the user's speech while the AI remains silent.
7. User explicitly clicks **End Presentation**.
8. The application processes the presentation audio and obtains its transcript.
9. The ElevenLabs conversational agent begins a voice-based Q&A session using the presentation context.
10. User answers questions verbally.
11. The AI asks relevant follow-up questions.
12. User ends the Q&A session.
13. Gemini generates the final evaluation report.
14. User views the report.

**Live coaching variant (v2.0).** Steps 1 to 3 are the same. Then:
- In step 4 the user also selects the mode (Silent or Live coaching).
- In step 5 the Presentation page shows the user's slides with Previous and Next controls.
- In step 6 the user presents by moving through the slides. After some slide changes, or when the user clicks **Coach me on this slide**, the AI audience member speaks short coaching feedback about the slide just finished.
- Steps 7 to 14 are unchanged. The coaching exchange is added to the data sent for the report.

---

## 4. Functional Requirements

### FR-01: PDF Upload

**Description:** Users must be able to upload their presentation in PDF format.

Requirements:
- Accept `.pdf` files only.
- Display the selected filename.
- Provide an option to remove or replace the uploaded file.
- Extract selectable text from the PDF using PDF.js.
- Preserve slide/page boundaries when possible.
- Make extracted slide content available to the AI.
- Reject empty or unreadable PDFs with a useful error message.

V1 limitations:
- No `.pptx` upload.
- No OCR.
- No advanced image or diagram understanding.
- Image-only PDFs may be rejected with a clear explanation.

**Acceptance criteria:**
- A valid text-based PDF can be uploaded.
- Text is extracted successfully.
- The application handles invalid PDFs without crashing.

### FR-02: Background Description

**Description:** Users provide context about themselves and their presentation.

A text area should appear below the PDF upload section.

Suggested placeholder:

"Tell us a little about yourself, your familiarity with this topic, and what this presentation is about. For example, whether you're a student presenting a college project or a founder pitching an idea."

Requirements:
- Optional or strongly encouraged, but not mandatory.
- Multiline input.
- Include the description in the AI's context.
- Do not require users to create an account or profile.

### FR-03: Audience Selection

Users must select one of four audience personas.

**Professor**
- Focus on technical correctness and conceptual understanding.
- Ask about methodology, reasoning, implementation, and limitations.
- Challenge unclear or unsupported claims.

**Investor**
- Focus on value proposition, market opportunity, feasibility, business model, and scalability.
- Ask about risks, costs, competition, and potential returns.

**Beginner**
- Focus on whether explanations are understandable.
- Ask about unfamiliar terminology and basic concepts.
- Identify areas where the presenter assumes too much prior knowledge.

**Interviewer**
- Focus on the presenter's understanding and ability to explain decisions.
- Ask about technical choices, problem-solving, trade-offs, and practical applications.

Requirements:
- Exactly four personas in V1.
- Only one persona can be selected per session.
- Each persona must have distinct behaviour and question-generation instructions.
- Questions should have reasonable default difficulty.
- No difficulty settings in V1.

### FR-04: Presentation Recording

**Description:** Users verbally deliver their presentation while the application captures their audio.

Requirements:
- Request microphone permission.
- Record audio using browser-supported recording capabilities.
- Display a clear recording state.
- Provide a visible recording timer.
- Provide an explicit **End Presentation** button.
- Preserve the captured audio until processing is complete.

Important behaviour:
- In Silent mode the AI must not interrupt the user during the presentation. In Live coaching mode the AI speaks only as defined in FR-11.
- Silence must not automatically end the presentation, in either mode.
- The presentation ends only when the user explicitly clicks the button, in either mode.
- Handle microphone permission denial and recording failures gracefully.

Additional requirements:
- The V1 target browser is desktop Chrome. Other browsers are not required to work.
- Record the elapsed duration, so it can be used for the pace calculation in FR-07.
- Apply a maximum recording duration of 20 minutes as a safety cap only. Show a warning shortly before it is reached. The cap exists to protect against runaway recordings and does not replace the explicit **End Presentation** action.
- Before the Q&A session starts, fully stop the MediaRecorder and release every track of the recording stream (`track.stop()`), so the ElevenLabs SDK can open the microphone without conflict.

### FR-05: Presentation Transcription

**Description:** Convert the recorded presentation into text.

Recommended approach:
- Capture presentation audio in the browser.
- Send the recording to the backend.
- Use ElevenLabs Speech-to-Text (Scribe) to obtain the transcript.
- Pass the transcript and extracted slide content into the next stage.

Requirements:
- Preserve the transcript for evaluation.
- Handle transcription failures.
- Do not proceed to Q&A with an empty transcript unless an explicit fallback is implemented.
- Do not expose API credentials to the frontend.
- Enforce a maximum upload size on the Express route that comfortably fits the recording cap, and return a clear error if it is exceeded.
- If transcription fails, keep the recording in memory and offer a **Retry** button instead of discarding it.
- Where Scribe provides it, keep word-level data (such as timestamps) for use in FR-07.

This is a critical early integration milestone. Verify supported audio formats, file-size limits, and transcription API behaviour before completing the UI.

### FR-06: Voice-Based Audience Interaction

**Description:** The selected AI audience persona interacts with the user through spoken questions and answers.

Technology:
- ElevenLabs Conversational Agents.
- ElevenLabs React SDK, subject to compatibility verification.

The agent must receive:
- Selected audience persona.
- User's background description.
- Presentation topic and context.
- Extracted PDF slide content.
- Presentation transcript.

Requirements:
- AI must speak its questions aloud.
- User must answer using their microphone.
- AI must listen to the answer and respond verbally.
- AI must be capable of asking relevant follow-up questions.
- AI should not repeat questions unnecessarily.
- Questions must be grounded in the uploaded slides and actual presentation.
- AI should not invent facts about the presentation.
- AI should behave like the selected audience persona.
- Conversation should feel natural rather than like a fixed questionnaire.

**Persona implementation:**
- A single ElevenLabs agent is configured in the ElevenLabs dashboard, with the per-session system prompt override enabled. The first-message override is not used: it is plan-gated and not available on the ElevenLabs Free plan (verified in Milestone 2).
- `/api/agent/session` builds the persona-specific prompt (from the FR-03 persona definitions plus the session context) and applies it to the session as a system prompt override.
- If the system prompt override turns out not to be supported, fall back to four separately configured agents, one per persona, and record the decision in the README.
- The agent speaks first, with a fixed, generic greeting configured as the first message in the dashboard. It cannot mention the persona or the slides. The system prompt override tells the agent to ask its first question, grounded in the presentation, after the user replies to the greeting.
- Bracketed delivery tags in agent text (for example `[thoughtful]`, `[curious]`) must be stripped before the text is displayed or evaluated.
- The recording stream must be fully released before the session starts (see FR-04).

**Question strategy:**
- Aim for approximately 3–5 main questions.
- Allow relevant follow-up questions.
- The agent should conclude naturally when it has sufficiently evaluated the presentation.
- Avoid excessively difficult or unrelated questions.

**Session controls:**
- Provide a visible End Q&A button.
- Provide clear microphone and connection states.
- Handle disconnections and microphone errors.

### FR-07: Feedback Report

**Description:** Generate a structured report after the Q&A session.

Technology: Google Gemini API.

The report must use:
1. Uploaded slide content.
2. Background description.
3. Presentation transcript.
4. Q&A transcript.
5. Selected audience persona.

The report must evaluate:

| Category | Evaluation |
|---|---|
| Content | Accuracy, completeness, relevance, and understanding |
| Clarity | How clearly the presenter explained concepts |
| Audience Readiness | Suitability for the selected audience |
| Delivery | Only metrics that can be computed reliably (see Delivery rules below); otherwise marked as not assessed |
| Q&A Performance | Quality and relevance of answers |
| Improvements | Specific actionable suggestions |

Requirements:
- Include numerical scores out of 10 for every category, except Delivery (see Delivery rules below).
- Include written feedback for every category.
- Highlight strengths.
- Identify weaknesses.
- Provide actionable improvement suggestions.
- Distinguish between presentation performance and Q&A performance.
- Avoid inventing delivery metrics that cannot be reliably measured.

**Delivery rules:**
- Average pace may be computed as transcript word count divided by recorded duration (words per minute) and passed to Gemini as data.
- Pauses and filler words may be reported only if the Scribe output reliably provides them (verify in Milestone 2).
- If no reliable delivery data is available, Delivery is returned as "not assessed" with no score, and the overall score is calculated from the remaining categories. The UI must show this clearly.
- Gemini must not comment on tone, confidence, eye contact, or body language, because only a transcript is available.
- Use evidence from the transcript wherever possible.

The report should be structured data rendered by the frontend, not an unstructured paragraph.

Use Gemini's structured-output mode with a response schema, validate the result on the backend, and retry once if it is malformed before showing an error. The exact schema is defined in Milestone 6.

(v2.2) All Gemini attempts for one report (the first call, the retry for malformed output, the retries when Gemini is busy, and one retry after a time-out) share one total time budget of 270 seconds, so the report always ends inside the 300 seconds a Vercel Hobby function may run. Each attempt gets the lesser of 120 seconds and what is left. When the budget runs out the page shows a clear error and keeps the transcripts. Every success and every error carries counts and timings only (input sizes, model, per-attempt time and outcome, never content) for the Report page's Details.

### FR-08: Report Display

The report page should include:
- Overall score.
- Individual category scores.
- Strengths.
- Areas for improvement.
- Question-and-answer performance.
- Actionable recommendations.

The report should be readable and easy to navigate.

No historical report tracking is required.

---

### Live coaching mode (v2.0)

FR-09 to FR-13 apply only when the user selects Live coaching. Silent mode ignores them.

Numeric values below are starting values. Each must be a named constant in one config file so it can be tuned without code changes elsewhere.

### FR-09: Mode Selection

- The Setup page has a mode selector with two options: **Silent** and **Live coaching**.
- Silent is the default. The selection is held in frontend state only and is not persisted.
- Silent mode must behave exactly as specified in FR-01 to FR-08.
- When Live coaching is selected, show two coaching options:
  - **Every slide**: feedback is allowed after every qualifying slide change.
  - **Only when a problem is detected**: after a slide that passes the FR-12 guardrails, feedback is given only if a trigger in FR-11 fires. Pace is measured by the app. Jargon and unclear explanation are judged by Gemini, so for every slide that passes the guardrails the app asks Gemini (reason `slide_check`), and Gemini answers that there is nothing to say when it finds neither. Nothing is spoken then. This is the default.
- Starting Live coaching requires the same inputs as Silent mode (a valid PDF, persona choice). The PDF must be renderable (see FR-10).

### FR-10: Slide Viewer

- In Live coaching, the Presentation page renders the user's uploaded PDF pages in the browser with PDF.js.
- Provide **Previous** and **Next** controls and a visible "slide N of M" indicator. Keyboard arrow keys may also be supported.
- The user presents by moving through the slides. Slide changes are the unit for coaching feedback.
- The slide viewer must record, for every slide, the time spent on it and the transcript text spoken while it was displayed. This is held in memory only.
- If a page cannot be rendered, show a clear error and offer to continue in Silent mode. Do not fail silently.
- The End Presentation button and recording timer remain visible, as in Silent mode.

### FR-11: Live Coaching Feedback

**Description:** The AI audience member speaks short coaching feedback tied to the slide the user just finished.

**Implementation (v2.0, approved by the product owner): the coach is one-way spoken feedback, not a conversational agent.**
- Speech to text: ElevenLabs Scribe Realtime transcribes the presenter live and gives word timestamps, which assign words to slides.
- Decision and wording: the backend asks Google Gemini (structured output, validated, one retry) whether feedback is due and what to say.
- Voice: ElevenLabs text to speech speaks the feedback text. Text to speech is called only after the guardrails in FR-12 pass.
- No ElevenLabs agent session is opened during the presentation. The Q&A after the presentation (FR-06) remains an ElevenLabs agent session and is unchanged.
- The presenter cannot reply to the coach in v2.0. The feedback is one-way.
- Why not an agent session (found in the Milestone 8 research, see the README):
  1. Silence cannot be guaranteed. An agent answers each detected end of a user turn, and the `skip_turn` tool is chosen by the agent's language model, so it is not a guarantee. The PRD requires the AI to speak only on the triggers below.
  2. Trigger messages count as user speech. The only documented way to make an agent take a turn is `sendUserMessage`, which the docs describe as a user message. It would appear as presenter speech in the transcript and history.
  3. Billing is by connection time. An agent session is billed from connect to disconnect for the whole presentation, and a presenter who talks continuously gets no silence discount. The Free plan has 15 agent minutes a month.
- Silence is guaranteed by construction: nothing is spoken unless the app calls the text-to-speech route.
- Configuration: `ELEVENLABS_COACH_VOICE_ID` in `backend/.env`, ideally the same voice as the Q&A agent.

What counts as a trigger (the only reasons feedback is given in "Only when a problem is detected" option):
- **Pace too fast** or **too slow**, computed by the app as words per minute (words spoken on the slide divided by time on the slide). Starting thresholds: above 170 WPM is too fast, below 110 WPM is too slow.
- **Too much jargon**: unexplained technical terms that the selected persona would not know. Judged by the model from the slide text and the spoken transcript for that slide.
- **Unclear explanation**: the spoken explanation of the slide is vague, circular, or does not connect to the slide content. Judged by the model.
- (v2.2) The model-judged triggers are checked on every eligible slide, not only when pace is off. A slide with a pace problem is sent with the pace reason (`pace_fast`, `pace_slow`). Any other eligible slide is sent as `slide_check`. The model is told to speak only for jargon or an unclear explanation, and to give no praise or filler. In "Every slide" the same slide is sent as `slide_complete`, where a brief positive or neutral remark is allowed. Each eligible slide therefore costs one Gemini call (plus the existing retry for malformed output), and text to speech is called only when Gemini returns a comment.

When feedback is given:
- Only after a slide change (the user moves away from a slide), or when the user clicks **Coach me on this slide** (see below).
- Never while the user is mid-sentence. If speech is still in progress at the slide change, wait until the user pauses. The user counts as mid-sentence while the live transcript changed within the last `COACHING_SPEECH_PAUSE_MS` (starting value 1500 ms).
- In "Every slide" option, feedback is allowed after each qualifying slide, including when no trigger fired (in that case it may be brief positive or neutral feedback).

Content rules:
- Spoken, short: at most two or three sentences. Starting cap: about 15 seconds of speech, set as `FEEDBACK_MAX_WORDS = 35` words.
- Names the slide it refers to (for example "On that last slide...").
- Based only on the transcript, the slide text, and computed pace. It must not comment on nervousness, emotion, tone, confidence, eye contact, or body language, because only a transcript is available.
- It must not judge factual correctness in this version.
- It must not invent facts about the presentation.
- Bracketed delivery tags such as `[thoughtful]` are stripped from the feedback text before it is displayed, spoken or stored, as in FR-06.
- The persona (FR-03) shapes the style of the feedback.

**Coach me on this slide button:**
- Visible in Live coaching on the Presentation page.
- Requests feedback for the slide currently displayed, using what the user has said on it so far.
- Bypasses the minimum-dwell and cooldown guardrails, because the user asked. It does not bypass the minimum-words guardrail: if the user has said too little, show a short message instead ("Say a bit more on this slide first") and do not call the AI.
- After on-demand feedback, that slide counts as covered (see FR-12).

### FR-12: Coaching Guardrails

All guardrails apply to automatic feedback. They exist to prevent the AI from nagging.

| Guardrail | Rule | Starting value |
|---|---|---|
| Minimum words | Feedback only if the user spoke at least this many words on the slide | `MIN_WORDS_PER_SLIDE = 20` |
| Minimum dwell | Ignore slides the user left within this time (fast flicking) | `MIN_SLIDE_DWELL_SECONDS = 5` |
| Cooldown | Minimum time between the end of one feedback turn and the start of the next | `COACHING_COOLDOWN_SECONDS = 30` |
| No repeats | A slide that already received feedback does not receive automatic feedback again when the user returns to it | n/a |

Additional rules:
- Slides skipped by the user, or left under the dwell or word thresholds, produce no feedback and are not treated as an error.
- If a slide change happens while a feedback turn is in progress or in cooldown, that slide's feedback is dropped, not queued. A queue would produce feedback about slides the user has already left.
- (v2.2) A `slide_check` that Gemini answers with nothing to say gave the presenter no feedback, so it does not start the cooldown. The slide still counts as covered and is not asked about again automatically. A check that fails (the request errors) ends the turn and starts the cooldown, as before.
- A control to switch coaching off mid-presentation is not part of v2.0.
- The word count and WPM come from the Scribe Realtime transcript and its word timestamps. Words committed while the coach's audio is playing are discarded, so the coach's voice is never counted as the presenter. If the live transcript is unavailable, the WPM trigger is disabled and not guessed.
- A session time cap limits live coaching: `COACHING_SESSION_CAP_SECONDS = 600`, enforced by ElevenLabs through the Scribe Realtime token. When it is reached only coaching ends. The recording and the presentation continue until the user clicks End Presentation.

### FR-13: Coaching Capture and Report

- Each coaching turn is stored in frontend state with: slide number, trigger reason (or "on demand" or "every slide"), the spoken text of the feedback, the user's per-slide word count and WPM, and the time it occurred.
- The coaching log, with the per-slide transcript text and timings, is sent to `/api/evaluate` together with the existing inputs.
- The report may use the coaching log as additional evidence, for example whether the user addressed earlier feedback on later slides. It must still follow the FR-07 rules (no claims about tone, confidence, or body language).
- The report schema gains an optional "Live coaching" section, present only for Live coaching sessions. Its exact fields are set in Milestone 9.
- After the presentation ends, the existing flow continues unchanged: transcription (if not already complete), Q&A voice session, and report.
- The coaching exchange must be kept in memory only. No audio, transcripts, or PDFs are written to disk or logs.

**Acceptance criteria (FR-09 to FR-13):**
- Silent mode, started from the default selection, behaves identically to v1.2.
- In Live coaching, the user can step through their slides and the AI never speaks during a slide in which the user has spoken fewer than `MIN_WORDS_PER_SLIDE` words, unless asked via the button (which still enforces the word minimum).
- Flicking through slides quickly produces no feedback.
- Returning to a covered slide produces no second automatic feedback.
- Two feedback turns are never closer together than the cooldown, except on-demand ones.
- The presentation ends only when the user clicks End Presentation.
- The final report receives the coaching log.

---

## 5. Technical Architecture

### 5.1 Proposed Stack

| Layer | Technology |
|---|---|
| Frontend | React + Vite |
| Language | TypeScript preferred |
| Styling | Tailwind CSS |
| PDF extraction | PDF.js |
| Audio capture | Browser MediaRecorder API |
| Backend | Node.js + Express |
| Voice transcription | ElevenLabs Scribe |
| Voice conversation | ElevenLabs Conversational Agents |
| Agent frontend integration | ElevenLabs React SDK |
| Evaluation | Google Gemini API |
| Storage | Temporary in-memory/session state |

### 5.2 Architecture Overview

**Frontend responsibilities**
- PDF upload.
- Background description input.
- Audience selection.
- PDF text extraction.
- Microphone permission and audio recording.
- Presentation and Q&A controls.
- Voice agent interface.
- Feedback report rendering.

**Backend responsibilities**
- Secure API credential management.
- Receive presentation audio.
- Communicate with ElevenLabs transcription services.
- Generate secure agent connection credentials.
- Build the persona-specific prompt and pass it, with the session context, to the agent as a per-session override.
- Obtain or receive the Q&A transcript.
- Call Gemini to generate the final report.
- Validate API responses and handle errors.

**AI responsibilities**

ElevenLabs:
- Speech transcription.
- Conversational voice interaction.
- Spoken questions and responses.

Gemini:
- Structured presentation evaluation.
- Q&A evaluation.
- Score generation.
- Improvement recommendations.

### 5.3 Data Flow

1. PDF text is extracted on the frontend.
2. User background and audience selection are collected.
3. Browser records presentation audio.
4. Audio is sent to the Express backend.
5. Backend sends audio to ElevenLabs Scribe.
6. Backend receives the presentation transcript.
7. Backend prepares the session context.
8. Frontend establishes the ElevenLabs conversational session.
9. Agent conducts the Q&A.
10. Q&A transcript is collected through the supported SDK/API mechanism. Use the SDK `onMessage` callback for live display only. Use the conversation history API (`GET /v1/convai/conversations/{conversation_id}`, polled until `status` is `done`) as the transcript sent to Gemini. Milestone 2 showed the history transcript is more accurate: it marks interrupted lines and includes the user's last turn, while the SDK transcript can duplicate or omit lines.
11. Frontend sends the required evaluation data to the backend.
12. Backend calls Gemini.
13. Structured evaluation is returned to the frontend.

**Important technical requirement:** Verify how the chosen ElevenLabs SDK exposes conversation transcripts and how post-call transcripts can be retrieved. If necessary, use the supported conversation history API or webhook. Do not assume an undocumented method exists.

**Demo requirement:** A live demo needs an ElevenLabs plan with enough Conversational AI call minutes and transcription credits for the demo and rehearsals. The Free plan credits ran out during Milestone 2. A pre-recorded fallback demo of the full flow is required in case the live services are unavailable.

---

## 6. API Keys and Environment Variables

Create a `.env` file in the backend directory.

```env
PORT=5000

ELEVENLABS_API_KEY=
ELEVENLABS_AGENT_ID=

GEMINI_API_KEY=
```

Live coaching (v2.0) adds one optional variable: `ELEVENLABS_COACH_VOICE_ID`, the voice used for spoken coaching feedback.

(v2.2) `GEMINI_THINKING_LEVEL` is optional (`low`, `medium` or `high`). It sets how long Gemini thinks for the report and the coach comments. Unset keeps the model's default. A value that is not one of the three is ignored with a warning.

### Required credentials

**ElevenLabs**
- API key: used for Scribe, agent connection credentials, and supported conversation APIs.
- Agent ID: identifies the configured conversational agent. One agent serves all personas through a per-session system prompt override (Milestone 2 showed it is accepted). If that override stops being supported, replace it with four IDs (`ELEVENLABS_AGENT_ID_PROFESSOR`, `ELEVENLABS_AGENT_ID_INVESTOR`, `ELEVENLABS_AGENT_ID_BEGINNER`, `ELEVENLABS_AGENT_ID_INTERVIEWER`) and update `.env.example`.

**Google Gemini**
- API key: used to generate the final evaluation report.

No database credentials are needed for V1.

### Security requirements

- Never expose secret API keys in frontend code.
- Never commit `.env` files.
- For the approved Vercel demo, set API keys only as environment variables in the Vercel dashboard (Secret type). Never commit the `.vercel` folder or files made by `vercel env pull`, and never give a key a `VITE_` prefix.
- Provide a `.env.example` containing empty placeholders.
- Add `.env` to `.gitignore`.
- Use backend routes for secret-dependent operations.
- Presentation audio, transcripts, and slide text are sent to ElevenLabs and Google for processing. The backend must not write audio, transcripts, or PDFs to disk or logs.

---

## 7. Suggested API Routes

The following are proposed internal Express routes, not external provider endpoints.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/transcribe` | Receive and transcribe presentation audio |
| POST | `/api/agent/session` | Generate secure agent connection details and apply the persona prompt and session context as overrides |
| POST | `/api/evaluate` | Generate final evaluation report |
| GET | `/api/health` | Check backend availability |
| POST | `/api/coach/scribe-token` | (Live coaching, proposed) Create a single-use Scribe Realtime token with a session cap |
| POST | `/api/coach/feedback` | (Live coaching, proposed) Ask Gemini whether feedback is due for the finished slide, and what to say |
| POST | `/api/coach/speak` | (Live coaching, proposed) Convert the feedback text to speech with ElevenLabs text to speech |

The implementation may adjust these routes if the SDK requires a different flow, but changes must preserve the functional requirements.

---

## 8. UI Requirements

### Page 1: Setup

Contains:
- StageReady branding.
- PDF upload area.
- Background description text area.
- Four audience persona cards.
- (v2.0) Mode selector: Silent (default) or Live coaching, with the coaching option (Every slide, or Only when a problem is detected) shown when Live coaching is selected.
- Start Presentation button.

### Page 2: Presentation

Contains:
- Selected presentation title.
- Recording indicator.
- Recording timer.
- End Presentation button.
- Clear microphone status.

Silent mode: no AI speech or interruptions during this phase.

Live coaching mode (v2.0) also contains:
- The current slide, rendered from the user's PDF.
- Previous and Next controls and a "slide N of M" indicator.
- A **Coach me on this slide** button.
- A clear AI state (silent, speaking feedback, cooldown) and a short text display of the latest feedback.

### Page 3: Audience Interaction

Contains:
- Selected persona indicator.
- Voice conversation interface.
- AI speaking/listening states.
- Microphone status.
- End Q&A button.

The interface should make it obvious when the AI is speaking and when the user should respond.

### Page 4: Evaluation

Contains:
- Overall score.
- Individual evaluation categories.
- Strengths and weaknesses.
- Improvement recommendations.
- Q&A feedback.

### Design direction

Use a clean, modern, presentation-oriented interface.

Priorities:
1. Clear interaction states.
2. Readable typography.
3. Simple navigation.
4. Minimal visual clutter.
5. Reliable functionality over decorative animations.

Do not spend excessive development time on styling.

---

## 9. Error Handling and Edge Cases

The application must handle:

- Invalid PDF uploads.
- PDFs containing no extractable text.
- Missing background description.
- Microphone permission denied.
- Recording failure.
- Empty presentation recording.
- Recording or upload exceeding the maximum duration or size.
- Transcription failure.
- Missing ElevenLabs agent configuration.
- Agent overrides rejected or unsupported.
- Voice connection failure.
- Q&A transcript retrieval failure.
- Gemini API failure.
- Malformed Gemini response.
- (v2.2) Gemini does not answer in time (`gemini_timeout`), or the report's total time budget runs out (`report_time_budget_exceeded`). Show the error with a Details section of counts and timings, keep the transcripts, and let the user Retry without re-entering anything.
- Network disconnection.
- (Live coaching) PDF page rendering failure.
- (Live coaching) Failure of the live transcript connection (Scribe Realtime), of the Gemini coach request, or of text to speech during the presentation. The presentation must continue and the user is told coaching is unavailable. Coaching failure must never lose the recording.
- (Live coaching) No reliable per-slide transcript available, so WPM cannot be computed.

Errors should be presented in understandable language. The application should not silently fail or display fabricated evaluation results.

---

## 10. Explicitly Out of Scope for V1

The following must NOT be implemented unless explicitly approved:

- User authentication.
- User profiles.
- Database integration.
- Persistent session history.
- Public or production deployment. (v2.1: a Vercel deployment for a demo is approved. It must not make credit-spending routes open to strangers. In the demo, credit-spending routes require a shared demo access code (approved for the Vercel demo only). Storing audio in a storage service, or any hosting other than the two Vercel projects, still needs separate approval. See the README section "Vercel deployment plan".)
- Real-time AI interruption during presentations in Silent mode. (v2.0: allowed in Live coaching mode only, as defined in FR-11 and FR-12.)
- Live coaching while the user speaks in Silent mode. (v2.0: allowed in Live coaching mode only. Coaching still never starts mid-sentence.)
- Continuous delivery analytics.
- Difficulty selection.
- Custom persona creation.
- More than four audience personas.
- OCR for image-only PDFs.
- Complex slide image understanding.
- Multiple simultaneous users.
- Progress tracking across sessions.
- Payment or subscription functionality.
- (Live coaching, not in v2.0) Detecting nervousness or emotion, or judging factual correctness of what the user says.

The goal is a functional, demonstrable MVP.

---

## 11. Implementation Milestones

Development must follow this order.

### Milestone 1 — Project Setup
- Create React + Vite frontend.
- Create Express backend.
- Configure TypeScript and Tailwind.
- Set up environment variables.
- Verify frontend-backend communication.

### Milestone 2 — Critical Voice Feasibility Test
Before building the complete UI:
- Create/configure an ElevenLabs conversational agent.
- Verify microphone access and voice conversation.
- Verify Scribe transcription using a sample recording.
- Verify that the presentation transcript and session context can be supplied to the agent.
- Verify that the Q&A transcript can be retrieved.
- Confirm that the agent can ask follow-up questions.
- Verify that per-session overrides (system prompt and first message) work, and decide between one agent with overrides or four agents.
- Verify that the recording stream can be fully released and that the ElevenLabs session can then use the microphone.
- Verify that the audio format Chrome's MediaRecorder produces is accepted by Scribe, and note file-size limits.
- Verify whether Scribe returns word-level timestamps and whether filler words are preserved.
- Measure the time from End Presentation to the agent's first spoken question. Aim for under about 15 seconds. If it is longer, add a loading state and condense the context.
- Record all findings in the README.

Do not proceed to extensive UI work until this milestone is proven.

**Outcome (v1.2):** closed as partially verified (details in the README). The system prompt override works. The first-message override is plan-gated and not used, so the agent opens with a fixed dashboard greeting and asks its first question after the user replies. Latency is measured from End Presentation to the greeting.

### Milestone 3 — Setup UI and PDF Processing
- Implement PDF upload.
- Extract slide text.
- Implement background description.
- Implement audience selection.
- Validate inputs.

### Milestone 4 — Presentation Recording
- Implement microphone permissions.
- Implement audio recording.
- Add timer and recording states.
- Implement explicit End Presentation action.
- Connect recording to transcription.

### Milestone 5 — Voice-Based Q&A
- Configure persona-specific agent behaviour using the approach decided in Milestone 2.
- Pass session context.
- Implement voice interaction.
- Implement Q&A completion.
- Collect Q&A transcript.

### Milestone 6 — Evaluation
- Implement Gemini integration.
- Define a strict report JSON structure.
- Generate scores and written feedback.
- Validate and render the report.

### Milestone 7 — Integration and Testing
- Test the complete flow from PDF upload to final report.
- Test all four personas.
- Test microphone and network failures.
- Fix blocking issues.
- Prepare the final demo.

### Milestone 8 — Live Coaching Feasibility (v2.0)
Documents and research only. Done for the documents: the findings are in the README ("Live coaching feasibility findings"). Questions researched:
- How the user's speech is transcribed during the presentation, per slide, with low enough delay to coach after a slide change.
- How the single microphone is shared between the MediaRecorder (FR-04) and live transcription.
- Whether an ElevenLabs agent can be kept silent and made to speak on the app's request.
- Whether per-turn context can be sent to a session, and what an agent session costs over 20 minutes.
- Whether the presentation can continue into the Q&A without reconnecting.

**Outcome (v2.0, approved by the product owner): Design B.** The coach is Scribe Realtime plus Gemini plus ElevenLabs text to speech, with no agent session during the presentation (see FR-11 for the reasons). The Q&A stays an ElevenLabs agent session and Silent mode is unchanged.

Items from the research that were not verified live carry into Milestone 9, step 3 (the live spike), and are listed in the README: one microphone stream shared with the recorder and Scribe Realtime, slide assignment accuracy, plan availability and credit cost of Scribe Realtime and text to speech, the Scribe Realtime session limit and model id, realtime transcript quality, echo from coach audio, and delay from slide change to spoken feedback. The live spike must be approved by the product owner before it runs, and it runs only behind a user click.

### Milestone 9 — Live Coaching Implementation (v2.0)
Starts after the Milestone 8 outcome above. Build in this order. Each step must build and keep Silent mode unchanged.
1. **Slide viewer (no credits).** Mode selector on Setup (FR-09). Slide viewer with PDF.js, Previous, Next and a slide counter (FR-10). Constants in `frontend/src/coaching/coachingConfig.ts`. No recording and no coaching.
2. **Guardrails and fixture (no credits).** Guardrail logic in one tested module (FR-12), driven by `fixtures/coaching-session.json`.
3. **Live per-slide words spike (uses credits, behind a user click, needs product owner approval).** Backend route that creates a Scribe Realtime token with `max_session_duration_seconds`. Per-slide words and WPM shown on screen. Settles the open items from Milestone 8, including whether the MediaRecorder is still needed in Live coaching (README open question).
4. **Coach me on this slide (FR-11).** Backend routes for the Gemini coach request and for text to speech. Caption and audio.
5. **Automatic triggers**, then the "every slide" option.
6. **Report integration (FR-13).** Coaching log sent to `/api/evaluate` and the optional report section.
- Fixture mode for coaching throughout: replay a saved session without calling ElevenLabs or Gemini.
- Regression check that Silent mode is unchanged after every step.

---

## 12. Definition of Done

StageReady V1 is considered complete when:

- A user can upload a valid PDF.
- A user can enter a background description.
- A user can select one of the four personas.
- A user can record a presentation.
- The presentation ends only when the user clicks End Presentation.
- The presentation audio can be transcribed.
- The AI can conduct a spoken Q&A session.
- Questions are relevant to the uploaded slides and presentation.
- The AI can ask follow-up questions.
- The Q&A transcript is available for evaluation.
- Gemini generates a structured evaluation.
- The report displays scores, strengths, weaknesses, and recommendations.
- The entire workflow works without requiring authentication or a database.

**Live coaching (v2.0) is done when:**
- Silent mode still passes every check above, unchanged.
- The mode selector works and Silent is the default.
- The user can present through their PDF slides with Previous and Next.
- Coaching feedback is spoken after qualifying slide changes and on demand, and respects every guardrail in FR-12.
- Coaching never speaks mid-sentence, never comments on emotion, tone, or body language, and never ends the presentation.
- The coaching exchange reaches the report.
- A coaching failure does not lose the recording.

---

## 13. Instructions for coding agents

This PRD is the primary source of truth for StageReady. Operational rules for coding agents are also in `AGENTS.md` in the repository root. If the two conflict, this PRD wins.

Follow these rules throughout development:

1. Read this PRD before implementing any feature.
2. Do not invent product features or expand the scope.
3. Do not introduce authentication or databases. Deployment infrastructure is limited to the approved Vercel demo (Vercel project settings, `vercel.json`, and environment variables set in the Vercel dashboard). Do not add any other hosting, containers, or CI/CD without approval.
4. Do not substitute text-based Q&A for the required voice interaction.
5. Do not allow the AI to interrupt the presentation in Silent mode. In Live coaching mode the AI may speak only as defined in FR-11 and FR-12.
6. Do not end a presentation automatically based on silence, in any mode.
7. Do not expose API secrets in frontend code.
8. Do not invent SDK methods, provider endpoints, or API parameters.
9. Consult official documentation before implementing external API integrations.
10. Keep the implementation simple and appropriate for a two-person hackathon project.
11. Build and test features incrementally.
12. Do not silently change architectural decisions.
13. If a requirement is ambiguous, ask before making a major decision.
14. If an external API limitation prevents a requirement from being implemented, explain the limitation and propose the smallest viable alternative.
15. Keep the README and `.env.example` updated.

**Priority rule:** A working end-to-end presentation and voice Q&A experience is more important than additional features or visual polish.

---

## 14. Final Product Principle

StageReady should simulate an audience, not just analyse a recording.

Every major product and technical decision should support that experience:

**Upload → Present → Face the Audience → Receive Feedback.**

---

## Appendix: Revision Notes (v2.2)

- FR-07: the report call has one total time budget (270 s) shared by every Gemini attempt, with one retry after a time-out. The page shows counts and timings (never content) in a Details section. Section 9 gains the time-out and budget cases.
- FR-11 and FR-09: "Only when a problem is detected" now asks Gemini about every eligible slide (reason `slide_check`) and Gemini may answer that there is nothing to say. Before, only pace could trigger feedback in this mode, so jargon and clarity were never judged unless pace was off. Pace behaviour and "Every slide" are unchanged.
- FR-12: a `slide_check` with nothing to say does not start the cooldown.
## Appendix: Revision Notes (v2.1)

- Section 10: a Vercel deployment for a demo is approved and replaces "public deployment" as out of scope. Production or public hosting beyond the approved demo is still out of scope.
- Section 13, rule 3: deployment infrastructure is limited to the approved Vercel demo. Authentication and databases remain forbidden.
- Approved for the Vercel demo only (product owner decisions D1 to D8): a shared demo access code (`DEMO_ACCESS_CODE`) required on every route that spends credits or reveals configuration, and entered once in the UI; no accounts, profiles or database. A lower recorder bitrate (`audioBitsPerSecond`) so a recording stays under Vercel's 4.5 MB request limit, with the 20-minute cap in FR-04 kept if the measured size fits (see the README for the measured sizes); if a recording would still exceed the limit it is kept in memory and the user is told. The lab pages (`/lab` and `/coach-lab`) are hidden in the deployed build. One Vercel WAF rate-limit rule, started in Log mode (documented, not built). Two Vercel projects (backend and frontend) on the Hobby plan, with a public link protected by the access code.
- These approvals do not apply outside the Vercel demo. Local development behaves as before: with no access code set, nothing asks for one. Still not approved: storing audio in any storage service (for example Vercel Blob), any hosting besides the two Vercel projects, and any change to the 20-minute value in FR-04 other than what the measured size requires.
- The audit, the Vercel limits that were checked, the local-development dependencies and the preview test steps are in the README section "Vercel deployment plan". Nothing has been deployed.
## Appendix: Revision Notes (v2.0)

- Added a second, selectable presentation mode, **Live coaching** (FR-09 to FR-13). Silent mode stays the default and is unchanged. Scope change approved by the product owner.
- Section 10: real-time AI interruption and live coaching are now out of scope for Silent mode only. Detecting nervousness or emotion and judging factual correctness remain out of scope for Live coaching.
- FR-04: the AI-silence rule is scoped to Silent mode. The rule that a presentation ends only on a click of End Presentation applies to both modes.
- Guardrails recorded in FR-12: minimum words (20), minimum dwell (5 s), cooldown (30 s), no repeat feedback for a covered slide. Values are starting values and are named constants. The pace thresholds (170 and 110 WPM) are also starting values proposed in this revision and are not yet validated.
- Added Section 8 UI changes, Section 9 error cases, and Section 12 completion criteria for Live coaching.
- Added Milestone 8 (feasibility research) and Milestone 9 (implementation). No coaching code until Milestone 8 is accepted.

**v2.0 update after the Milestone 8 research (product owner decision):**
- The coach is Design B: Scribe Realtime, Gemini and ElevenLabs text to speech. It is one-way spoken feedback, not a conversational agent. Reasons: silence cannot be guaranteed with an agent, trigger messages count as user speech, and agent sessions are billed by connection time.
- The Q&A (FR-06) stays an ElevenLabs agent session. Silent mode is unchanged.
- FR-11, FR-12, Section 9 and Milestones 8 and 9 updated. Milestone 9 now lists the build order. New constants: `FEEDBACK_MAX_WORDS = 35`, `COACHING_SPEECH_PAUSE_MS = 1500`, `COACHING_SESSION_CAP_SECONDS = 600`.
- Section 7 lists the proposed coach routes and Section 6 the new `ELEVENLABS_COACH_VOICE_ID`.
- Section 13 renamed from "Instructions for Codex" to "Instructions for coding agents".

## Appendix: Revision Notes (v1.2)

- Milestone 2 closed as partially verified, because the ElevenLabs Free plan credits ran out. Details are in the README.
- FR-06 persona implementation: first-message overrides are plan-gated and unavailable on the Free plan. The agent speaks a fixed greeting configured in the dashboard, and the system prompt override tells it to ask its first grounded question after the user replies.
- 5.3 step 10: the SDK `onMessage` callback is for live display. The conversation history API, polled until `status` is `done`, provides the transcript sent to Gemini.
- Bracketed delivery tags in agent text are stripped before display or evaluation.
- Added a demo requirement: an ElevenLabs plan with enough call minutes, plus a pre-recorded fallback demo.

## Appendix: Revision Notes (v1.1)

- Defined how the four personas map to the ElevenLabs agent (per-session overrides, with a four-agent fallback) and that the agent speaks first.
- Resolved the Delivery contradiction: Delivery is scored only from reliably computed data, otherwise marked "not assessed".
- Added microphone handoff, browser target, recording cap, upload limit, and transcription retry requirements.
- Expanded Milestone 2 to verify overrides, microphone handoff, audio format, Scribe timestamps, and first-question latency.
- Added Gemini structured-output validation and a privacy note on data handling.
- Deferred until Milestone 2 results: context condensing, Q&A turn or time cap, and the final report JSON schema.
