import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import quizRouter from "../src/routes/quiz.js";
import { getSession } from "../src/services/sessionRepository.js";

test("student API completes balanced pre, adaptive, and matched post forms end to end", async (t) => {
  const app = express();
  app.use(express.json());
  const userId = randomUUID();
  app.use((req, _res, next) => { req.user = { userId, role: "student" }; next(); });
  app.use("/api/quiz", quizRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/quiz`;
  const current = await fetch(`${base}/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((response) => response.json());
  const sessionId = current.sessionId;
  const seen = { baseline: [], learning: [], post: [] };
  let phase = current.phase;
  let question = current.question;
  let result;
  for (let answerIndex = 0; answerIndex < current.total; answerIndex += 1) {
    seen[phase].push(question);
    const response = await fetch(`${base}/${sessionId}/answer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionId: question.id, selected: 0 }) });
    assert.equal(response.status, 200);
    result = await response.json();
    if (result.phase === "complete") break;
    phase = result.phase;
    question = result.question;
  }
  assert.equal(seen.baseline.length, 15);
  assert.equal(seen.learning.length, 5);
  assert.ok(seen.learning.every((item) => item.id.includes("-practice-")));
  assert.equal(seen.post.length, 15);
  for (const form of ["baseline", "post"]) {
    const counts = new Map();
    seen[form].forEach((item) => counts.set(item.category, (counts.get(item.category) ?? 0) + 1));
    assert.deepEqual([...counts.values()].sort(), [3, 3, 3, 3, 3]);
  }
  assert.equal(new Set(seen.baseline.map((item) => item.id)).size, 15);
  assert.equal(new Set(seen.post.map((item) => item.id)).size, 15);
  assert.equal(new Set([...seen.baseline, ...seen.post].map((item) => item.id)).size, 30);
  assert.ok(result.results.categories.every((item) => item.baselineAnswered === 3));
  const saved = await getSession(sessionId);
  assert.equal(saved.responses.length, 35);
  assert.equal(saved.phase, "complete");
});
