# Vercel deployment

The audit, the limits that were checked, the measured recording sizes, the access code, the project settings and the click-by-click deploy guide for Windows. **Nothing has been deployed.**

Back to the [README](../README.md).

## Vercel deployment plan

Status: the product owner approved a Vercel deployment **for a demo** (PRD v2.1, AGENTS.md "Vercel demo deployment"). The first part of this section is the audit. Build step 7 (preparation) is done: see "What was built in step 7" and the deploy guide. **Nothing is deployed**, and no ElevenLabs or Gemini call was made for this work.

### Vercel documentation checked

All pages were read on the date of this audit. The two limits the product owner had already verified are marked.

| Topic | What the docs say | Source |
|---|---|---|
| Express | An Express app deploys with zero configuration and becomes **one** Vercel Function on Fluid compute. The entry file must be one of `app`, `index`, `server`, `src/app`, `src/index`, `src/server` (js, ts and variants) and must either default-export the app or call `app.listen`. `express.static()` is ignored (static files must go in `public/`). Bundle limit 250 MB. Express's own error pages can stop Vercel from resetting a broken function, so errors must be handled. | https://vercel.com/docs/frameworks/backend/express |
| Request body | 4.5 MB by default, then `413 FUNCTION_PAYLOAD_TOO_LARGE` (**owner verified**). A 20 MiB limit is **Public Beta** and needs Fluid compute, function memory set to Performance (4 GB, **Pro and Enterprise only**) and `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`. So it is not available on Hobby. | https://vercel.com/docs/functions/limitations |
| Response body | 4.5 MB, except streamed responses. | same page |
| Duration | Hobby: 300 s default and maximum with Fluid compute (**owner verified**). Pro: 800 s maximum. Exceeding it returns 504 `FUNCTION_INVOCATION_TIMEOUT`. Set per function in `vercel.json` under `functions` with a file glob, or in the dashboard. | https://vercel.com/docs/functions/limitations, https://vercel.com/docs/functions/configuring-functions/duration |
| Memory, files | Hobby 2 GB and 1 vCPU. 1,024 file descriptors shared across concurrent executions. | limitations page |
| Billing | Active CPU time is billed, waiting on I/O is not. | limitations page |
| Static hosting, Vite | A Vite SPA needs a catch-all rewrite to `/index.html` only for deep links. StageReady uses hash routes (`#/setup`), so the server never sees them. | https://vercel.com/docs/frameworks/frontend/vite |
| Two folders, one repo | Create one Vercel project per directory and set each project's **Root Directory**. By default a build can read files **outside** the Root Directory, which the frontend needs for `/fixtures`. Keep the setting "Include files outside the root directory in the Build Step" on. | https://vercel.com/docs/monorepos, https://vercel.com/docs/builds/configure-a-build |
| Rewrites to another origin | `vercel.json` can rewrite `/api/:path*` to another origin, so the browser stays on one origin and CORS is not needed. Vercel forwards `x-real-ip` and `x-forwarded-for`. A secret header can be added so the origin only accepts traffic from Vercel. | https://vercel.com/docs/rewrites |
| Environment variables | Per variable you choose Production, Preview, Development. A variable is **Config** (readable by members) or **Secret** (write-only after saving). 64 KB total per deployment. A change applies **only to new deployments**. | https://vercel.com/docs/environment-variables |
| Deployment Protection | Standard Protection (all plans) protects preview URLs but leaves production domains public. "All Deployments" (all plans) protects everything. Vercel Authentication needs a Vercel login. Password Protection is not on Hobby. | https://vercel.com/docs/deployment-protection |
| Rate limiting | WAF rate limiting is on all plans. Hobby: 1 rule, counting key IP, fixed window of 10 s to 10 min. Counters are **per region**. A "Log" action lets a rule run without blocking. | https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting |
| Large uploads | Client uploads to Vercel Blob go from the browser to storage and avoid the 4.5 MB limit. The docs say you **must** authenticate before issuing the upload token, and need `BLOB_READ_WRITE_TOKEN`. | https://vercel.com/docs/vercel-blob/client-upload, https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions |
| ElevenLabs Scribe input | `file` must be under 5.0 GB. `source_url` (HTTPS) is accepted, and `cloud_storage_url` is deprecated (under 2 GB). | https://elevenlabs.io/docs/api-reference/speech-to-text/convert |

