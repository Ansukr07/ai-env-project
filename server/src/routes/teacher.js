import { Router } from "express";
import { randomUUID } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { archiveTeacherQuestion, createTeacherQuestions, listTeacherQuestions } from "../services/teacherQuestionRepository.js";
import { archiveClassroomPost, createClassroomPost, listClassroomPosts, restoreClassroomPost } from "../services/classroomRepository.js";
import { recordAdminAction } from "../services/adminAudit.js";
import mongoose from "mongoose";
import { AssignmentCompletion } from "../models/AssignmentCompletion.js";
import { GradedExam } from "../models/GradedExam.js";
import { GradedAttempt } from "../models/GradedAttempt.js";
import { User } from "../models/User.js";
import { usersByIds } from "../services/authRepository.js";
import { getClassroomPostForOwner } from "../services/classroomRepository.js";
import { listAttemptsForPost, listScoredCompletions } from "./student.js";
import { dueDateFromInput, emptySummary, normalizeIntegrity } from "../services/assignmentIntegrity.js";
import { teacherSubmissionSummary } from "../services/teacherAnalytics.js";
import { createCampusClass, getCampusClass, listClassMemberIds, listTeacherClasses, removeClassMember, rotateClassJoinCode } from "../services/classRepository.js";
import { studentNamesByIds } from "../services/authRepository.js";

const router = Router();
const topics = new Set(["waste", "water", "energy", "ewaste", "plastics"]);
router.use(requireRole("teacher"));

router.get("/classes", asyncHandler(async (req, res) => {
  res.set("Cache-Control", "no-store").json({ classes: await listTeacherClasses(req.user.userId) });
}));

router.post("/classes", asyncHandler(async (req, res) => {
  const name = req.body?.name;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) return res.status(400).json({ error: "Enter a class name of up to 120 characters." });
  const classroom = await createCampusClass(req.user.userId, name);
  res.status(201).json({ classroom });
}));

router.post("/classes/:classId/rotate-code", asyncHandler(async (req, res) => {
  const classroom = await rotateClassJoinCode(req.user.userId, req.params.classId);
  if (!classroom) return res.status(404).json({ error: "Class not found." });
  await recordAdminAction("class.join-code.rotate", "class", classroom.classId);
  res.set("Cache-Control", "no-store").json({ classroom });
}));

router.get("/classes/:classId/members", asyncHandler(async (req, res) => {
  const classroom = await getCampusClass(req.params.classId);
  if (!classroom || classroom.ownerId !== req.user.userId) return res.status(404).json({ error: "Class not found." });
  const members = await studentNamesByIds(await listClassMemberIds(classroom.classId));
  res.set("Cache-Control", "no-store").json({ members });
}));

router.delete("/classes/:classId/members/:userId", asyncHandler(async (req, res) => {
  const removed = await removeClassMember(req.user.userId, req.params.classId, req.params.userId);
  if (!removed) return res.status(404).json({ error: "Class member not found." });
  await recordAdminAction("class.member.remove", "class", req.params.classId);
  res.status(204).end();
}));

router.get("/reports", asyncHandler(async (req, res) => {
  const posts = (await listClassroomPosts(true)).filter((post) => post.ownerId === req.user.userId && post.kind === "assignment");
  const assignments = [];
  for (const post of posts) {
    const [completions, attempts] = await Promise.all([listScoredCompletions(post.postId), listAttemptsForPost(post.postId)]);
    const attemptByUser = new Map(attempts.map((attempt) => [attempt.userId, attempt]));
    const completionByUser = new Map(completions.map((record) => [record.userId, record]));
    const userIds = [...new Set([...attemptByUser.keys(), ...completionByUser.keys()])];
    const people = await usersByIds(userIds);
    assignments.push({
      postId: post.postId,
      title: post.title,
      status: post.status,
      questionCount: post.questions?.length || 0,
      attempts: userIds.map((userId) => {
        const attempt = attemptByUser.get(userId);
        const completion = completionByUser.get(userId);
        const person = people.get(userId);
        return {
          name: person?.name || "Student",
          email: person?.email || "",
          userId,
          startedAt: attempt?.startedAt ?? null,
          status: attempt?.status || (completion ? "submitted" : "unknown"),
          score: completion?.score ?? null,
          total: completion?.total ?? post.questions?.length ?? null,
          completedAt: completion?.completedAt ?? null,
          integritySummary: attempt?.integritySummary || null,
          events: (attempt?.integrityEvents || []).slice(-200).map((event) => ({ code: event.code, at: event.at })),
          items: teacherItems(post, completion || attempt),
        };
      }),
    });
  }
  const exams = [];
  if (mongoose.connection.readyState === 1) {
    const owned = await GradedExam.find({ ownerId: req.user.userId }).sort({ createdAt: -1 }).lean();
    for (const exam of owned) {
      const attempts = await GradedAttempt.find({ examId: exam.examId }).sort({ startedAt: 1 }).lean();
      const students = await User.find({ userId: { $in: attempts.map((item) => item.userId) } }).select("userId name email").lean();
      const studentById = new Map(students.map((student) => [student.userId, student]));
      const totalMarks = exam.questions.reduce((total, question) => total + question.marks, 0);
      exams.push({
        examId: exam.examId,
        title: exam.title,
        closesAt: exam.closesAt,
        marksReleased: Boolean(exam.releasedAt),
        questionCount: exam.questions.length,
        totalMarks,
        attempts: attempts.map((attempt) => ({
          name: studentById.get(attempt.userId)?.name || "Student",
          email: studentById.get(attempt.userId)?.email || "",
          userId: attempt.userId,
          status: attempt.status,
          startedAt: attempt.startedAt,
          completedAt: attempt.completedAt ?? null,
          score: attempt.status === "active" ? null : attempt.score ?? null,
          total: attempt.total ?? totalMarks,
          incidents: (attempt.incidents || []).map(({ kind, receivedAt, decision, reviewReason }) => ({ kind, receivedAt, decision: decision || null, reviewReason: reviewReason || "" })),
          items: exam.questions.map((question, index) => ({
            prompt: question.prompt,
            options: question.options,
            selected: attempt.answers?.[index] ?? null,
            correct: question.answer,
            marks: question.marks,
          })),
        })),
      });
    }
  }
  res.set("Cache-Control", "no-store").json({ assignments, exams });
}));

