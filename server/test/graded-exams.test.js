import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import gradedExamsRouter, { publicAttempt, publicExam, requireExamOrigin, validExamInput } from "../src/routes/gradedExams.js";

const exam = {
  examId: "exam-1", title: "Environmental Science", instructions: "Closed book",
  opensAt: new Date("2030-01-01T10:00:00Z"), closesAt: new Date("2030-01-01T11:00:00Z"),
  durationSeconds: 3600, campusNetworkRequired: true,
  questions: [{ questionId: "q-1", prompt: "Which bin is appropriate?", options: ["A", "B"], answer: 1, marks: 2, explanation: "Secret" }],
};

test("student exam and attempt payloads never include answers or explanations", () => {
  const attempt = { status: "active", startedAt: new Date(), deadlineAt: new Date(), index: 0, answers: [] };
  const result = { exam: publicExam(exam), attempt: publicAttempt(exam, attempt) };
  assert.equal(result.attempt.question.prompt, exam.questions[0].prompt);
  assert.equal(JSON.stringify(result).includes('"answer"'), false);
  assert.equal(JSON.stringify(result).includes('"explanation"'), false);
  assert.equal(JSON.stringify(result).includes("Secret"), false);
  assert.equal("score" in result.attempt, false);
  const released = publicAttempt({ ...exam, releasedAt: new Date() }, { ...attempt, status: "submitted", index: 1, answers: [1], score: 2, total: 2 });
  assert.equal(released.score, 2);
  assert.equal("question" in released, false);
});

test("graded exam publication requires campus restriction and a valid roster", () => {
  const input = {
    title: "Environmental Science", instructions: "Closed book", opensAt: "2030-01-01T10:00:00Z", closesAt: "2030-01-01T11:00:00Z",
    durationSeconds: 3600, campusNetworkRequired: true, rosterUserIds: ["123e4567-e89b-42d3-a456-426614174000"],
    questions: [{ prompt: "Which option is correct?", options: ["First", "Second"], answer: 1, marks: 2 }],
  };
  assert.equal(validExamInput(input), true);
  assert.equal(validExamInput({ ...input, campusNetworkRequired: false }), false);
  assert.equal(validExamInput({ ...input, rosterUserIds: [] }), false);
  assert.equal(validExamInput({ ...input, questions: [{ ...input.questions[0], answer: 2 }] }), false);
});

test("graded exams fail closed without persistent storage", async (t) => {
  const app = express();
  app.use("/api/graded-exams", gradedExamsRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/graded-exams/mine`);
  assert.equal(response.status, 503);
});

test("exam writes reject missing and foreign browser origins", async (t) => {
  const prior = process.env.CLIENT_ORIGIN;
  process.env.CLIENT_ORIGIN = "https://exams.example.edu";
  t.after(() => { if (prior === undefined) delete process.env.CLIENT_ORIGIN; else process.env.CLIENT_ORIGIN = prior; });
  const app = express();
  app.post("/write", requireExamOrigin, (_req, res) => res.json({ ok: true }));
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/write`;
  assert.equal((await fetch(url, { method: "POST" })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { Origin: "https://other.example.edu" } })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { Origin: "https://exams.example.edu" } })).status, 200);
});
