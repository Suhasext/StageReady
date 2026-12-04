import express from "express";
import { PORT, elevenLabsAgentId, elevenLabsKey, geminiConfigured } from "./config.js";
import { errorHandler } from "./errors.js";
import { agentRouter } from "./routes/agent.js";
import { coachRouter } from "./routes/coach.js";
import { evaluateRouter } from "./routes/evaluate.js";
import { preflightRouter } from "./routes/preflight.js";
import { transcribeRouter } from "./routes/transcribe.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    configured: {
      elevenLabsKey: Boolean(elevenLabsKey()),
      elevenLabsAgentId: Boolean(elevenLabsAgentId()),
      geminiKey: geminiConfigured(),
    },
  });
});

app.use("/api", transcribeRouter);
app.use("/api", agentRouter);
app.use("/api", coachRouter);
app.use("/api", evaluateRouter);
app.use("/api", preflightRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Unknown API route." } });
});

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`StageReady backend listening on http://localhost:${PORT}`);
});