**Not verified from the docs** (so the preview must prove them):
- How `maxDuration` is keyed for an Express entry such as `src/index.ts` (the docs show globs for `api/` files only).
- Whether Vercel's TypeScript build accepts our `NodeNext` imports written as `./config.js`.
- Whether a rewrite to another origin passes a body larger than 4.5 MB (relevant to option B only).
- Whether Deployment Protection blocks one Vercel project from rewriting to another project's protected preview URL.
- Whether the CLI uploads a local `backend/.env`. Deploy from Git and add a `.vercelignore`.
- Hobby plan terms for a demo (not read).
- Bitrate and size per minute of Chrome's `audio/webm;codecs=opus` recording. The Milestone 2 findings ([MILESTONE_2_FINDINGS.md](MILESTONE_2_FINDINGS.md)) only record the format, not the size.

### Places the code depends on local development

| # | Where | Dependency | What happens when deployed |
|---|---|---|---|
| 1 | `frontend/vite.config.ts` | `server.proxy` sends `/api` to `BACKEND_URL` (default `http://localhost:5000`). | The proxy exists only in `vite dev`. The built site has no `/api`, so every call 404s. Every frontend call uses a relative `/api/...` path (`feasibility/api.ts`, `speechPlayer.ts`, `scribeLive.ts`, `CoachLab.tsx`). Needs a `vercel.json` rewrite or a same-origin function. |
| 2 | `backend/src/config.ts`, `routes/transcribe.ts` | multer memory storage, `MAX_AUDIO_BYTES` 50 MB. | Vercel rejects bodies over 4.5 MB first, so the 50 MB cap is never reached. The user sees a generic 413 after recording, and the recording is lost if they leave. |
| 3 | `backend/src/index.ts` | `app.listen(PORT)`, `npm run dev` (tsx watch), `npm start` (`node dist`). | Vercel allows the listener pattern or a default export. A default export is safer. `PORT` is not used on Vercel. |
| 4 | `backend/src/config.ts` | `dotenv` loads `backend/.env`. | Harmless. Vercel injects variables, and dotenv does nothing when there is no file. The local `backend/.env` must never be uploaded. |
| 5 | `backend/src/index.ts` | No CORS middleware at all. | Fine while one origin serves both (rewrite). Calling a backend on another origin directly needs CORS added. |
| 6 | `routes/transcribe.ts` | Scribe call has a 300 s abort (`AbortSignal.timeout(5 * 60 * 1000)`). | Equal to the Hobby 300 s maximum, so Vercel may kill the function before our own timeout reports a clean error. Lower it, for example to 240 s. |
| 7 | `routes/evaluate.ts`, `gemini.ts` | (Updated in step 8.) The 60 s timeout is gone. All Gemini attempts share one 270 s budget: calls get min(120 s, time left), one retry after a time-out, up to 3 busy retries (2, 5, 10 s) and one extra call for malformed output. | The report now ends inside 300 s even in the worst case, with a clear error when the budget runs out. |
| 8 | `backend/package.json` | `tsc` build to `dist`, ESM, NodeNext imports with `.js` suffixes, no `engines` field. | Unverified on Vercel (see above). Add `engines`. |
| 9 | `frontend/src/fixtures.ts` | Imports `../../fixtures/*.json`, outside `frontend/`. | Works only if the Root Directory setting allows files outside the folder (default is allowed). |
| 10 | `frontend/src/App.tsx`, `DevDrawer.tsx` | `/lab` and `/coach-lab` are path routes, and the drawer links to them. | On static hosting `/lab` returns 404 unless rewritten to `index.html`. Worse, if rewritten, strangers can use pages that spend credits. Hide them in the deployed build (decision D5). |
| 11 | `backend/src/routes/preflight.ts` | `/api/preflight` and `/api/preflight/elevenlabs-credits` have no gate. | Anyone can read which keys are set and the ElevenLabs credit balance. Gate or remove. |
| 12 | All credit-spending routes | `/api/transcribe`, `/api/agent/session`, `/api/coach/scribe-token`, `/api/coach/speak`, `/api/coach/feedback`, `/api/evaluate` have no caller check. | A public URL lets anyone spend the owner's credits. See "Protecting credits". |
| 13 | `frontend/src/shared/useRecorder.ts`, `coaching/live/streamRecorder.ts`, `presentation/transcript.ts` | No `audioBitsPerSecond` in either recorder. `RECORDING_CAP_MS` is 20 minutes in Silent mode. Live coaching stops at `COACHING_SESSION_CAP_SECONDS` (600 s, 10 minutes). | Size per minute is unmeasured. Both recorders feed `/api/transcribe`, so both need the fix. |
| 14 | `frontend/src/**` | `VITE_FIXTURE_MODE` and `VITE_FIXTURE_SPEED` are read at **build** time. | They are baked into the bundle, so changing them needs a rebuild. They are not secrets. Never use a `VITE_` prefix for a key. |
| 15 | Browser | `getUserMedia` and `AudioWorklet` need a secure context. | Vercel serves HTTPS, so this is fine. |
| 16 | `backend/src/errors.ts` | Logs only the error name. | Good for the privacy rule. Vercel stores `console` output in Runtime Logs, so keep it that way. |
| 17 | Rate limiting | No limiter exists. | An in-memory counter does not work on serverless, because instances are created and reused independently. Use a platform rule. |

