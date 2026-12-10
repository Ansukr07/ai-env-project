import { createCampusClass, joinCampusClass } from "../src/services/classRepository.js";
import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { createUser } from "../src/services/authRepository.js";
import { answersRevealed, emptySummary, normalizeIntegrity, pastDue, recordIntegrityEvents, resetRateLimits, takeRateLimit } from "../src/services/assignmentIntegrity.js";
import { noStore } from "../src/middleware/noStore.js";
import teacherRouter from "../src/routes/teacher.js";
import studentRouter from "../src/routes/student.js";
import { clockSkewMs, remainingSeconds } from "../../src/assignmentTime.js";

const question = {
  category: "waste",
  difficulty: 1,
  prompt: "Which campus bin is meant for clean paper?",
  options: ["Trash", "Recycling", "Compost"],
  answer: 1,
  explanation: "Clean paper is accepted in campus recycling when it is dry.",
};

test("remaining time follows serverNow skew", () => {
  const clientNow = Date.parse("2026-12-09T04:42:00.000Z");
  const serverNow = "2026-12-09T04:42:05.000Z";
  const skew = clockSkewMs(serverNow, clientNow);
  assert.equal(skew, 5000);
  const deadline = "2026-12-09T04:43:00.000Z";
  assert.equal(remainingSeconds(deadline, skew, clientNow), 55);
  assert.equal(remainingSeconds(deadline, skew, clientNow + 55000), 0);
});

test("integrity score ignores short focus loss and reveal gate follows policy", () => {
  const recorded = recordIntegrityEvents([], [
    { code: "copy_attempt" },
    { code: "focus_lost", meta: { hiddenMs: 100 } },
    { code: "focus_lost", meta: { hiddenMs: 2000 } },
  ], { maxWarnings: 3 });
  assert.equal(recorded.summary.copyAttemptCount, 1);
  assert.equal(recorded.summary.focusLossCount, 1);
  assert.equal(recorded.summary.score, 91);
  assert.equal(recorded.summary.warningCount, 2);
  const covered = recordIntegrityEvents([], [{ code: "camera_covered" }, { code: "screenshot_attempt" }], { maxWarnings: 5 });
  assert.equal(covered.summary.cameraCoveredCount, 1);
  assert.equal(covered.summary.captureAttemptCount, 1);
  assert.equal(covered.summary.warningCount, 2);
  assert.deepEqual(normalizeIntegrity(undefined).mode, "learning");
  assert.equal(normalizeIntegrity({ mode: "nope" }), null);
  assert.equal(answersRevealed({ integrity: { mode: "learning", revealAnswers: "immediate" } }), true);
  assert.equal(answersRevealed({ dueAt: "2099-01-01T00:00:00.000Z", integrity: { mode: "secure", revealAnswers: "after_due" } }, new Date("2026-01-01T00:00:00.000Z")), false);
  assert.equal(answersRevealed({ dueAt: "2020-01-01T00:00:00.000Z", integrity: { mode: "secure", revealAnswers: "after_due" } }, new Date("2026-01-01T00:00:00.000Z")), true);
  assert.equal(pastDue(new Date("2000-01-01T00:00:00.000Z"), Date.parse("2026-01-01T00:00:00.000Z")), true);
  assert.equal(emptySummary().score, 100);
  resetRateLimits();
  for (let index = 0; index < 60; index += 1) assert.equal(takeRateLimit("integrity-unit", 60, 60_000, 1_000).limited, false);
  assert.equal(takeRateLimit("integrity-unit", 60, 60_000, 1_000).limited, true);
});

