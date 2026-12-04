import express from "express";
import { ACCESS_HEADER, checkAccess, demoAccessCode, isDeployed, requireDemoAccess } from "./access.js";
import { PORT, elevenLabsAgentId, elevenLabsKey, geminiConfigured, geminiThinkingLevel } from "./config.js";
import { errorHandler } from "./errors.js";
import { agentRouter } from "./routes/agent.js";
import { coachRouter } from "./routes/coach.js";
import { evaluateRouter } from "./routes/evaluate.js";
import { preflightRouter } from "./routes/preflight.js";
import { transcribeRouter } from "./routes/transcribe.js";

// A bad GEMINI_THINKING_LEVEL is ignored. Say so once at start-up (the message never repeats the value).
const thinkingWarning = geminiThinkingLevel().warning;
if (thinkingWarning) console.warn(thinkingWarning);

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

// Nothing under /api may be cached by a browser or a CDN: responses carry tokens, transcripts and reports.
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

/**
 * The only open route. It says the backend is up and whether an access code is needed, which the page must know in order to ask for it.
 * Which keys are configured is shown only to a caller who passes the access check (or when no code is set, as in local development).
 */
app.get("/api/health", (req, res) => {
  const configuredCode = demoAccessCode();
  const trusted = checkAccess(req.header(ACCESS_HEADER), configuredCode, isDeployed()).allowed;
  res.json({
    status: "ok",
    accessCodeRequired: Boolean(configuredCode) || isDeployed(),
    ...(trusted
      ? { configured: { elevenLabsKey: Boolean(elevenLabsKey()), elevenLabsAgentId: Boolean(elevenLabsAgentId()), geminiKey: geminiConfigured() } }
      : {}),
  });
});

// Every other /api route needs the demo access code when DEMO_ACCESS_CODE is set (see access.ts).
app.use("/api", requireDemoAccess);

app.use("/api", transcribeRouter);
app.use("/api", agentRouter);
app.use("/api", coachRouter);
app.use("/api", evaluateRouter);
app.use("/api", preflightRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Unknown API route." } });
});

app.use(errorHandler);

// Vercel runs the exported app as a function (https://vercel.com/docs/frameworks/backend/express). Locally, listen on PORT.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`StageReady backend listening on http://localhost:${PORT}`);
  });
}

export default app;
