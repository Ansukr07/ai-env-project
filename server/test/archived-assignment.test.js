import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import studentRouter from "../src/routes/student.js";
import { archiveClassroomPost, createClassroomPost } from "../src/services/classroomRepository.js";

test("archiving a question assignment preserves an existing attempt and its result", async (t) => {
  const postId = randomUUID();
  const userId = randomUUID();
  const questionId = randomUUID();
  await createClassroomPost({ postId, ownerId: randomUUID(), kind: "assignment", title: "Waste practice", body: "Choose the best answer.", teacher: "Teacher", topic: "waste", questions: [{ questionId, category: "waste", difficulty: 1, prompt: "Where should this item go?", options: ["Bin A", "Bin B", "Bin C"], answer: 0, explanation: "Follow the current label.", timeLimitSeconds: 60 }] });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { userId: req.get("x-test-user") || userId, role: "student" }; next(); });
  app.use("/api/student", studentRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/student`;

  const started = await fetch(`${base}/assignments/${postId}/start`, { method: "POST" });
  assert.equal(started.status, 201);
  await archiveClassroomPost(postId);

  const otherStudent = await fetch(`${base}/assignments/${postId}`, { headers: { "x-test-user": randomUUID() } });
  assert.equal(otherStudent.status, 404);
  const newStart = await fetch(`${base}/assignments/${postId}/start`, { method: "POST" });
  assert.equal(newStart.status, 404);
  const resumed = await fetch(`${base}/assignments/${postId}`);
  assert.equal(resumed.status, 200);
  assert.equal((await resumed.json()).attempt.question.questionId, questionId);
  const activeHistory = await fetch(`${base}/completions`).then((response) => response.json());
  assert.equal(activeHistory.activeAttempts.find((item) => item.postId === postId)?.title, "Waste practice");
  const otherHistory = await fetch(`${base}/completions`, { headers: { "x-test-user": randomUUID() } }).then((response) => response.json());
  assert.equal(otherHistory.activeAttempts.length, 0);

  const answered = await fetch(`${base}/assignments/${postId}/answer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionId, selected: 0 }) });
  assert.equal(answered.status, 200);
  assert.equal((await answered.json()).results.score, 1);
  const history = await fetch(`${base}/completions`).then((response) => response.json());
  assert.equal(history.results.find((item) => item.postId === postId)?.status, "archived");
  assert.equal(history.results.find((item) => item.postId === postId)?.title, "Waste practice");
});
