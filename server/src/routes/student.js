import { Router } from "express";
import mongoose from "mongoose";
import { requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { AssignmentCompletion } from "../models/AssignmentCompletion.js";
import { AssignmentAttempt } from "../models/AssignmentAttempt.js";
import { getPublishedAssignment, publishedAssignmentExists } from "../services/classroomRepository.js";

const router = Router();
const memoryCompletions = new Map();
const memorySubmissions = new Map();
const memoryAttempts = new Map();
router.use(requireRole("student"));

function assignmentResults(post, record) {
  if (!record || !Array.isArray(record.answers)) return null;
  return {
    score: record.score,
    total: record.total,
    items: post.questions.map((question, index) => ({ questionId: question.questionId, prompt: question.prompt, options: question.options, selected: record.answers[index] ?? null, correct: question.answer, explanation: question.explanation })),
  };
}

const attemptKey = (userId, postId) => `${userId}:${postId}`;
const timeLimit = (question) => question.timeLimitSeconds || 60;
const deadlineFor = (question, now = Date.now()) => new Date(now + timeLimit(question) * 1000);
const publicAttempt = (post, attempt) => attempt?.status === "active" ? {
  index: attempt.index,
  total: post.questions.length,
  deadlineAt: attempt.deadlineAt,
  question: (({ questionId, prompt, options }) => ({ questionId, prompt, options, timeLimitSeconds: timeLimit(post.questions[attempt.index]) }))(post.questions[attempt.index]),
} : null;
const assignmentMeta = (post) => ({ postId: post.postId, title: post.title, body: post.body, teacher: post.teacher, dueAt: post.dueAt, questionCount: post.questions?.length || 0, timeLimitsSeconds: (post.questions || []).map(timeLimit) });
const loadCompletion = async (userId, postId) => mongoose.connection.readyState === 1
  ? AssignmentCompletion.findOne({ userId, postId }).lean()
  : memorySubmissions.get(attemptKey(userId, postId));
const loadAttempt = async (userId, postId) => mongoose.connection.readyState === 1
  ? AssignmentAttempt.findOne({ userId, postId }).lean()
  : memoryAttempts.get(attemptKey(userId, postId));

async function finishAttempt(post, attempt) {
  const record = {
    userId: attempt.userId, postId: post.postId, answers: attempt.answers,
    score: attempt.answers.reduce((count, answer, index) => count + Number(answer === post.questions[index].answer), 0),
    total: post.questions.length, completedAt: new Date(),
  };
  if (mongoose.connection.readyState === 1) {
    try { await AssignmentCompletion.updateOne({ userId: record.userId, postId: record.postId }, { $setOnInsert: record }, { upsert: true }); }
    catch (error) { if (error.code !== 11000) throw error; }
    return AssignmentCompletion.findOne({ userId: record.userId, postId: record.postId }).lean();
  }
  memorySubmissions.set(attemptKey(record.userId, record.postId), record);
  const ids = memoryCompletions.get(record.userId) || new Set(); ids.add(record.postId); memoryCompletions.set(record.userId, ids);
  return record;
}

async function advanceAttempt(post, attempt, submittedAnswer) {
  const now = Date.now();
  const timedOut = new Date(attempt.deadlineAt).getTime() <= now;
  const answer = timedOut ? null : submittedAnswer;
  const answers = [...attempt.answers]; answers[attempt.index] = answer;
  const index = attempt.index + 1;
  const complete = index >= post.questions.length;
  const changes = { answers, index, status: complete ? "complete" : "active", deadlineAt: complete ? attempt.deadlineAt : deadlineFor(post.questions[index], now) };
  let updated;
  if (mongoose.connection.readyState === 1) {
    updated = await AssignmentAttempt.findOneAndUpdate({ userId: attempt.userId, postId: attempt.postId, index: attempt.index, status: "active" }, { $set: changes }, { new: true }).lean();
    if (!updated) updated = await loadAttempt(attempt.userId, attempt.postId);
  } else {
    updated = { ...attempt, ...changes };
    memoryAttempts.set(attemptKey(attempt.userId, attempt.postId), updated);
  }
  const completion = updated.status === "complete" ? await finishAttempt(post, updated) : null;
  return { attempt: publicAttempt(post, updated), results: assignmentResults(post, completion), timedOut };
}

async function currentState(post, userId) {
  const completion = await loadCompletion(userId, post.postId);
  if (completion) return { attempt: null, results: assignmentResults(post, completion) };
  const attempt = await loadAttempt(userId, post.postId);
  if (!attempt) return { attempt: null, results: null };
  if (attempt.status === "complete") return { attempt: null, results: assignmentResults(post, await finishAttempt(post, attempt)) };
  if (new Date(attempt.deadlineAt).getTime() <= Date.now()) return advanceAttempt(post, attempt, null);
  return { attempt: publicAttempt(post, attempt), results: null };
}

router.get("/assignments/:postId", asyncHandler(async (req, res) => {
  const post = await getPublishedAssignment(req.params.postId);
  if (!post) return res.status(404).json({ error: "Assignment not found." });
  res.set("Cache-Control", "no-store").json({ assignment: assignmentMeta(post), ...await currentState(post, req.user.userId) });
}));

router.post("/assignments/:postId/start", asyncHandler(async (req, res) => {
  const post = await getPublishedAssignment(req.params.postId);
  if (!post || !post.questions?.length) return res.status(404).json({ error: "Question assignment not found." });
  const existing = await currentState(post, req.user.userId);
  if (existing.results || existing.attempt) return res.set("Cache-Control", "no-store").json(existing);
  const attempt = { userId: req.user.userId, postId: post.postId, index: 0, answers: [], deadlineAt: deadlineFor(post.questions[0]), status: "active" };
  if (mongoose.connection.readyState === 1) {
    try { await AssignmentAttempt.create(attempt); }
    catch (error) { if (error.code !== 11000) throw error; return res.json(await currentState(post, req.user.userId)); }
  } else memoryAttempts.set(attemptKey(req.user.userId, post.postId), attempt);
  res.status(201).set("Cache-Control", "no-store").json({ attempt: publicAttempt(post, attempt), results: null });
}));

router.post("/assignments/:postId/answer", asyncHandler(async (req, res) => {
  const post = await getPublishedAssignment(req.params.postId);
  if (!post || !post.questions?.length) return res.status(404).json({ error: "Question assignment not found." });
  const attempt = await loadAttempt(req.user.userId, post.postId);
  if (!attempt) return res.status(409).json({ error: "Start the assignment before answering." });
  if (attempt.status === "complete") return res.set("Cache-Control", "no-store").json(await currentState(post, req.user.userId));
  const question = post.questions[attempt.index];
  if (req.body?.questionId !== question.questionId) return res.status(409).json({ error: "This question is no longer current. Reload the assignment." });
  const selected = req.body?.selected;
  if (selected !== null && (!Number.isInteger(selected) || selected < 0 || selected >= question.options.length)) return res.status(400).json({ error: "Choose one answer or skip this question." });
  res.set("Cache-Control", "no-store").json(await advanceAttempt(post, attempt, selected));
}));

router.get("/completions", asyncHandler(async (req, res) => {
  const records = mongoose.connection.readyState === 1
    ? await AssignmentCompletion.find({ userId: req.user.userId }).sort({ completedAt: -1 }).lean()
    : [...memorySubmissions.values()].filter((item) => item.userId === req.user.userId).sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
  const postIds = mongoose.connection.readyState === 1
    ? records.map((item) => item.postId)
    : [...(memoryCompletions.get(req.user.userId) || [])];
  const results = [];
  for (const record of records) {
    if (!Array.isArray(record.answers) || !Number.isFinite(record.score)) continue;
    const post = await getPublishedAssignment(record.postId);
    if (!post?.questions?.length) continue;
    const topicScores = {};
    for (const [index, question] of post.questions.entries()) {
      const topic = question.category;
      const group = topicScores[topic] ||= { score: 0, total: 0 };
      group.total += 1;
      if (record.answers[index] === question.answer) group.score += 1;
    }
    for (const group of Object.values(topicScores)) group.percent = Math.round((group.score / group.total) * 100);
    results.push({ postId: record.postId, completedAt: record.completedAt, score: record.score, total: record.total, topicScores });
  }
  res.set("Cache-Control", "no-store").json({ postIds, results });
}));

router.put("/completions/:postId", asyncHandler(async (req, res) => {
  const postId = req.params.postId;
  const completed = req.body?.completed;
  if (typeof postId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(postId) || typeof completed !== "boolean") {
    return res.status(400).json({ error: "Provide a valid assignment and completion choice." });
  }
  if (completed && !["sample-waste", "sample-water", "sample-ewaste"].includes(postId)) {
    if (!await publishedAssignmentExists(postId)) return res.status(404).json({ error: "Assignment not found." });
  }
  const assignment = await getPublishedAssignment(postId);
  if (assignment?.questions?.length) return res.status(400).json({ error: "Submit answers to complete this assignment." });
  if (mongoose.connection.readyState === 1) {
    if (completed) await AssignmentCompletion.updateOne({ userId: req.user.userId, postId }, { $setOnInsert: { completedAt: new Date() } }, { upsert: true });
    else await AssignmentCompletion.deleteOne({ userId: req.user.userId, postId });
  } else {
    const ids = memoryCompletions.get(req.user.userId) || new Set();
    if (completed) ids.add(postId); else ids.delete(postId);
    memoryCompletions.set(req.user.userId, ids);
  }
  res.set("Cache-Control", "no-store").json({ postId, completed });
}));

export default router;