router.get("/workspace", asyncHandler(async (_req, res) => {
  const [questions, posts] = await Promise.all([listTeacherQuestions(true, _req.user.userId), listClassroomPosts(true)]);
  const ownedPosts = posts.filter((post) => post.ownerId === _req.user.userId);
  const assignedIds = ownedPosts.filter((post) => post.kind === "assignment" && post.questions?.length).map((post) => post.postId);
  const counts = mongoose.connection.readyState === 1 && assignedIds.length
    ? await AssignmentCompletion.aggregate([{ $match: { postId: { $in: assignedIds }, score: { $exists: true }, total: { $gt: 0 } } }, { $group: { _id: "$postId", count: { $sum: 1 }, scoreSum: { $sum: "$score" }, totalSum: { $sum: "$total" } } }])
    : [];
  const byId = new Map(counts.map((item) => [item._id, item]));
  res.set("Cache-Control", "no-store").json({ questions, posts: ownedPosts.map((post) => {
    return { ...post, ...teacherSubmissionSummary(byId.get(post.postId), mongoose.connection.readyState === 1) };
  }) });
}));

function validateQuestion(value) {
  const options = value?.options;
  return topics.has(value?.category) && Number.isInteger(value.difficulty) && value.difficulty >= 1 && value.difficulty <= 3
    && typeof value.prompt === "string" && value.prompt.trim().length >= 12 && value.prompt.trim().length <= 600
    && Array.isArray(options) && options.length >= 3 && options.length <= 5
    && options.every((option) => typeof option === "string" && option.trim().length > 0 && option.trim().length <= 240)
    && new Set(options.map((option) => option.trim().toLowerCase())).size === options.length
    && Number.isInteger(value.answer) && value.answer >= 0 && value.answer < options.length
    && typeof value.explanation === "string" && value.explanation.trim().length >= 12 && value.explanation.trim().length <= 1200
    && (value.timeLimitSeconds == null || (Number.isInteger(value.timeLimitSeconds) && value.timeLimitSeconds >= 10 && value.timeLimitSeconds <= 3600));
}

router.post("/questions", asyncHandler(async (req, res) => {
  const submitted = Array.isArray(req.body?.questions) ? req.body.questions : [req.body];
  const classId = req.body?.classId;
  const classroom = typeof classId === "string" ? await getCampusClass(classId) : null;
  if (!classroom || classroom.ownerId !== req.user.userId) return res.status(400).json({ error: "Choose one of your classes before publishing questions." });
  if (!submitted.length || submitted.length > 50 || !submitted.every(validateQuestion)) {
    return res.status(400).json({ error: "Provide 1–50 valid questions. Each needs a teacher, topic, difficulty, prompt, 3–5 distinct answers, correct answer index, and explanation." });
  }
  const questions = await createTeacherQuestions(submitted.map((item) => ({
    questionId: `teacher-${randomUUID()}`, ownerId: req.user.userId, classId: classroom.classId, teacher: req.user.name, category: item.category,
    difficulty: item.difficulty, prompt: item.prompt.trim(), options: item.options.map((option) => option.trim()),
    answer: item.answer, explanation: item.explanation.trim(),
  })));
  await recordAdminAction("teacher.questions.publish", "teacher-question", String(questions.length));
  res.status(201).json({ questions });
}));

router.post("/questions/:questionId/archive", asyncHandler(async (req, res) => {
  const question = await archiveTeacherQuestion(req.params.questionId, req.user.userId);
  if (!question) return res.status(404).json({ error: "Question not found." });
  await recordAdminAction("teacher.question.archive", "teacher-question", question.questionId);
  res.json({ question });
}));

