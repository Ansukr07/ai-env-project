import "dotenv/config.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { teacherQuestionsForPractice } from "../src/services/teacherQuestionRepository.js";
import { AuthSession } from "../src/models/AuthSession.js";
import { AssignmentCompletion } from "../src/models/AssignmentCompletion.js";
import { ClassroomPost } from "../src/models/ClassroomPost.js";
import { CampusClass } from "../src/models/CampusClass.js";
import { ClassEnrollment } from "../src/models/ClassEnrollment.js";
import { TeacherQuestion } from "../src/models/TeacherQuestion.js";
import { User } from "../src/models/User.js";
import mongoose from "mongoose";

const base = process.env.SMOKE_BASE_URL || "http://localhost:4000";

async function call(path, { cookie, method = "GET", body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  return { response, data };
}

async function signIn(email, password, role) {
  assert.ok(email && password, `${role} demo credentials are missing from server/.env`);
  const { response, data } = await call("/api/auth/signin", { method: "POST", body: { email, password } });
  assert.equal(response.status, 200, `${role} sign-in failed`);
  assert.equal(data.user.role, role);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, `${role} session cookie missing`);
  return { cookie, user: data.user };
}

async function run() {
  const readiness = await call("/api/ready");
  assert.equal(readiness.response.status, 200, `API readiness failed: ${JSON.stringify(readiness.data)}`);
  assert.equal(readiness.data.dependencies.mongodb.connected, true);
  const health = await call("/api/health");
  assert.equal(health.response.status, 200);
  assert.equal(health.data.persistence, "mongodb", "API must be connected to MongoDB");
  const staff = await signIn(process.env.SMOKE_STAFF_EMAIL, process.env.SMOKE_STAFF_PASSWORD, "staff");
  assert.equal((await call("/api/admin/audit", staff)).response.status, 200);
  assert.equal((await call("/api/admin/audit", { method: "GET" })).response.status, 401);
  const teacher = await signIn(process.env.DEMO_TEACHER_EMAIL, process.env.DEMO_TEACHER_PASSWORD, "teacher");
  const student = await signIn(process.env.DEMO_STUDENT_EMAIL, process.env.DEMO_STUDENT_PASSWORD, "student");
  const teacherMe = await call("/api/auth/me", teacher);
  const studentMe = await call("/api/auth/me", student);
  const staffMe = await call("/api/auth/me", staff);
  assert.equal(staffMe.data.user.userId, staff.user.userId);
  assert.equal(teacherMe.data.user.userId, teacher.user.userId);
  assert.equal(studentMe.data.user.userId, student.user.userId);
  assert.equal((await call("/api/teacher/workspace", student)).response.status, 403);
  assert.equal((await call("/api/admin/audit", student)).response.status, 403);
  assert.equal((await call("/api/quiz/start", { ...teacher, method: "POST", body: {} })).response.status, 403);

  const suffix = Date.now().toString(36);
  let assignmentId, announcementId, resourceId, questionId, sessionId, otherStudent, classroomId;
  try {
    const createdClass = await call("/api/teacher/classes", { ...teacher, method: "POST", body: { name: `Smoke class ${suffix}` } });
    assert.equal(createdClass.response.status, 201);
    classroomId = createdClass.data.classroom.classId;
    assert.equal((await call("/api/student/classes/join", { ...student, method: "POST", body: { joinCode: createdClass.data.classroom.joinCode } })).response.status, 200);
    const assignment = await call("/api/teacher/posts", { ...teacher, method: "POST", body: { classId: classroomId, kind: "assignment", title: `Smoke assignment ${suffix}`, body: "Observe one practical way to save water on campus and write down what changed.", topic: "water", dueAt: "2026-12-01" } });
    assert.equal(assignment.response.status, 201);
    assignmentId = assignment.data.post.postId;
    const announcement = await call("/api/teacher/posts", { ...teacher, method: "POST", body: { classId: classroomId, kind: "announcement", title: `Smoke announcement ${suffix}`, body: "The sustainability assignment is available in your dashboard.", topic: "all" } });
    assert.equal(announcement.response.status, 201);
    announcementId = announcement.data.post.postId;
    const resource = await call("/api/teacher/posts", { ...teacher, method: "POST", body: { classId: classroomId, kind: "resource", title: `Smoke resource ${suffix}`, body: "A guide for the water assignment.", topic: "water", url: "https://example.edu/water-guide" } });
    assert.equal(resource.response.status, 201);
    resourceId = resource.data.post.postId;
    const question = await call("/api/teacher/questions", { ...teacher, method: "POST", body: { classId: classroomId, category: "water", difficulty: 1, prompt: `Smoke question ${suffix}: what should you do before reporting a campus water leak?`, options: ["Note the location", "Ignore it", "Leave the tap running"], answer: 0, explanation: "A clear location helps facilities staff investigate and repair a leak." } });
    assert.equal(question.response.status, 201);
    questionId = question.data.questions[0].questionId;
    const classroom = await call("/api/classroom", student);
    assert.equal(classroom.response.status, 200);
    assert.ok(classroom.data.posts.some((post) => post.postId === assignmentId));
    assert.ok(classroom.data.posts.some((post) => post.postId === announcementId));
    assert.ok(classroom.data.posts.some((post) => post.postId === resourceId && post.url === "https://example.edu/water-guide"));
    assert.equal((await call("/api/student/completions", teacher)).response.status, 403);
    const marked = await call(`/api/student/completions/${assignmentId}`, { ...student, method: "PUT", body: { completed: true } });
    assert.equal(marked.response.status, 200);
    assert.ok((await call("/api/student/completions", student)).data.postIds.includes(assignmentId));
    assert.equal((await call(`/api/student/completions/${assignmentId}`, { ...student, method: "PUT", body: { completed: false } })).response.status, 200);
    assert.ok(!(await call("/api/student/completions", student)).data.postIds.includes(assignmentId));
    const workspace = await call("/api/teacher/workspace", teacher);
    assert.ok(workspace.data.questions.some((item) => item.questionId === questionId));
    assert.ok(workspace.data.posts.some((item) => item.postId === assignmentId));
    await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME, serverSelectionTimeoutMS: 10000 });
    assert.ok((await teacherQuestionsForPractice([classroomId])).some((item) => item.id === questionId));
    await mongoose.disconnect();

    const started = await call("/api/quiz/start", { ...student, method: "POST", body: { aggregateConsent: false } });
    assert.equal(started.response.status, 201);
    sessionId = started.data.sessionId;
    assert.ok(started.data.question && !Object.hasOwn(started.data.question, "answer"));
    const saved = await call("/api/quiz/mine", student);
    assert.ok(saved.data.sessions.some((item) => item.sessionId === sessionId));
    const resumed = await call(`/api/quiz/${sessionId}/resume`, student);
    assert.equal(resumed.response.status, 200);
    assert.equal(resumed.data.question.id, started.data.question.id);
    const secondAccount = await call("/api/auth/signup", { method: "POST", body: { name: "Smoke Student", email: `smoke-${randomUUID()}@example.invalid`, password: `Smoke-${randomUUID()}`, role: "student" } });
    assert.equal(secondAccount.response.status, 201);
    otherStudent = { cookie: secondAccount.response.headers.get("set-cookie")?.split(";")[0], user: secondAccount.data.user };
    assert.ok(otherStudent.cookie);
    assert.equal((await call(`/api/quiz/${sessionId}/resume`, otherStudent)).response.status, 404);
    assert.equal((await call(`/api/quiz/${sessionId}`, { ...otherStudent, method: "DELETE" })).response.status, 404);
    assert.ok(!(await call("/api/quiz/mine", otherStudent)).data.sessions.some((item) => item.sessionId === sessionId));
    assert.equal((await call(`/api/student/completions/${assignmentId}`, { ...otherStudent, method: "PUT", body: { completed: true } })).response.status, 404);
    assert.ok(!(await call("/api/student/completions", otherStudent)).data.postIds.includes(assignmentId));
    assert.ok(!(await call("/api/student/completions", student)).data.postIds.includes(assignmentId));
    assert.equal((await call(`/api/student/completions/${assignmentId}`, { ...otherStudent, method: "PUT", body: { completed: false } })).response.status, 404);

    let current = started.data;
    let answers = 0;
    while (current.phase !== "complete" && answers < 35) {
      const answered = await call(`/api/quiz/${sessionId}/answer`, { ...student, method: "POST", body: { questionId: current.question.id, selected: 0, confidence: 2, elapsedMs: 100 } });
      assert.equal(answered.response.status, 200, `Question ${answers + 1} answer failed`);
      current = answered.data;
      answers += 1;
    }
    assert.equal(answers, 35);
    assert.equal(current.phase, "complete");
    assert.ok(current.results?.categories?.length === 5);
    const completed = await call("/api/quiz/mine", student);
    assert.ok(completed.data.sessions.some((item) => item.sessionId === sessionId && item.phase === "complete"));
    console.log("MongoDB-backed staff, teacher, student, assignment, auth, ownership, and role checks passed.");
  } finally {
    await Promise.allSettled([
      ...[assignmentId, announcementId, resourceId].filter(Boolean).map((id) => call(`/api/teacher/posts/${id}/archive`, { ...teacher, method: "POST" })),
      ...(questionId ? [call(`/api/teacher/questions/${questionId}/archive`, { ...teacher, method: "POST" })] : []),
      ...(sessionId ? [call(`/api/quiz/${sessionId}`, { ...student, method: "DELETE" })] : []),
    ]);
    if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB_NAME, serverSelectionTimeoutMS: 10000 });
    await Promise.all([
      ClassroomPost.deleteMany({ postId: { $in: [assignmentId, announcementId, resourceId].filter(Boolean) } }),
      CampusClass.deleteMany({ classId: { $in: [classroomId].filter(Boolean) } }),
      ClassEnrollment.deleteMany({ classId: { $in: [classroomId].filter(Boolean) } }),
      TeacherQuestion.deleteMany({ questionId: { $in: [questionId].filter(Boolean) } }),
      ...(otherStudent ? [
        User.deleteOne({ userId: otherStudent.user.userId }),
        AuthSession.deleteMany({ userId: otherStudent.user.userId }),
        AssignmentCompletion.deleteMany({ userId: otherStudent.user.userId }),
      ] : []),
    ]);
    await mongoose.disconnect();
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; });
