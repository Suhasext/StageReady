# Error handling and persona checks

Every PRD Section 9 case, how it is handled, and the check of the four persona prompts (Milestone 7).

Back to the [README](../README.md).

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
