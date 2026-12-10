import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import teacherRouter from "../src/routes/teacher.js";
import { createClassroomPost } from "../src/services/classroomRepository.js";

test("teacher workspace returns only owned posts and avoids invented local submission totals", async (t) => {
  const teacherId = randomUUID();
  const ownPostId = randomUUID();
  const otherPostId = randomUUID();
  const basePost = { kind: "assignment", title: "Waste quiz", body: "Answer one question.", teacher: "Instructor", topic: "waste", questions: [{ questionId: randomUUID(), category: "waste", difficulty: 1, prompt: "Choose the right bin.", options: ["A", "B", "C"], answer: 0, explanation: "Follow the label." }] };
  await createClassroomPost({ ...basePost, postId: ownPostId, ownerId: teacherId });
  await createClassroomPost({ ...basePost, postId: otherPostId, ownerId: randomUUID() });

  const app = express();
  app.use((req, _res, next) => { req.user = { userId: teacherId, role: "teacher" }; next(); });
  app.use("/api/teacher", teacherRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/teacher/workspace`);
  assert.equal(response.status, 200);
  const workspace = await response.json();
  assert.deepEqual(workspace.posts.map((post) => post.postId), [ownPostId]);
  assert.equal(workspace.posts[0].submissionCount, null);
  assert.equal(workspace.posts[0].averageScorePercent, null);
  assert.equal(workspace.posts[0].minimumAggregateSubmissions, 10);

  const reports = await fetch(`http://127.0.0.1:${server.address().port}/api/teacher/reports`);
  assert.equal(reports.status, 200);
  const body = await reports.json();
  assert.deepEqual(body.assignments.map((item) => item.postId), [ownPostId]);
  assert.equal(body.assignments[0].title, "Waste quiz");
  assert.deepEqual(body.assignments[0].attempts, []);
  assert.deepEqual(body.exams, []);
  assert.equal(JSON.stringify(body).includes(otherPostId), false);
});
