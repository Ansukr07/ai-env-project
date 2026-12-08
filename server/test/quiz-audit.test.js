import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import quizRouter from "../src/routes/quiz.js";
import { getSession } from "../src/services/sessionRepository.js";

test("answers retain the exact question and adaptive policy versions used", async (t) => {
  const app = express();
  app.use(express.json());
  const userId = randomUUID();
  app.use((req, _res, next) => { req.user = { userId, role: "student" }; next(); });
  app.use("/api/quiz", quizRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/quiz`;
  const started = await fetch(`${base}/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((response) => response.json());
  assert.match(started.question.questionVersion, /^[0-9a-f]{16}$/);
  const answered = await fetch(`${base}/${started.sessionId}/answer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionId: started.question.id, selected: 0 }) });
  assert.equal(answered.status, 200);
  const session = await getSession(started.sessionId);
  assert.equal(session.responses[0].questionVersion, started.question.questionVersion);
  assert.equal(session.responses[0].policyVersion, "adaptive-v4");
  assert.equal(session.questionSnapshots[started.question.id].questionVersion, started.question.questionVersion);
});
