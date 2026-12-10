import { Router } from "express";
import mongoose from "mongoose";
import { requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { AssignmentCompletion } from "../models/AssignmentCompletion.js";
import { AssignmentAttempt } from "../models/AssignmentAttempt.js";
import { answersRevealed, emptySummary, pastDue, recordIntegrityEvents, takeRateLimit } from "../services/assignmentIntegrity.js";
import { getAssignment, getPublishedAssignment, publishedAssignmentExists } from "../services/classroomRepository.js";
import { loadAiInsight, responsesForAssignment, snapshotsForAssignment } from "../services/aiInsight.js";
import { joinCampusClass, leaveCampusClass, listStudentClasses, studentHasClass } from "../services/classRepository.js";

const router = Router();
const memoryCompletions = new Map();
const memorySubmissions = new Map();
const memoryAttempts = new Map();
router.use(requireRole("student"));

const serverNow = () => new Date().toISOString();
const canAccessPost = (userId, post) => !post.classId || studentHasClass(userId, post.classId);
router.get("/classes", asyncHandler(async (req, res) => {
  const classes = await listStudentClasses(req.user.userId);
  res.set("Cache-Control", "no-store").json({ classes: classes.map(({ classId, name, createdAt }) => ({ classId, name, createdAt })) });
}));

router.post("/classes/join", asyncHandler(async (req, res) => {
  const code = req.body?.joinCode;
  if (typeof code !== "string" || !/^[a-fA-F0-9]{12}$/.test(code.trim())) return res.status(400).json({ error: "Enter a valid 12-character class code." });
  const classroom = await joinCampusClass(req.user.userId, code);
  if (!classroom) return res.status(404).json({ error: "Class code not found." });
  res.status(200).json({ classroom: { classId: classroom.classId, name: classroom.name, createdAt: classroom.createdAt } });
}));

router.delete("/classes/:classId", asyncHandler(async (req, res) => {
  if (!await leaveCampusClass(req.user.userId, req.params.classId)) return res.status(404).json({ error: "Class membership not found." });
  res.status(204).end();
}));

const attemptKey = (userId, postId) => `${userId}:${postId}`;
const timeLimit = (question) => question.timeLimitSeconds || 60;
const deadlineFor = (question, now = Date.now()) => new Date(now + timeLimit(question) * 1000);
const isExam = (post) => post?.integrity?.mode === "secure" || post?.integrity?.mode === "secure_strict";
const examDeadline = (post, now = Date.now()) => new Date(now + post.questions.reduce((sum, question) => sum + timeLimit(question), 0) * 1000);
const summaryOf = (attempt) => attempt?.integritySummary || emptySummary();

async function presentResults(post, record) {
  const results = assignmentResults(post, record);
  if (!results) return null;
  results.aiInsight = await loadAiInsight(responsesForAssignment(post, record), snapshotsForAssignment(post));
  return results;
}

function assignmentResults(post, record) {
  if (!record || !Array.isArray(record.answers)) return null;
  const revealed = answersRevealed(post);
  return {
    score: record.score,
    total: record.total,
    revealed,
    items: post.questions.map((question, index) => ({
      questionId: question.questionId,
      prompt: question.prompt,
      options: question.options,
      selected: record.answers[index] ?? null,
      ...(revealed ? { correct: question.answer, explanation: question.explanation } : {}),
    })),
  };
}

const publicQuestion = (question) => ({ questionId: question.questionId, prompt: question.prompt, options: question.options, timeLimitSeconds: timeLimit(question) });
const publicAttempt = (post, attempt) => {
  if (attempt?.status !== "active") return null;
  if (isExam(post)) {
    const index = Math.max(0, Math.min(attempt.index || 0, post.questions.length - 1));
    return {
      mode: "exam",
      index,
      total: post.questions.length,
      deadlineAt: attempt.deadlineAt,
      question: publicQuestion(post.questions[index]),
      questions: post.questions.map(publicQuestion),
      answers: post.questions.map((_, item) => Number.isInteger(attempt.answers?.[item]) ? attempt.answers[item] : null),
      marked: post.questions.map((_, item) => Boolean(attempt.marked?.[item])),
      visited: post.questions.map((_, item) => Boolean(attempt.visited?.[item])),
      integritySummary: summaryOf(attempt),
    };
  }
  return {
    index: attempt.index,
    total: post.questions.length,
    deadlineAt: attempt.deadlineAt,
    question: publicQuestion(post.questions[attempt.index]),
    integritySummary: summaryOf(attempt),
  };
};

const assignmentMeta = (post) => ({
  postId: post.postId,
  title: post.title,
  body: post.body,
  teacher: post.teacher,
  dueAt: post.dueAt,
  questionCount: post.questions?.length || 0,
  timeLimitsSeconds: (post.questions || []).map(timeLimit),
  integrity: post.integrity || { mode: "learning", revealAnswers: "immediate", requireFullscreen: false, blockCopyPaste: false, trackFocusLoss: false, watermark: false, maxFocusLossWarnings: 3, autoSubmitOnMaxViolations: false },
});

const loadCompletion = async (userId, postId) => mongoose.connection.readyState === 1
  ? AssignmentCompletion.findOne({ userId, postId }).lean()
  : memorySubmissions.get(attemptKey(userId, postId));
const loadAttempt = async (userId, postId) => mongoose.connection.readyState === 1
  ? AssignmentAttempt.findOne({ userId, postId }).lean()
  : memoryAttempts.get(attemptKey(userId, postId));

async function persistAttempt(userId, postId, changes, expectedIndex = null) {
  if (mongoose.connection.readyState === 1) {
    const updated = await AssignmentAttempt.findOneAndUpdate(
      { userId, postId, ...(expectedIndex == null ? {} : { index: expectedIndex, status: "active" }) },
      { $set: changes },
      { new: true },
    ).lean();
    return updated || loadAttempt(userId, postId);
  }
  const current = memoryAttempts.get(attemptKey(userId, postId));
  if (!current) return null;
  if (expectedIndex != null && (current.index !== expectedIndex || current.status !== "active")) return current;
  const updated = { ...current, ...changes };
  memoryAttempts.set(attemptKey(userId, postId), updated);
  return updated;
}

async function finishAttempt(post, attempt) {
  const record = {
    userId: attempt.userId, postId: post.postId, answers: attempt.answers,
    score: attempt.answers.reduce((count, answer, index) => count + Number(answer === post.questions[index]?.answer), 0),
    total: post.questions.length, completedAt: new Date(),
  };
  if (mongoose.connection.readyState === 1) {
    try { await AssignmentCompletion.updateOne({ userId: record.userId, postId: record.postId }, { $setOnInsert: record }, { upsert: true }); }
    catch (error) { if (error.code !== 11000) throw error; }
    return AssignmentCompletion.findOne({ userId: record.userId, postId: record.postId }).lean();
  }
  const key = attemptKey(record.userId, record.postId);
  if (!memorySubmissions.has(key)) memorySubmissions.set(key, record);
  const ids = memoryCompletions.get(record.userId) || new Set(); ids.add(record.postId); memoryCompletions.set(record.userId, ids);
  return memorySubmissions.get(key);
}

async function advanceAttempt(post, attempt, submittedAnswer) {
  const now = Date.now();
  const timedOut = new Date(attempt.deadlineAt).getTime() <= now;
  const answer = timedOut ? null : submittedAnswer;
  const answers = [...attempt.answers]; answers[attempt.index] = answer;
  const index = attempt.index + 1;
  const complete = index >= post.questions.length;
  const changes = { answers, index, status: complete ? "complete" : "active", deadlineAt: complete ? attempt.deadlineAt : deadlineFor(post.questions[index], now), ...(complete ? { finalizeReason: attempt.finalizeReason || "completed" } : {}) };
  const updated = await persistAttempt(attempt.userId, attempt.postId, changes, attempt.index);
  const completion = updated?.status === "complete" ? await finishAttempt(post, updated) : null;
  return { attempt: publicAttempt(post, updated), results: await presentResults(post, completion), timedOut };
}

async function finalizeExam(post, attempt, reason) {
  const answers = post.questions.map((_, index) => Number.isInteger(attempt.answers?.[index]) ? attempt.answers[index] : null);
  const updated = await persistAttempt(attempt.userId, attempt.postId, {
    answers, index: post.questions.length, status: "complete", finalizeReason: reason,
    integrityEvents: attempt.integrityEvents, integritySummary: attempt.integritySummary, lastSeenAt: new Date(),
  }, attempt.index);
  const completion = updated?.status === "complete" ? await finishAttempt(post, updated) : null;
  return { attempt: publicAttempt(post, updated), results: await presentResults(post, completion), action: reason === "violations" ? "finalize" : "submit" };
}

async function finalizeForViolations(post, attempt) {
  if (isExam(post)) return finalizeExam(post, attempt, "violations");
  const answers = [...(attempt.answers || [])];
  for (let index = attempt.index; index < post.questions.length; index += 1) answers[index] = answers[index] ?? null;
  const updated = await persistAttempt(attempt.userId, attempt.postId, {
    answers, index: post.questions.length, status: "complete", finalizeReason: "violations",
    integrityEvents: attempt.integrityEvents, integritySummary: attempt.integritySummary, lastSeenAt: new Date(),
  }, attempt.index);
  const completion = updated?.status === "complete" ? await finishAttempt(post, updated) : null;
  return { attempt: publicAttempt(post, updated), results: await presentResults(post, completion), action: "finalize" };
}

async function currentState(post, userId) {
  const completion = await loadCompletion(userId, post.postId);
  if (completion) return { attempt: null, results: await presentResults(post, completion) };
  const attempt = await loadAttempt(userId, post.postId);
  if (!attempt) return { attempt: null, results: null };
  if (attempt.status === "complete") return { attempt: null, results: await presentResults(post, await finishAttempt(post, attempt)) };
  if (new Date(attempt.deadlineAt).getTime() <= Date.now()) return isExam(post) ? finalizeExam(post, attempt, "due") : advanceAttempt(post, attempt, null);
  return { attempt: publicAttempt(post, attempt), results: null };
}

router.get("/assignments/:postId", asyncHandler(async (req, res) => {
  const post = await getAssignment(req.params.postId);
  if (!post) return res.status(404).json({ error: "Assignment not found." });
  if (!await canAccessPost(req.user.userId, post)) return res.status(404).json({ error: "Assignment not found." });
  if (post.status !== "published" && !await loadAttempt(req.user.userId, post.postId) && !await loadCompletion(req.user.userId, post.postId)) {
    return res.status(404).json({ error: "Assignment not found." });
  }
  res.set("Cache-Control", "no-store").json({ serverNow: serverNow(), assignment: assignmentMeta(post), ...await currentState(post, req.user.userId) });
}));

router.post("/assignments/:postId/start", asyncHandler(async (req, res) => {
  const post = await getPublishedAssignment(req.params.postId);
  if (!post || !post.questions?.length) return res.status(404).json({ error: "Question assignment not found." });
  if (!await canAccessPost(req.user.userId, post)) return res.status(404).json({ error: "Question assignment not found." });
  const existing = await currentState(post, req.user.userId);
  if (existing.results || existing.attempt) return res.json({ serverNow: serverNow(), assignment: assignmentMeta(post), ...existing });
  if (pastDue(post.dueAt)) return res.status(403).json({ error: "This assignment is past its due date. New attempts cannot be started." });
  const exam = isExam(post);
  const attempt = { userId: req.user.userId, postId: post.postId, index: 0, answers: [], marked: [], visited: exam ? [true] : [], deadlineAt: exam ? examDeadline(post) : deadlineFor(post.questions[0]), status: "active", integrityEvents: [], integritySummary: emptySummary(), finalizeReason: null };
  if (mongoose.connection.readyState === 1) {
    try { await AssignmentAttempt.create(attempt); }
    catch (error) { if (error.code !== 11000) throw error; return res.json({ serverNow: serverNow(), assignment: assignmentMeta(post), ...await currentState(post, req.user.userId) }); }
  } else memoryAttempts.set(attemptKey(req.user.userId, post.postId), attempt);
  res.status(201).json({ serverNow: serverNow(), assignment: assignmentMeta(post), attempt: publicAttempt(post, attempt), results: null });
}));

router.post("/assignments/:postId/answer", asyncHandler(async (req, res) => {
  const post = await getAssignment(req.params.postId);
  if (!post || !post.questions?.length) return res.status(404).json({ error: "Question assignment not found." });
  if (!await canAccessPost(req.user.userId, post)) return res.status(404).json({ error: "Question assignment not found." });
  const attempt = await loadAttempt(req.user.userId, post.postId);
  if (!attempt) return res.status(409).json({ error: "Start the assignment before answering." });
  if (attempt.status === "complete") return res.json({ serverNow: serverNow(), assignment: assignmentMeta(post), ...await currentState(post, req.user.userId) });
  if (isExam(post)) {
    if (new Date(attempt.deadlineAt).getTime() <= Date.now()) return res.json({ serverNow: serverNow(), assignment: assignmentMeta(post), ...await finalizeExam(post, attempt, "due") });
    const questionIndex = post.questions.findIndex((item) => item.questionId === req.body?.questionId);
    if (questionIndex < 0) return res.status(409).json({ error: "This question is no longer current. Reload the assignment." });
    const selected = req.body?.selected;
    const clearing = selected === null || req.body?.clear === true;
    if (!clearing && selected !== undefined && (!Number.isInteger(selected) || selected < 0 || selected >= post.questions[questionIndex].options.length)) {
      return res.status(400).json({ error: "Choose one answer or skip this question." });
    }
    const answers = post.questions.map((_, index) => Number.isInteger(attempt.answers?.[index]) ? attempt.answers[index] : null);
    if (selected !== undefined) answers[questionIndex] = clearing ? null : selected;
    const marked = post.questions.map((_, index) => Boolean(attempt.marked?.[index]));
    if (typeof req.body?.marked === "boolean") marked[questionIndex] = req.body.marked;
    const visited = post.questions.map((_, index) => Boolean(attempt.visited?.[index]));
    visited[questionIndex] = true;
    const requested = Number.isInteger(req.body?.index) ? req.body.index : questionIndex;
    const index = Math.max(0, Math.min(post.questions.length - 1, requested));
    visited[index] = true;
    if (req.body?.submit === true) {
      const finishing = { ...attempt, answers, marked, visited, index: attempt.index };
      return res.json({ serverNow: serverNow(), assignment: assignmentMeta(post), ...await finalizeExam(post, finishing, "completed") });
    }
    const updated = await persistAttempt(attempt.userId, attempt.postId, { answers, marked, visited, index, lastSeenAt: new Date() }, attempt.index);
    return res.json({ serverNow: serverNow(), assignment: assignmentMeta(post), attempt: publicAttempt(post, updated), results: null });
  }
  const question = post.questions[attempt.index];
  if (req.body?.questionId !== question.questionId) return res.status(409).json({ error: "This question is no longer current. Reload the assignment." });
  const selected = req.body?.selected;
  if (selected !== null && (!Number.isInteger(selected) || selected < 0 || selected >= question.options.length)) return res.status(400).json({ error: "Choose one answer or skip this question." });
  res.json({ serverNow: serverNow(), assignment: assignmentMeta(post), ...await advanceAttempt(post, attempt, selected) });
}));

router.post("/assignments/:postId/integrity", asyncHandler(async (req, res) => {
  const limit = takeRateLimit(`integrity:${req.user.userId}`);
  if (limit.limited) {
    res.set("Retry-After", String(limit.retryAfter));
    return res.status(429).json({ error: "Too many integrity updates. Try again shortly." });
  }
  const post = await getPublishedAssignment(req.params.postId);
  if (!post || !post.questions?.length) return res.status(404).json({ error: "Question assignment not found." });
  const attempt = await loadAttempt(req.user.userId, post.postId);
  if (!attempt) return res.status(409).json({ error: "Start the assignment before recording integrity events." });
  if (attempt.status === "complete") {
    return res.status(409).json({ error: "This assignment is already complete.", serverNow: serverNow(), integritySummary: summaryOf(attempt) });
  }
  let recorded;
  try { recorded = recordIntegrityEvents(attempt.integrityEvents, req.body?.events, { questionIndex: attempt.index, maxWarnings: post.integrity?.maxFocusLossWarnings || 3 }); }
  catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
  const changes = { integrityEvents: recorded.events, integritySummary: recorded.summary, lastSeenAt: new Date() };
  const updated = await persistAttempt(attempt.userId, attempt.postId, changes, attempt.index);
  const warnings = recorded.summary.warningCount;
  const shouldFinalize = Boolean(post.integrity?.autoSubmitOnMaxViolations) && warnings >= (post.integrity?.maxFocusLossWarnings || 3);
  if (shouldFinalize && updated?.status === "active") {
    const finalized = await finalizeForViolations(post, { ...updated, ...changes });
    return res.json({ serverNow: serverNow(), integritySummary: recorded.summary, action: "finalize", ...finalized });
  }
  const action = warnings > 0 ? "warn" : "continue";
  res.json({ serverNow: serverNow(), integritySummary: summaryOf(updated), action, attempt: publicAttempt(post, updated), results: null });
}));

router.get("/completions", asyncHandler(async (req, res) => {
  const records = mongoose.connection.readyState === 1
    ? await AssignmentCompletion.find({ userId: req.user.userId }).sort({ completedAt: -1 }).lean()
    : [...memorySubmissions.values()].filter((item) => item.userId === req.user.userId).sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
  const candidatePostIds = mongoose.connection.readyState === 1
    ? records.map((item) => item.postId)
    : [...(memoryCompletions.get(req.user.userId) || [])];
  const postIds = [];
  for (const postId of candidatePostIds) {
    const post = await getAssignment(postId);
    if (post && await canAccessPost(req.user.userId, post)) postIds.push(postId);
  }
  const results = [];
  for (const record of records) {
    if (!Array.isArray(record.answers) || !Number.isFinite(record.score)) continue;
    const post = await getAssignment(record.postId);
    if (!post?.questions?.length || !await canAccessPost(req.user.userId, post)) continue;
    const topicScores = {};
    for (const [index, question] of post.questions.entries()) {
      const topic = question.category;
      const group = topicScores[topic] ||= { score: 0, total: 0 };
      group.total += 1;
      if (record.answers[index] === question.answer) group.score += 1;
    }
    for (const group of Object.values(topicScores)) group.percent = Math.round((group.score / group.total) * 100);
    results.push({ postId: record.postId, title: post.title, status: post.status, completedAt: record.completedAt, score: record.score, total: record.total, topicScores });
  }
  const attempts = mongoose.connection.readyState === 1
    ? await AssignmentAttempt.find({ userId: req.user.userId, status: "active" }).lean()
    : [...memoryAttempts.values()].filter((item) => item.userId === req.user.userId && item.status === "active");
  const activeAttempts = [];
  for (const attempt of attempts) {
    const post = await getAssignment(attempt.postId);
    if (post?.status === "archived" && await canAccessPost(req.user.userId, post)) activeAttempts.push({ postId: post.postId, title: post.title, status: post.status, index: attempt.index, total: post.questions.length });
  }
  res.set("Cache-Control", "no-store").json({ postIds, results, activeAttempts });
}));

router.put("/completions/:postId", asyncHandler(async (req, res) => {
  const postId = req.params.postId;
  const completed = req.body?.completed;
  if (typeof postId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(postId) || typeof completed !== "boolean") {
    return res.status(400).json({ error: "Provide a valid assignment and completion choice." });
  }
  if (completed && !await publishedAssignmentExists(postId)) return res.status(404).json({ error: "Assignment not found." });
  const assignment = await getAssignment(postId);
  if (!assignment || !await canAccessPost(req.user.userId, assignment)) return res.status(404).json({ error: "Assignment not found." });
  if (assignment?.questions?.length) return res.status(400).json({ error: "Submit answers to complete this assignment." });
  if (mongoose.connection.readyState === 1) {
    if (completed) await AssignmentCompletion.updateOne({ userId: req.user.userId, postId }, { $setOnInsert: { completedAt: new Date() } }, { upsert: true });
    else await AssignmentCompletion.deleteOne({ userId: req.user.userId, postId });
  } else {
    const ids = memoryCompletions.get(req.user.userId) || new Set();
    if (completed) ids.add(postId); else ids.delete(postId);
    memoryCompletions.set(req.user.userId, ids);
  }
  res.json({ postId, completed });
}));

export async function listScoredCompletions(postId) {
  if (mongoose.connection.readyState === 1) return AssignmentCompletion.find({ postId, score: { $exists: true } }).lean();
  return [...memorySubmissions.values()].filter((item) => item.postId === postId && Number.isFinite(item.score));
}

export async function listAttemptsForPost(postId) {
  if (mongoose.connection.readyState === 1) return AssignmentAttempt.find({ postId }).lean();
  return [...memoryAttempts.values()].filter((item) => item.postId === postId);
}

export default router;