test("assignment due date, reveal gate, and teacher-only submissions", async (t) => {
  const teacher = await createUser({ name: "Owner Teacher", email: `owner-${Date.now()}@example.edu`, password: "teacher-pass-1", role: "teacher" });
  const other = await createUser({ name: "Other Teacher", email: `other-${Date.now()}@example.edu`, password: "teacher-pass-1", role: "teacher" });
  const student = await createUser({ name: "Quiz Student", email: `student-${Date.now()}@example.edu`, password: "student-pass-1", role: "student" });
  let current = teacher;
  const app = express();
  app.use(express.json());
  app.use("/api", noStore);
  app.use((req, _res, next) => { req.user = current; next(); });
  app.use("/api/teacher", teacherRouter);
  app.use("/api/student", studentRouter);
  app.use((error, _req, res, _next) => { res.status(500).json({ error: error.message }); });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const classroom = await createCampusClass(teacher.userId, "Integrity test class");
  await joinCampusClass(student.userId, classroom.joinCode);
  const publish = (body) => fetch(`${base}/api/teacher/posts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, classId: classroom.classId }) }).then(async (response) => ({ response, data: await response.json() }));

  current = teacher;
  const expired = await publish({ kind: "assignment", title: "Past due sorting", body: "Answer the question before the due date.", topic: "waste", dueAt: "2000-01-01", questions: [question] });
  assert.equal(expired.response.status, 201, JSON.stringify(expired.data));
  current = student;
  const blocked = await fetch(`${base}/api/student/assignments/${expired.data.post.postId}/start`, { method: "POST" });
  assert.equal(blocked.status, 403);
  assert.match(blocked.headers.get("cache-control") || "", /no-store/);

  current = teacher;
  const secure = await publish({
    kind: "assignment",
    title: "Secure sorting",
    body: "Answer the question without leaving the page.",
    topic: "waste",
    dueAt: "2099-12-31",
    integrity: { mode: "secure", revealAnswers: "after_due", requireFullscreen: false },
    questions: [question],
  });
  assert.equal(secure.response.status, 201, JSON.stringify(secure.data));
  assert.equal(secure.data.post.integrity.mode, "secure");
  assert.equal(secure.data.post.integrity.revealAnswers, "after_due");
  const postId = secure.data.post.postId;

  current = student;
  const started = await fetch(`${base}/api/student/assignments/${postId}/start`, { method: "POST" });
  const startedBody = await started.json();
  assert.equal(started.status, 201, JSON.stringify(startedBody));
  assert.equal(typeof startedBody.serverNow, "string");
  assert.equal(startedBody.attempt.question.answer, undefined);
  assert.equal(startedBody.attempt.integritySummary.score, 100);
  const noted = await fetch(`${base}/api/student/assignments/${postId}/integrity`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ events: [{ code: "fullscreen_denied", meta: { reason: "denied" } }, { code: "copy_attempt" }] }),
  });
  const notedBody = await noted.json();
  assert.equal(noted.status, 200, JSON.stringify(notedBody));
  assert.equal(notedBody.integritySummary.warningCount, 2);
  assert.equal(notedBody.action, "warn");
  const answered = await fetch(`${base}/api/student/assignments/${postId}/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ questionId: startedBody.attempt.question.questionId, selected: 1, submit: true }),
  });
  const answeredBody = await answered.json();
  assert.equal(answered.status, 200, JSON.stringify(answeredBody));
  assert.equal(answeredBody.results.revealed, false);
  assert.equal(answeredBody.results.score, 1);
  assert.equal(answeredBody.results.items[0].correct, undefined);
  assert.equal(answeredBody.results.items[0].explanation, undefined);
  assert.match(answered.headers.get("cache-control") || "", /no-store/);

  current = teacher;
  const submissions = await fetch(`${base}/api/teacher/posts/${postId}/submissions`).then(async (response) => ({ response, data: await response.json() }));
  assert.equal(submissions.response.status, 200);
  assert.equal(submissions.data.submissions[0].name, "Quiz Student");
  assert.equal(submissions.data.submissions[0].email, student.email);
  assert.equal(submissions.data.submissions[0].score, 1);
  assert.equal(submissions.data.submissions[0].total, 1);
  assert.ok(submissions.data.submissions[0].completedAt);
  assert.equal(submissions.data.submissions[0].items[0].correct, 1);
  assert.equal(submissions.data.submissions[0].items[0].explanation, question.explanation);
  const integrity = await fetch(`${base}/api/teacher/posts/${postId}/integrity`).then((response) => response.json());
  assert.equal(integrity.attempts[0].integritySummary.warningCount, 2);
  assert.ok(integrity.attempts[0].events.some((event) => event.code === "copy_attempt"));

  current = other;
  const hidden = await fetch(`${base}/api/teacher/posts/${postId}/submissions`);
  assert.equal(hidden.status, 404);
  const hiddenIntegrity = await fetch(`${base}/api/teacher/posts/${postId}/integrity`);
  assert.equal(hiddenIntegrity.status, 404);

  current = null;
  const unsigned = await fetch(`${base}/api/student/assignments/${postId}/integrity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events: [{ code: "copy_attempt" }] }) });
  assert.equal(unsigned.status, 401);

  current = teacher;
  const learning = await publish({ kind: "assignment", title: "Learning sorting", body: "Answer with the usual explanations.", topic: "waste", questions: [question] });
  assert.equal(learning.data.post.integrity.mode, "learning");
  current = student;
  const learningId = learning.data.post.postId;
  const learningStart = await fetch(`${base}/api/student/assignments/${learningId}/start`, { method: "POST" }).then((response) => response.json());
  const learningAnswer = await fetch(`${base}/api/student/assignments/${learningId}/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ questionId: learningStart.attempt.question.questionId, selected: 0 }),
  }).then((response) => response.json());
  assert.equal(learningAnswer.results.revealed, true);
  assert.equal(learningAnswer.results.items[0].correct, 1);
  assert.equal(learningAnswer.results.items[0].explanation, question.explanation);
});
