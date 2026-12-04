# Milestone 2 findings (voice feasibility)

What was checked about ElevenLabs Scribe, the conversational agent and the browser recorder, what was verified live, and what was not. Milestone 2 was closed as partially verified.

Back to the [README](../README.md).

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