Already fine: the backend is stateless, writes nothing to disk, does not use `express.static`, and the ElevenLabs agent and Scribe Realtime connections go **from the browser straight to ElevenLabs**, so no WebSocket support is needed on Vercel. Responses are small: `/api/coach/speak` returns a short MP3, and a 20-minute transcript JSON is expected to be well under 4.5 MB (not measured).

### The 4.5 MB upload problem

Size per minute is unknown. The backend comment assumes 128 kbps (about 19 MB for 20 minutes). The file would need to be at most about 3.6 MB at 24 kbps or 4.8 MB at 32 kbps for 20 minutes.

| | A. Cap recording on the deployed version | B. Host the backend on another service | C. Upload through storage (Vercel Blob) |
|---|---|---|---|
| Idea | Lower the recorder bitrate (about 24 kbps mono speech) and stop at a size cap. | Frontend on Vercel, Express on a long-running host. | Browser uploads the audio straight to Blob, backend gives Scribe the URL (`source_url`), then deletes the file. |
| Code change | Small. `audioBitsPerSecond` in two recorders, one cap constant, one pre-upload size check. | Small. Add CORS and an API base URL, or a rewrite. Deploy the backend elsewhere. | Large. New package, token route, upload code, backend route change, clean-up on every failure path. |
| New services | None. | A second hosting account and its own secrets. | Vercel Blob store and a read-write token. |
| Limits solved | 4.5 MB only, by staying under it. | 4.5 MB, 300 s, cold starts. | 4.5 MB. Duration limits still apply. |
| Privacy rule | Unchanged. | Unchanged (memory only). | **Conflicts.** Audio is stored on a third party until deleted, and the URL must be reachable by ElevenLabs. Needs approval. |
| Risks | Lower quality may hurt Scribe accuracy (untested). If the bitrate hint is ignored, the upload fails with 413 after the talk. Departs from the 20-minute PRD value if the cap is lowered. | Extra moving parts, a free tier may sleep, and rewrite behaviour for big bodies is unverified. | Most failure modes. Needs the access gate on the token route. |
| Fits the "simple demo" rule | Best | Medium | Worst |

**Recommendation: A**, with a measurement first. Measure a one-minute Chrome recording (a DevTools console snippet, no network, no credits). If 24 to 32 kbps keeps a 20-minute talk under 4.4 MB, ship A. If the measured quality is not good enough, fall back to B, not C. Pro-plan 20 MiB bodies (beta) are a fourth route if the owner moves to Pro.

If A is chosen, two safeties are needed: stop recording at a byte cap as well as 20 minutes (still a safety limit, never ended by silence), and check the blob size **before** uploading so the user keeps the recording and sees a clear message instead of a 413.

### Protecting credits (needs approval, PRD Section 10 forbids authentication)

A public URL lets any visitor start Scribe, a voice agent session, text to speech and Gemini on the owner's keys. The options below are in order of how little they change the app.

1. **Platform gate, no code.** Keep Deployment Protection on. Standard Protection covers previews on all plans. "All Deployments" also covers the production domain, on all plans. Visitors need a Vercel login, so this suits testing by the team, not a public demo. This is a hosting setting, not application authentication.
2. **Shared access code (needs approval).** One demo code, no accounts, no profiles, no database. The backend reads `DEMO_ACCESS_CODE` and a small middleware requires it, compared in constant time, on every route in item 12 and on `/api/preflight*`. `/api/health` stays open. If the variable is missing in production the routes fail closed. The frontend asks for the code once and keeps it in React state only (a reload asks again). This is the smallest thing that stops strangers, and it is a form of authentication, so the product owner must approve it. It is **not** approved by the PRD v2.1 change.
3. **Rate limits.** Add one WAF rate-limit rule on `/api` (Hobby allows one rule, key IP). Start it on "Log", read the traffic, then switch it to block. Counters are per region, so treat the number as approximate. Do not write an in-memory limiter.
4. **Lower caps for the demo.** `COACHING_SESSION_CAP_SECONDS` and the 20-minute figures can be smaller on the deployed build (needs PRD approval for the changed value).
5. **Provider limits.** Use the ElevenLabs plan limit and a Gemini quota or budget alert as the last backstop. Use separate keys for Preview and Production.

### Environment variables (set in the Vercel dashboard, never in files)

Use **Secret** type for keys. Set Preview and Production separately, and use a different, low-limit key for Preview. A change only reaches new deployments, so redeploy after editing.

Backend project:

