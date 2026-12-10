import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import express from "express";
import test from "node:test";
import { noStore } from "../src/middleware/noStore.js";
import quizRouter from "../src/routes/quiz.js";

delete process.env.MONGODB_URI;

test("API entry wires Cache-Control no-store for /api", () => {
  const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(source, /app\.use\("\/api", noStore\)/);
});

test("quiz start, resume, and answer responses are no-store", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/api", noStore);
  app.use((req, _res, next) => { req.user = { userId: "cache-student", role: "student" }; next(); });
  app.use("/api/quiz", quizRouter);
  app.use((error, _req, res, _next) => { res.status(500).json({ error: error.message }); });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/quiz`;
  const started = await fetch(`${base}/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(started.status, 201);
  assert.match(started.headers.get("cache-control") || "", /no-store/);
  const startedBody = await started.json();
  const resumed = await fetch(`${base}/${startedBody.sessionId}/resume`);
  assert.equal(resumed.status, 200);
  assert.match(resumed.headers.get("cache-control") || "", /no-store/);
  const answered = await fetch(`${base}/${startedBody.sessionId}/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ questionId: startedBody.question.id, selected: 0 }),
  });
  assert.equal(answered.status, 200);
  assert.match(answered.headers.get("cache-control") || "", /no-store/);
});