router.post("/posts", asyncHandler(async (req, res) => {
  const { kind, title, body, topic = "all", classId, dueAt, url, questions = [], defaultTimeLimitSeconds = 60 } = req.body ?? {};
  const classroom = typeof classId === "string" ? await getCampusClass(classId) : null;
  const dueDate = dueAt ? dueDateFromInput(dueAt) : null;
  const integrity = kind === "assignment" ? normalizeIntegrity(req.body?.integrity) : null;
  const parsedUrl = kind === "resource" && typeof url === "string" && URL.canParse(url) ? new URL(url) : null;
  if (!["assignment", "announcement", "resource"].includes(kind) || typeof title !== "string" || !title.trim() || title.trim().length > 160
    || typeof body !== "string" || !body.trim() || body.trim().length > 3000
    || !(topics.has(topic) || topic === "all") || !classroom || classroom.ownerId !== req.user.userId || (dueAt && !dueDate) || (kind === "assignment" && req.body?.integrity != null && !integrity)
    || (kind === "resource" && (!parsedUrl || parsedUrl.protocol !== "https:" || parsedUrl.href.length > 2048))
    || (kind === "assignment" && (!Array.isArray(questions) || questions.length > 50 || !questions.every(validateQuestion)
      || !Number.isInteger(defaultTimeLimitSeconds) || defaultTimeLimitSeconds < 10 || defaultTimeLimitSeconds > 3600))) {
    return res.status(400).json({ error: "Provide a post type, title, details, valid topic, optional due date, and an HTTPS link for resources." });
  }
  const post = await createClassroomPost({ postId: randomUUID(), ownerId: req.user.userId, classId: classroom.classId, kind, title: title.trim(), body: body.trim(), teacher: req.user.name, topic, ...(kind === "assignment" ? { questions: questions.map((item) => ({ questionId: randomUUID(), category: item.category, difficulty: item.difficulty, prompt: item.prompt.trim(), options: item.options.map((option) => option.trim()), answer: item.answer, explanation: item.explanation.trim(), timeLimitSeconds: item.timeLimitSeconds ?? defaultTimeLimitSeconds })), integrity } : {}), ...(kind === "assignment" && dueDate ? { dueAt: dueDate } : {}), ...(kind === "resource" ? { url: parsedUrl.href } : {}) });
  await recordAdminAction("teacher.post.publish", "classroom-post", post.postId);
  res.status(201).json({ post });
}));

function teacherItems(post, record) {
  return (post.questions || []).map((question, index) => ({
    questionId: question.questionId,
    prompt: question.prompt,
    options: question.options,
    selected: record?.answers?.[index] ?? null,
    correct: question.answer,
    explanation: question.explanation,
  }));
}

async function ownedPost(req, res) {
  const post = await getClassroomPostForOwner(req.params.postId, req.user.userId);
  if (!post) { res.status(404).json({ error: "Assignment not found." }); return null; }
  return post;
}

router.get("/posts/:postId/submissions", asyncHandler(async (req, res) => {
  const post = await ownedPost(req, res);
  if (!post) return;
  const [completions, attempts] = await Promise.all([listScoredCompletions(post.postId), listAttemptsForPost(post.postId)]);
  const attemptByUser = new Map(attempts.map((attempt) => [attempt.userId, attempt]));
  const people = await usersByIds(completions.map((item) => item.userId));
  const submissions = completions.map((record) => {
    const person = people.get(record.userId);
    return {
      name: person?.name || "Student",
      email: person?.email || "",
      score: record.score,
      total: record.total,
      completedAt: record.completedAt,
      items: teacherItems(post, record),
      integritySummary: attemptByUser.get(record.userId)?.integritySummary || null,
    };
  });
  res.json({ submissions });
}));

router.get("/posts/:postId/integrity", asyncHandler(async (req, res) => {
  const post = await ownedPost(req, res);
  if (!post) return;
  const [attempts, completions] = await Promise.all([listAttemptsForPost(post.postId), listScoredCompletions(post.postId)]);
  const completionByUser = new Map(completions.map((record) => [record.userId, record]));
  const people = await usersByIds(attempts.map((attempt) => attempt.userId));
  const rows = attempts.map((attempt) => {
    const person = people.get(attempt.userId);
    const completion = completionByUser.get(attempt.userId);
    return {
      name: person?.name || "Student",
      email: person?.email || "",
      score: completion?.score ?? null,
      total: completion?.total ?? post.questions?.length ?? null,
      completedAt: completion?.completedAt ?? null,
      status: attempt.status,
      integritySummary: attempt.integritySummary || emptySummary(),
      events: (attempt.integrityEvents || []).slice(-200),
    };
  });
  res.json({ postId: post.postId, attempts: rows });
}));

router.post("/posts/:postId/archive", asyncHandler(async (req, res) => {
  const post = await archiveClassroomPost(req.params.postId, req.user.userId);
  if (!post) return res.status(404).json({ error: "Post not found." });
  await recordAdminAction("teacher.post.archive", "classroom-post", post.postId);
  res.json({ post });
}));

router.post("/posts/:postId/restore", asyncHandler(async (req, res) => {
  const post = await restoreClassroomPost(req.params.postId, req.user.userId);
  if (!post) return res.status(404).json({ error: "Archived post not found." });
  await recordAdminAction("teacher.post.restore", "classroom-post", post.postId);
  res.json({ post });
}));

export default router;