| Variable | Secret | Required | Notes |
|---|---|---|---|
| `ELEVENLABS_API_KEY` | yes | yes | Scribe, agent session, text to speech, credits. |
| `ELEVENLABS_AGENT_ID` | no | yes | The dashboard agent with the generic greeting. |
| `ELEVENLABS_COACH_VOICE_ID` | no | for Live coaching | A voice the Free plan can use. |
| `GEMINI_API_KEY` | yes | yes | Report and coach comments. |
| `GEMINI_MODEL` | no | no | Default `gemini-3.8-flash`. |
| `GEMINI_THINKING_LEVEL` | no | no | `low`, `medium` or `high`. Empty keeps the model's default. See [Gemini check and GEMINI_THINKING_LEVEL](REPORT.md#gemini-check-and-gemini_thinking_level-build-step-9). |
| `DEMO_ACCESS_CODE` | yes | only if D3 is approved | Long random value. |
| `PORT` | | **not needed** | Vercel does not use it. |

Frontend project (all are public, build time):

| Variable | Notes |
|---|---|
| `VITE_FIXTURE_MODE` | `true` makes the first visit run on fixtures. Good for a first preview. |
| `VITE_FIXTURE_SPEED` | Optional. |
| `VITE_ENABLE_LABS` | Proposed, not built. Absent means the lab pages and links are hidden. |
| `VITE_MAX_RECORDING_MINUTES` | Proposed for option A, not built. |

**Never commit:** `backend/.env` or any `.env*` file (the existing `.gitignore` covers `.env` and `.env.*`), the `.vercel/` folder the CLI writes when you link a project (add it to `.gitignore`), any file made by `vercel env pull`, the `VERCEL_AUTOMATION_BYPASS_SECRET`, `DEMO_ACCESS_CODE`, and any real key in the README, tests, fixtures or screenshots. Add a `.vercelignore` with `.env*` as a second guard. Never give a key a `VITE_` prefix, because Vite copies those into the public bundle.

### Risks

- Credits drain from an open URL (mitigations above). This is the largest risk.
- 413 after a long recording loses the talk unless the size check is added.
- Quality drop from a lower bitrate is untested against Scribe.
- Cold starts add delay to the first request of a session. The agent session call is time sensitive.
- The 300 s ceiling is shared by the 5-minute Scribe timeout (item 6).
- The lab pages spend credits and must not be public.
- Preview URLs are protected by default, so judges without a Vercel login cannot open them. Production is public by default under Standard Protection.
- Vercel Runtime Logs keep `console` output. Nothing sensitive is logged today. Keep it so.
- One shared key serves all visitors. PRD Section 10 lists multiple simultaneous users as out of scope, so a demo is expected to have one presenter at a time.
- ElevenLabs may restrict which origins can open an agent connection. Not checked. Test it in the preview.
- Hobby plan terms were not read.

### Cannot be verified without a real deployment

The Express build and entry detection with this TypeScript setup, `maxDuration` for the Express function, the rewrite from the frontend project to the backend project (and protection between them), the real 413 boundary, microphone permission and `AudioWorklet` on the Vercel domain, browser WebSocket connections to ElevenLabs from the Vercel origin, the WAF rule behaviour, cold-start time, and the real size and quality of a recording.

### Decisions (answered by the product owner)

| # | Decision | Answer |
|---|---|---|
| D1 | The 4.5 MB limit | A: smaller recordings. |
| D2 | Lower recorder bitrate, keep the 20 minute cap if the size fits | Yes. The size fits (see "Recording size"), so the cap stays at 20 minutes. |
| D3 | Shared demo access code | Yes. |
| D4 | One WAF rate-limit rule | Yes, Log mode first, documented only (see the guide). |
| D5 | Hide the lab pages in the deployed build | Yes. |
| D6 | Who may open the demo | A public link, with the access code on every credit-spending route. |
| D7 | Projects | Two Vercel projects (backend and frontend) from one repo. |
| D8 | Plan | Hobby. |

PRD v2.1 and AGENTS.md record the access code, the lower bitrate and the hidden lab pages as approved **for the Vercel demo only**.

### What was built in step 7 (nothing is deployed)

