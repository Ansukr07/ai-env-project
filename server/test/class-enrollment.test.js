import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import teacherRouter from "../src/routes/teacher.js";
import studentRouter from "../src/routes/student.js";
import classroomRouter from "../src/routes/classroom.js";
import { teacherQuestionsForPractice } from "../src/services/teacherQuestionRepository.js";
import { createUser } from "../src/services/authRepository.js";

test("class posts and assignments are visible only after enrollment", async (t) => {
  const teacherId = randomUUID();
  const studentId = (await createUser({ name: "Student One", email: `${randomUUID()}@example.edu`, role: "student", password: "long-test-password" })).userId;
  const otherStudentId = (await createUser({ name: "Student Two", email: `${randomUUID()}@example.edu`, role: "student", password: "long-test-password" })).userId;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.get("x-test-role") || "student";
    req.user = { userId: req.get("x-test-user") || (role === "teacher" ? teacherId : studentId), role, name: "Instructor" };
    next();
  });
  app.use("/api/teacher", teacherRouter);
  app.use("/api/student", studentRouter);
  app.use("/api/classroom", classroomRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const teacherHeaders = { "Content-Type": "application/json", "x-test-role": "teacher" };
  const studentHeaders = { "Content-Type": "application/json" };

  const created = await fetch(`${base}/teacher/classes`, { method: "POST", headers: teacherHeaders, body: JSON.stringify({ name: "Year One" }) });
  assert.equal(created.status, 201);
  const classroom = (await created.json()).classroom;
  const unauthorizedTeacherPost = await fetch(`${base}/teacher/posts`, { method: "POST", headers: { ...teacherHeaders, "x-test-user": randomUUID() }, body: JSON.stringify({ classId: classroom.classId, kind: "announcement", title: "Wrong class", body: "Should be rejected.", topic: "all" }) });
  assert.equal(unauthorizedTeacherPost.status, 400);
  const published = await fetch(`${base}/teacher/posts`, { method: "POST", headers: teacherHeaders, body: JSON.stringify({ classId: classroom.classId, kind: "assignment", title: "Waste sorting", body: "Choose the best answer.", topic: "waste", questions: [{ category: "waste", difficulty: 1, prompt: "Where does this item belong?", options: ["Bin A", "Bin B", "Bin C"], answer: 0, explanation: "Use the posted campus label." }] }) });
  assert.equal(published.status, 201);
  const postId = (await published.json()).post.postId;
  const authored = await fetch(`${base}/teacher/questions`, { method: "POST", headers: teacherHeaders, body: JSON.stringify({ classId: classroom.classId, category: "waste", difficulty: 1, prompt: "How should a student sort this item?", options: ["Bin A", "Bin B", "Bin C"], answer: 0, explanation: "Follow the posted bin labels." }) });
  assert.equal(authored.status, 201);
  const authoredId = (await authored.json()).questions[0].questionId;
  assert.equal((await teacherQuestionsForPractice([])).some((item) => item.id === authoredId), false);
  assert.equal((await teacherQuestionsForPractice([classroom.classId])).some((item) => item.id === authoredId), true);

  const before = await fetch(`${base}/classroom`, { headers: studentHeaders }).then((response) => response.json());
  assert.equal(before.posts.some((post) => post.postId === postId), false);
  assert.equal((await fetch(`${base}/student/assignments/${postId}`, { headers: studentHeaders })).status, 404);
  assert.equal((await fetch(`${base}/student/assignments/${postId}/start`, { method: "POST", headers: studentHeaders })).status, 404);

  const joined = await fetch(`${base}/student/classes/join`, { method: "POST", headers: studentHeaders, body: JSON.stringify({ joinCode: classroom.joinCode.toLowerCase() }) });
  assert.equal(joined.status, 200);
  assert.equal("joinCode" in (await joined.json()).classroom, false);
  const after = await fetch(`${base}/classroom`, { headers: studentHeaders }).then((response) => response.json());
  assert.equal(after.posts.some((post) => post.postId === postId), true);
  assert.equal((await fetch(`${base}/student/assignments/${postId}/start`, { method: "POST", headers: studentHeaders })).status, 201);

  const reused = await fetch(`${base}/teacher/posts`, { method: "POST", headers: teacherHeaders, body: JSON.stringify({ classId: classroom.classId, kind: "assignment", title: "Saved question snapshot", body: "Answer the saved question.", topic: "waste", questions: [{ sourceQuestionId: authoredId, category: "waste", difficulty: 1, prompt: "How should a student sort this item?", options: ["Bin A", "Bin B", "Bin C"], answer: 0, explanation: "Follow the posted bin labels." }] }) });
  assert.equal(reused.status, 201);
  const reusedPost = (await reused.json()).post;
  assert.notEqual(reusedPost.questions[0].questionId, authoredId);
  assert.equal((await fetch(`${base}/teacher/questions/${authoredId}/archive`, { method: "POST", headers: teacherHeaders })).status, 200);
  const savedStart = await fetch(`${base}/student/assignments/${reusedPost.postId}/start`, { method: "POST", headers: studentHeaders });
  assert.equal(savedStart.status, 201);
  assert.equal((await savedStart.json()).attempt.question.questionId, reusedPost.questions[0].questionId);

  const otherHeaders = { ...studentHeaders, "x-test-user": otherStudentId };
  assert.equal((await fetch(`${base}/classroom`, { headers: otherHeaders }).then((response) => response.json())).posts.some((post) => post.postId === postId), false);
  assert.equal((await fetch(`${base}/student/assignments/${postId}`, { headers: otherHeaders })).status, 404);

  const rotated = await fetch(`${base}/teacher/classes/${classroom.classId}/rotate-code`, { method: "POST", headers: teacherHeaders });
  assert.equal(rotated.status, 200);
  assert.equal((await fetch(`${base}/teacher/classes/${classroom.classId}/rotate-code`, { method: "POST", headers: { ...teacherHeaders, "x-test-user": randomUUID() } })).status, 404);
  const newCode = (await rotated.json()).classroom.joinCode;
  assert.notEqual(newCode, classroom.joinCode);
  assert.equal((await fetch(`${base}/student/classes/join`, { method: "POST", headers: otherHeaders, body: JSON.stringify({ joinCode: classroom.joinCode }) })).status, 404);
  assert.equal((await fetch(`${base}/student/assignments/${postId}`, { headers: studentHeaders })).status, 200);
  assert.equal((await fetch(`${base}/student/classes/join`, { method: "POST", headers: otherHeaders, body: JSON.stringify({ joinCode: newCode }) })).status, 200);
  const roster = await fetch(`${base}/teacher/classes/${classroom.classId}/members`, { headers: teacherHeaders }).then((response) => response.json());
  assert.deepEqual(roster.members.map((member) => member.name).sort(), ["Student One", "Student Two"]);
  assert.equal("email" in roster.members[0], false);
  assert.equal((await fetch(`${base}/teacher/classes/${classroom.classId}/members`, { headers: { ...teacherHeaders, "x-test-user": randomUUID() } })).status, 404);
  assert.equal((await fetch(`${base}/teacher/classes/${classroom.classId}/members/${otherStudentId}`, { method: "DELETE", headers: { ...teacherHeaders, "x-test-user": randomUUID() } })).status, 404);
  assert.equal((await fetch(`${base}/teacher/classes/${classroom.classId}/members/${otherStudentId}`, { method: "DELETE", headers: teacherHeaders })).status, 204);
  assert.equal((await fetch(`${base}/student/assignments/${postId}`, { headers: otherHeaders })).status, 404);


  assert.equal((await fetch(`${base}/student/assignments/${postId}`, { headers: otherHeaders })).status, 404);
  assert.equal((await fetch(`${base}/classroom`, { headers: otherHeaders }).then((response) => response.json())).posts.some((post) => post.postId === postId), false);
  assert.equal((await fetch(`${base}/student/classes/join`, { method: "POST", headers: otherHeaders, body: JSON.stringify({ joinCode: newCode }) })).status, 200);
});
