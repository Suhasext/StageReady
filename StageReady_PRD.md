# StageReady — Product Requirements Document (PRD)

**Version:** 1.2  
**Status:** Ready for implementation. Milestone 2 closed as partially verified (see README)  
**Product type:** Voice-first AI presentation simulator  
**Target:** Hackathon MVP  
**Primary platform:** Web application (local demo)

---

## 1. Product Overview

### 1.1 What is StageReady?

StageReady is an AI-powered presentation simulator that allows users to practise presenting in front of a simulated audience.

Users upload their presentation slides as a PDF, provide a short description of their background and presentation, and select an audience persona.

The user then delivers their presentation verbally. Once finished, an AI audience member asks relevant questions through voice interaction, listens to the user's answers, and asks follow-up questions.

Finally, the application generates a feedback report evaluating the user's presentation and their responses.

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
- The AI must not interrupt the user during the presentation.
- Silence must not automatically end the presentation.
- The presentation ends only when the user explicitly clicks the button.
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

The implementation may adjust these routes if the SDK requires a different flow, but changes must preserve the functional requirements.

---

## 8. UI Requirements

### Page 1: Setup

Contains:
- StageReady branding.
- PDF upload area.
- Background description text area.
- Four audience persona cards.
- Start Presentation button.

### Page 2: Presentation

Contains:
- Selected presentation title.
- Recording indicator.
- Recording timer.
- End Presentation button.
- Clear microphone status.

No AI speech or interruptions during this phase.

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
- Network disconnection.

Errors should be presented in understandable language. The application should not silently fail or display fabricated evaluation results.

---

## 10. Explicitly Out of Scope for V1

The following must NOT be implemented unless explicitly approved:

- User authentication.
- User profiles.
- Database integration.
- Persistent session history.
- Public deployment.
- Real-time AI interruption during presentations.
- Live coaching while the user speaks.
- Continuous delivery analytics.
- Difficulty selection.
- Custom persona creation.
- More than four audience personas.
- OCR for image-only PDFs.
- Complex slide image understanding.
- Multiple simultaneous users.
- Progress tracking across sessions.
- Payment or subscription functionality.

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

---

## 13. Instructions for Codex

This PRD is the primary source of truth for StageReady. Operational rules for coding agents are also in `AGENTS.md` in the repository root. If the two conflict, this PRD wins.

Follow these rules throughout development:

1. Read this PRD before implementing any feature.
2. Do not invent product features or expand the scope.
3. Do not introduce authentication, databases, or deployment infrastructure.
4. Do not substitute text-based Q&A for the required voice interaction.
5. Do not allow the AI to interrupt the presentation in V1.
6. Do not end a presentation automatically based on silence.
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
