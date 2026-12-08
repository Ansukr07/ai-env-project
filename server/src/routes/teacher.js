import { Router } from "express";
import { randomUUID } from "node:crypto";
import { requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { archiveTeacherQuestion, createTeacherQuestions, listTeacherQuestions } from "../services/teacherQuestionRepository.js";
import { archiveClassroomPost, createClassroomPost, listClassroomPosts } from "../services/classroomRepository.js";
import { recordAdminAction } from "../services/adminAudit.js";
import mongoose from "mongoose";
import { AssignmentCompletion } from "../models/AssignmentCompletion.js";

const router = Router();
const topics = new Set(["waste", "water", "energy", "ewaste", "plastics"]);
router.use(requireRole("teacher"));

router.get("/workspace", asyncHandler(async (_req, res) => {
  const [questions, posts] = await Promise.all([listTeacherQuestions(true, _req.user.userId), listClassroomPosts(true)]);
  const ownedPosts = posts.filter((post) => post.ownerId === _req.user.userId);
  const assignedIds = ownedPosts.filter((post) => post.kind === "assignment" && post.questions?.length).map((post) => post.postId);
  const counts = mongoose.connection.readyState === 1 && assignedIds.length
    ? await AssignmentCompletion.aggregate([{ $match: { postId: { $in: assignedIds }, score: { $exists: true } } }, { $group: { _id: "$postId", count: { $sum: 1 } } }])
    : [];
  const byId = new Map(counts.map((item) => [item._id, item.count]));
  res.set("Cache-Control", "no-store").json({ questions, posts: ownedPosts.map((post) => ({ ...post, submissionCount: byId.get(post.postId) || 0 })) });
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
  if (!submitted.length || submitted.length > 50 || !submitted.every(validateQuestion)) {
    return res.status(400).json({ error: "Provide 1–50 valid questions. Each needs a teacher, topic, difficulty, prompt, 3–5 distinct answers, correct answer index, and explanation." });
  }
  const questions = await createTeacherQuestions(submitted.map((item) => ({
    questionId: `teacher-${randomUUID()}`, ownerId: req.user.userId, teacher: req.user.name, category: item.category,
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
  const { kind, title, body, topic = "all", dueAt, url, questions = [], defaultTimeLimitSeconds = 60 } = req.body ?? {};
  const dueDate = dueAt ? new Date(dueAt) : null;
  const parsedUrl = kind === "resource" && typeof url === "string" && URL.canParse(url) ? new URL(url) : null;
  if (!["assignment", "announcement", "resource"].includes(kind) || typeof title !== "string" || !title.trim() || title.trim().length > 160
    || typeof body !== "string" || !body.trim() || body.trim().length > 3000
    || !(topics.has(topic) || topic === "all") || (dueAt && Number.isNaN(dueDate.getTime()))
    || (kind === "resource" && (!parsedUrl || parsedUrl.protocol !== "https:" || parsedUrl.href.length > 2048))
    || (kind === "assignment" && (!Array.isArray(questions) || questions.length > 50 || !questions.every(validateQuestion)
      || !Number.isInteger(defaultTimeLimitSeconds) || defaultTimeLimitSeconds < 10 || defaultTimeLimitSeconds > 3600))) {
    return res.status(400).json({ error: "Provide a post type, title, details, valid topic, optional due date, and an HTTPS link for resources." });
  }
  const post = await createClassroomPost({ postId: randomUUID(), ownerId: req.user.userId, kind, title: title.trim(), body: body.trim(), teacher: req.user.name, topic, ...(kind === "assignment" ? { questions: questions.map((item) => ({ questionId: randomUUID(), category: item.category, difficulty: item.difficulty, prompt: item.prompt.trim(), options: item.options.map((option) => option.trim()), answer: item.answer, explanation: item.explanation.trim(), timeLimitSeconds: item.timeLimitSeconds ?? defaultTimeLimitSeconds })) } : {}), ...(kind === "assignment" && dueDate ? { dueAt: dueDate } : {}), ...(kind === "resource" ? { url: parsedUrl.href } : {}) });
  await recordAdminAction("teacher.post.publish", "classroom-post", post.postId);
  res.status(201).json({ post });
}));

router.post("/posts/:postId/archive", asyncHandler(async (req, res) => {
  const post = await archiveClassroomPost(req.params.postId, req.user.userId);
  if (!post) return res.status(404).json({ error: "Post not found." });
  await recordAdminAction("teacher.post.archive", "classroom-post", post.postId);
  res.json({ post });
}));

export default router;