| Area | What changed |
|---|---|
| Recording size | `frontend/src/shared/uploadSize.ts` holds one bitrate constant (24 kbps), the upload limit and the size check. Both recorders (`useRecorder.ts`, `coaching/live/streamRecorder.ts`) use it. `transcribeAudio` checks the size before it sends anything. Silent mode warns while recording gets close to the limit. |
| Access code | `backend/src/access.ts` (new), mounted in `backend/src/index.ts` over the whole `/api` tree. Frontend: `shared/accessCode.ts` and `AccessCodeDialog.tsx`. |
| Hidden labs | `vite.config.ts` defines `__LABS_ENABLED__`. In a production build the lab code is not in the bundle unless `VITE_ENABLE_LABS=true`. The Dev drawer links are hidden too. |
| Vercel files | `backend/vercel.json`, `frontend/vercel.json`, `.vercelignore` in the repo root, `backend/` and `frontend/`, `.vercel/` and `*.local` in `.gitignore`. |
| Express on Vercel | `backend/src/index.ts` now ends with `export default app` and only calls `app.listen` when `VERCEL` is not set. `npm run dev` and `npm start` still listen locally. |
| Fixture report on Vercel | The backend used to read `/fixtures/report-output*.json` from disk, outside the `backend/` folder, which a function deployed from `backend/` cannot see. It now imports its own copies in `backend/src/fixtures/`. A test keeps them equal to `/fixtures`. |
| Scribe timeout | `SCRIBE_TIMEOUT_MS` is 240 s (was 300 s, equal to the Hobby limit), so a slow transcription ends with our own error. |
| Caching | Every `/api` response sends `Cache-Control: no-store`. |

Audit items (see "Places the code depends on local development") now handled: 1 (rewrite file), 2 (size), 3 (export), 6 (timeout), 8 (only partly: untested on Vercel), 9 (unchanged, works with the default setting), 10 (labs hidden), 11 and 12 (access code), 13 (bitrate). Item 5 (CORS) is not needed because the browser talks to one origin.

### Recording size (measured)

Method: Microsoft Edge (Chromium) on Windows, headless, with the browser's fake microphone, no network and no credits. The page recorded with the same recorder call the app uses (`getUserMedia({ audio: true })`, `audio/webm;codecs=opus`, `start(1000)`), several settings at once, 60 s each. The multipart size is the real body of `FormData` with the field `audio`, as the upload builds it. The script is not in the repo.

| Input signal | Setting | Bytes for 60 s | Measured rate | 10 min (Live coaching) | 20 min (Silent) |
|---|---|---|---|---|---|
| Fake mic tone | current (no bitrate set) | 959,473 | 127.9 kbps | 9.59 MB | 19.19 MB |
| Fake mic tone | 24 kbps | 184,590 | 24.6 kbps | 1.85 MB | **3.69 MB** |
| Fake mic tone | 32 kbps | 243,860 | 32.5 kbps | 2.44 MB | 4.88 MB |
| Synthetic speech-like signal | current | 967,089 | 128.9 kbps | 9.67 MB | 19.34 MB |
| Synthetic speech-like signal | 24 kbps | 156,170 | 20.8 kbps | 1.56 MB | 3.12 MB |
| White noise | 24 kbps | 160,909 | 21.5 kbps | 1.61 MB | 3.22 MB |

Projection = bytes per minute times the minutes, plus 199 bytes of multipart wrapper (measured). The recorder came out mono (`channelCount` 1), 48 kHz, WebM Opus.

