# Fixtures (SYNTHETIC)

Everything in this folder is **synthetic test data**. It was written by hand for the fictional "CampusWatt" hostel energy-monitor presentation. It is not a recording of a real person, not real ElevenLabs output, and not real measurement data.

| File | What it stands in for |
|---|---|
| `slides.json` | Slide text extracted from a PDF (one entry per page), plus a sample background description. |
| `presentation-transcript.json` | A Scribe transcript of the spoken presentation. The app builds evenly spaced, synthetic word timestamps from `durationSecs`. |
| `qa-transcript.json` | A spoken Q&A with the Professor persona, shaped like the ElevenLabs conversation history. Agent lines include bracketed delivery tags (for example `[thoughtful]`) so tag stripping can be tested. |
| `report-output.json` | A feedback report in the shape Gemini is asked to return. The backend validates it like a real answer, so its evidence quotes must appear in the two transcripts above. It is the same for all four personas. |
| `coach-feedback.json` | One fixed short coaching comment per reason code (`pace_fast`, `pace_slow`, `slide_complete`, `slide_check`, `manual`; the `slide_check` one is silent, so fixture mode shows the "nothing to add" path), standing in for the Gemini answer to `/api/coach/feedback`. Used only by the Live coaching page in fixture mode. |
| `report-output-coaching.json` | The Live coaching version of `report-output.json`. It adds the `liveCoaching` section, and its presentation evidence quotes only the first ten words of the fixture transcript, because a simulated Live coaching transcript is built from the fixture transcript's words in order and always starts with them. |

Fixture mode (see the README) replays these files instead of calling ElevenLabs or Gemini. Results produced in fixture mode verify nothing about the real services.
