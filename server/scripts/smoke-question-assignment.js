import "dotenv/config.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { ClassroomPost } from "../src/models/ClassroomPost.js";
import { AssignmentCompletion } from "../src/models/AssignmentCompletion.js";
import { AssignmentAttempt } from "../src/models/AssignmentAttempt.js";
import { parseQuestionCsv } from "../../src/questionCsv.js";
import { readFile } from "node:fs/promises";

const base = process.env.SMOKE_BASE_URL || "http://127.0.0.1:4000";
const call = async (path, cookie, method = "GET", body) => {
  const response = await fetch(`${base}${path}`, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
  return { response, data: await response.json().catch(() => null) };
};
async function signin(email, password) {
  const response = await fetch(`${base}/api/auth/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  return { cookie: response.headers.get("set-cookie")?.split(";")[0], user: await response.json() };
}

let teacher, student, postId;
try {
  teacher = await signin(process.env.DEMO_TEACHER_EMAIL, process.env.DEMO_TEACHER_PASSWORD);
  student = await signin(process.env.DEMO_STUDENT_EMAIL, process.env.DEMO_STUDENT_PASSWORD);
  const questions = parseQuestionCsv(await readFile(new URL("../../public/demo-questions.csv", import.meta.url), "utf8")).slice(0, 2);
  const title = `Assignment smoke ${randomUUID()}`;
  const published = await call("/api/teacher/posts", teacher.cookie, "POST", { kind: "assignment", title, body: "Answer both example questions.", topic: "all", questions });
  assert.equal(published.response.status, 201, JSON.stringify(published.data));
  postId = published.data.post.postId;
  const publicList = await call("/api/classroom");
  const publicPost = publicList.data.posts.find((post) => post.postId === postId);
  assert.equal(publicPost.questionCount, 2);
  assert.equal(publicPost.questions, undefined);
  const opened = await call(`/api/student/assignments/${postId}`, student.cookie);
  assert.equal(opened.response.status, 200);
  assert.equal(opened.data.assignment.questionCount, 2);
  assert.equal(opened.data.attempt, null);
  const started = await call(`/api/student/assignments/${postId}/start`, student.cookie, "POST");
  assert.equal(started.response.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.attempt.index, 0);
  assert.equal(started.data.attempt.question.timeLimitSeconds, 30);
  assert.equal(started.data.attempt.question.answer, undefined);
  const answered = await call(`/api/student/assignments/${postId}/answer`, student.cookie, "POST", { questionId: started.data.attempt.question.questionId, selected: 0 });
  assert.equal(answered.response.status, 200);
  assert.equal(answered.data.attempt.index, 1);
  assert.equal(answered.data.attempt.question.timeLimitSeconds, 45);
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME });
  await AssignmentAttempt.updateOne({ postId, userId: student.user.user.userId }, { $set: { deadlineAt: new Date(Date.now() - 1000) } });
  const expired = await call(`/api/student/assignments/${postId}`, student.cookie);
  assert.equal(expired.response.status, 200);
  assert.equal(expired.data.results.score, 1);
  assert.equal(expired.data.results.items[1].selected, null);
  assert.equal((await call(`/api/student/assignments/${postId}`, student.cookie)).data.results.total, 2);
  assert.equal((await call(`/api/student/completions/${postId}`, student.cookie, "PUT", { completed: false })).response.status, 400);
  console.log("Timed CSV assignment, one-question responses, expiry, result persistence, and answer protection passed.");
} finally {
  if (postId && process.env.MONGODB_URI) {
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME });
    await AssignmentCompletion.deleteOne({ postId, userId: student?.user?.user?.userId });
    await AssignmentAttempt.deleteOne({ postId, userId: student?.user?.user?.userId });
    await ClassroomPost.deleteOne({ postId });
    await mongoose.disconnect();
  }
  if (teacher?.cookie) await call("/api/auth/signout", teacher.cookie, "POST").catch(() => {});
  if (student?.cookie) await call("/api/auth/signout", student.cookie, "POST").catch(() => {});
}