What this says:
- The old default is about 128 kbps. A 20-minute Silent talk would be about 19 MB, which Vercel would reject (limit 4.5 MB). That was a real problem, not a guess.
- **Chosen: 24 kbps.** The worst measured 20-minute result is 3.69 MB, which is 84 percent of the 4.4 MB limit the app enforces and 18 percent under Vercel's 4.5 MB. 32 kbps does not fit (4.88 MB). Lower than 24 kbps would only reduce quality for no need. The 20-minute cap in FR-04 therefore stays. Live coaching (10 minutes) is far below the limit.
- The app also checks the size before upload. The limit is 4.4 MB (100 kB under Vercel's figure, in case it means MiB or the encoder overshoots) including 1 kB for the multipart wrapper. A warning appears while recording from 3.96 MB (90 percent), which at 24 kbps is beyond the 20-minute cap, so it only shows if the encoder runs well above its target. Nothing stops the recording by itself. If a recording would still be too big, the page says so, keeps the recording in memory (it cannot be sent) and offers Record again.
- An in-app check with the real recorder (5 to 6 seconds, fake microphone) gave 14 KB, and the page passed `audioBitsPerSecond: 24000` to the recorder.

**Not verified:**
- **Scribe accuracy at 24 kbps has NOT been verified.** None of the test signals is human speech. Opus at 24 kbps is normally fine for speech, but it needs one real, short test with the owner's approval (one transcription, a few credits) before relying on it.
- Real microphones and real speech were not measured. Opus may use less than the target for speech and quiet gaps, and it could use slightly more. The size check and the warning are the safety net.
- It was measured in Edge, which shares Chrome's recorder engine. Chrome itself was not used.
- Whether Vercel's "4.5 MB" is MB or MiB is not stated on the page, so the app assumes the smaller one.

### Access code

- `DEMO_ACCESS_CODE` is an optional backend variable. It is one shared code. There are no accounts, profiles or stored data.
- When it is set, every `/api` route needs it in the `x-demo-code` header, except `/api/health`. The check hashes both values with SHA-256 and compares them with `crypto.timingSafeEqual`, so the compare time does not depend on where the codes differ. A missing code gives `401 access_code_required`, a wrong one `401 access_code_invalid`.
- When it is not set, local development is unchanged: nothing asks for a code. If the backend runs on Vercel (`VERCEL` is set) or with `NODE_ENV=production` and the variable is missing, every gated route answers `503 access_code_not_configured`, so a forgotten variable cannot leave the credits open.
- **Routes that need the code:** `/api/transcribe`, `/api/agent/session`, `/api/agent/conversation/*`, `/api/evaluate`, `/api/coach/*` (status, scribe-token, speak, feedback), `/api/preflight`, `/api/preflight/elevenlabs-credits`, and any unknown `/api/...` path.
- **Routes that need no code:**
  - `/api/health` is open. It shows `status` and `accessCodeRequired` only. The `configured` key flags are added only for a caller who passes the check (or when no code is set).
  - `/api/evaluate` with the JSON value `fixture: true` replays the saved report and never calls Gemini, so it spends nothing. The string `"true"` does not count.
  - Fixture mode makes no other API call: the fixture Silent run, the fixture Live coaching run (simulation panel) and the fixture Q&A use no backend route. The checked run saw only `/api/evaluate` in both modes.
- The page asks once, before the first action that spends credits: Start recording (Silent), Start presenting (Live coaching), Start Q&A and Generate report (only when the data is not fixture). The code is checked against `/api/preflight`, which spends nothing. It is kept in memory in the tab only (a module variable that React reads), never in localStorage, sessionStorage, a cookie or the URL, and never logged. A reload forgets it.
- The Dev drawer's backend status check also needs the code and shows an "Enter the access code" button until it is given.
- Use a long random code (at least 16 characters). Rate limits (see the guide) slow down guessing.

### Vercel project settings used, and where they come from

| Setting | Value | Source |
|---|---|---|
| Two projects, one repo, Root Directory per project | `backend` and `frontend` | https://vercel.com/docs/monorepos |
| Files outside the Root Directory available to the build | left on (default), needed for `/fixtures` in the frontend | https://vercel.com/docs/builds/configure-a-build#root-directory |
| Express zero configuration, entry `src/index.ts`, default export | done in `backend/src/index.ts` | https://vercel.com/docs/frameworks/backend/express |
| Rewrite `/api/:path*` to another origin | `frontend/vercel.json` | https://vercel.com/docs/rewrites |
| `headers` with `Cache-Control: no-store` | `backend/vercel.json` (the same `headers` form as the rewrites page example). The app also sets it in code. | https://vercel.com/docs/rewrites |
| `VERCEL` system variable | used to skip `app.listen`. Docs say it is available at build and runtime once system variables are enabled. | https://vercel.com/docs/environment-variables/system-environment-variables |
| Environment variables, Config or Secret type, per environment | set in the dashboard | https://vercel.com/docs/environment-variables |
| Production branch | Settings, Environments, Production, Branch Tracking | https://vercel.com/docs/git#production-branch |
| Deployment Protection, Standard (previews protected, production public) | default, kept | https://vercel.com/docs/deployment-protection |
| WAF rate limiting | dashboard rule, Log first | https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting |
| Function duration | **not set in a file.** On Hobby the default and the maximum are both 300 s with Fluid compute. | https://vercel.com/docs/functions/limitations and https://vercel.com/docs/functions/configuring-functions/duration |

`maxDuration`: the docs say to set it in `vercel.json` under `functions` with a file glob, and the examples use `api/` files or a framework entry such as `app/main.py` for Python. **They do not show how to key it for an Express entry such as `src/index.ts`, so I could not verify it.** Since Hobby's default already equals its maximum (300 s), no entry is needed, and a `functions` pattern that matches nothing can fail a build, so none was added. If the project moves to Pro and needs more than 300 s, add the entry then and test it in a preview.

`frontend/vercel.json` contains a **placeholder** backend address (`REPLACE-WITH-YOUR-BACKEND-PROJECT.vercel.app`). I cannot know the real one until the backend project exists. The guide has a step for it. The destination must be the backend's **production** address, because preview URLs are behind Vercel login and a rewrite cannot pass that.

### Deploy guide (Windows, click by click)

I did not run any of these steps. Do them in order and stop at the first failure.

**A. Before you start**
1. Review the changes: open PowerShell in the repo, run `git status` and `git diff --stat`. Nothing is committed yet. Commit on `feature/live-coaching-mode` and push the branch to your fork (`git push fork feature/live-coaching-mode`, or the name you gave the remote). Do not add `backend/.env`, `.vercel/` or any `.env*` file. `git status` must not list them.
2. Make an access code. In PowerShell:
   `$b = New-Object byte[] 18; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })`
   Copy the 36-character result into a password manager. This is `DEMO_ACCESS_CODE`. Do not paste it into any file in the repo or into a chat.
3. Have ready: an ElevenLabs API key, the agent ID, the coach voice ID (Free plan voice), and a Gemini API key. Use keys with low limits for the demo.

**B. Create the backend project**
4. Sign in at https://vercel.com and choose **Add New**, then **Project**.
5. Next to your fork, click **Import**.
6. Under **Root Directory**, click **Edit**, choose `backend`, click **Continue**. Vercel should detect Express from the entry file (https://vercel.com/docs/frameworks/backend/express). If it asks for a framework, choose Express.
7. Open **Environment Variables** on this page and add these, with Production and Preview both ticked. Choose the **Secret** type for the first three:

   | Name | Value |
   |---|---|
   | `ELEVENLABS_API_KEY` | your key |
   | `GEMINI_API_KEY` | your key |
   | `DEMO_ACCESS_CODE` | the code from step 2 |
   | `ELEVENLABS_AGENT_ID` | the agent ID |
   | `ELEVENLABS_COACH_VOICE_ID` | the voice ID |
   | `GEMINI_MODEL` | leave out (default) |

   Do not add `PORT`. For the first look you can leave the two ElevenLabs keys out; the app then answers "not configured" instead of spending anything.
8. Click **Deploy**. If the build fails, read the log. **This is where an unverified setting may show:** the build must accept the `./x.js` import style used by the TypeScript code. If it fails with an error about that, copy the first 20 lines of the log back to me.
9. When it finishes, open the project, go to **Settings**, then **Environment Variables**, and tick **Enable access to System Environment Variables** if it is not ticked (https://vercel.com/docs/environment-variables/system-environment-variables). Redeploy if you changed it.
10. Set the production branch: **Settings**, **Environments**, click **Production**, open **Branch Tracking**, enter `feature/live-coaching-mode` (or the branch you pushed), **Save** (https://vercel.com/docs/git#production-branch). Push a new commit or choose **Redeploy** on the latest deployment so a production deployment exists.
11. Copy the production address (for example `stageready-backend.vercel.app`) from the project's **Domains** page or the **Visit** button on the production deployment.
12. Open `https://<that address>/api/health` in a browser. Expected: `{"status":"ok","accessCodeRequired":true}` and nothing else. If you see the Vercel login page, the deployment is not on the production domain yet.

**C. Point the frontend at the backend**
13. In the repo, open `frontend/vercel.json`. Replace `REPLACE-WITH-YOUR-BACKEND-PROJECT.vercel.app` with the address from step 11. Keep `https://` and `/api/:path*`.
14. Commit that change and push it. Never put the access code in this file.

**D. Create the frontend project**
15. **Add New**, **Project**, **Import** the same fork again.
16. **Root Directory**: **Edit**, choose `frontend`, **Continue**. The preset should read **Vite**.
17. Leave Environment Variables empty for now. To see the demo with no real calls on the first visit, add `VITE_FIXTURE_MODE` = `true` (Production and Preview). Do not add `VITE_ENABLE_LABS`. Never add a key here, because every `VITE_` value is public.
18. Click **Deploy**.
19. After it finishes: **Settings**, **Build and Deployment**, find **Root Directory** and check that **Include files outside the root directory in the Build Step** is on (it is the default). The build needs `/fixtures`.
20. Do the same as steps 10 and 9 for this project (Production Branch, and system variables if you want them).
21. **Settings**, **Deployment Protection**: check it is set to **Standard Protection** (https://vercel.com/docs/deployment-protection). Previews then need a Vercel login and the production address is public. That matches the decision "public link, code on every credit-spending route".

**E. Rate-limit rule, Log mode (do this in both projects; Hobby allows one rule each)**
22. Open the project, then **Firewall** in the sidebar, **Configure**, **+ New Rule**.
23. Name: `api-rate-limit`. Under **If**, choose **Request Path** and an operator that matches the start of the path (the docs example uses "Equals"; if there is a "Starts with" or similar option, use it with `/api`).
24. **Then**: **Rate Limit**. Strategy **Fixed Window**. Time window **60 s**, request limit **60**, key **IP**. Action **Log**.
25. **Save Rule**, then **Review Changes**, then **Publish**. Source: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting.
26. After a few days of use, open **Firewall** and look at the rule's traffic. If normal use never hits the limit, edit the rule and change the action from Log to **Too Many Requests (429)**. This step is documented only. It was not built or tested. Counters are per region, so the number is approximate.

**F. Preview tests, cheapest first (stop at the first failure)**
Use PowerShell. Replace `FRONT` with the frontend address and `BACK` with the backend address. `$code` is your access code, typed into the shell only for these tests.
27. **Site loads.** Open the frontend production address. Refresh on `#/setup`; you should stay on Setup. Open `https://FRONT/lab`; the normal landing page should show (or Vercel's 404), never a lab page.
28. **API reachable through the rewrite.** `curl.exe -i https://FRONT/api/health` should give 200 and `accessCodeRequired:true`. If you get 404 or a Vercel error, the rewrite destination in `frontend/vercel.json` is wrong.
29. **The code is enforced.** `curl.exe -i https://FRONT/api/preflight` must give **401** with `access_code_required`. With the right code: `curl.exe -i -H "x-demo-code: $code" https://FRONT/api/preflight` must give 200.
30. **Fixture run, no credits.** In the app, open **Dev / Lab**, switch **Fixture mode** on, then run Silent mode and Live coaching mode to the report with the Sample Deck. No code prompt should appear.
31. **The 4.5 MB limit and the rewrite.** Make a 5 MB dummy file and send it. Send it **without** the access code. If Vercel refuses it at the limit you get 413. If Vercel ever let it through, the backend would answer 401 and still spend nothing:
    `$f = [IO.File]::Create("$env:TEMP\big.webm"); $f.SetLength(5000000); $f.Close()`
    `curl.exe -i -X POST -F "audio=@$env:TEMP\big.webm;type=audio/webm" https://BACK/api/transcribe`
    Expect **413** `FUNCTION_PAYLOAD_TOO_LARGE`. Repeat against `https://FRONT/api/transcribe`. Both should be 413. This also shows whether the rewrite passes large bodies. Do **not** send smaller dummy files while real keys are set.
32. **No secrets in the bundle.** Open the frontend site, press F12, **Sources**, search all files (Ctrl+Shift+F) for the first 6 characters of each key and for the access code. There must be no match. (The names `ELEVENLABS_API_KEY` and similar do appear as labels in the Dev drawer; that is expected, they are not values.)
33. **Code prompt in the browser.** Switch Fixture mode **off** and click Start recording. The access dialog must appear before the microphone permission prompt. A wrong code must be refused, the right one accepted.
34. **Real calls, with the owner's approval and low-limit keys.** In this order, stop on any failure: (a) one 30-second Silent recording and its transcription, and read the transcript to judge the quality at 24 kbps; (b) one short Q&A; (c) one report; (d) one short Live coaching run. Watch the credit balance before and after.
35. **Time and size.** Record one full-length talk (or at least 10 minutes) and read the "recording is N KB" text if it fails. Confirm it is under 4.4 MB and that transcription finishes inside 300 s.
36. **Logs.** **Project**, **Logs**, open the runtime logs of both projects. They must hold no transcript, no slide text, no key and no access code.
37. **Rollback.** If anything is wrong, open the project's **Deployments**, choose an earlier deployment and use **Instant Rollback** (https://vercel.com/docs/instant-rollback). To stop all spending at once, delete `DEMO_ACCESS_CODE` and redeploy the backend: it then answers 503 to every credit route.

### What cannot be verified without a real deployment

- That the backend builds on Vercel with this TypeScript setup (`NodeNext` imports written `./x.js`, the JSON imports with `with { type: "json" }`).
- That `src/index.ts` is picked up as the Express entry, and how `maxDuration` is keyed for it (not needed on Hobby).
- That `VERCEL` is set at runtime in this project, and whether `NODE_ENV` is `production`. Both feed the fail-closed rule. The access code itself works without them.
- That the frontend project's rewrite reaches the backend project, and that a body over 4.5 MB through the rewrite ends in a 413 and not something else.
- That ElevenLabs accepts a browser WebSocket from the Vercel address (agent session and Scribe Realtime), including any allowed-origin setting on the agent.
- Microphone permission and the `AudioWorklet` on the Vercel address (it is HTTPS, so it should work).
- Cold-start delay, and the real behaviour of the Log-mode rule.
- Scribe accuracy at 24 kbps and the real size of human speech (see "Recording size").
- Hobby plan terms for a public demo (not read).

What was verified locally (no deployment, no live calls): type-check, lint, unit tests and both builds for the frontend and backend; the backend started from an empty folder; every route in the access table answered 401 without or with a wrong code and passed the gate with the right one; the fixture report route needs no code; the browser flow in fixture mode for both Silent and Live coaching reached the report without a code; in a normal build the access dialog appeared before the recorder started, a wrong code was refused, the recorder asked for 24 kbps, the size warning, the over-limit message and the pre-upload check worked, and the code was not stored anywhere; `/lab` and `/coach-lab` showed the normal app; the production bundle holds no lab code and no key values.
