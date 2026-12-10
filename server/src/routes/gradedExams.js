import { randomUUID } from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { requireRole } from "../middleware/auth.js";
import { requireCampusNetwork, parseCampusCidrs } from "../middleware/campusNetwork.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { GradedExam } from "../models/GradedExam.js";
import { GradedAttempt } from "../models/GradedAttempt.js";
import { User } from "../models/User.js";

const router = Router();
const incidentKinds = new Set(["visibility-hidden", "focus-lost", "fullscreen-exit", "copy-attempt", "paste-attempt", "context-menu", "reconnect", "camera-covered", "screenshot-attempt", "screen-capture-attempt", "print-attempt"]);
const warningKinds = new Set(["visibility-hidden", "focus-lost", "fullscreen-exit", "copy-attempt", "paste-attempt", "context-menu", "camera-covered", "screenshot-attempt", "screen-capture-attempt", "print-attempt"]);
const noStore = (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); };
export function requireExamOrigin(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const allowed = (process.env.CLIENT_ORIGIN || "").split(",").map((origin) => origin.trim()).filter(Boolean);
  if (!allowed.length || !allowed.includes(req.get("origin"))) return res.status(403).json({ error: "Exam request origin is not approved." });
  next();
}
const requirePersistentStore = (_req, res, next) => mongoose.connection.readyState === 1
  ? next() : res.status(503).json({ error: "Graded exams require persistent storage." });
router.use(noStore, requireExamOrigin, requirePersistentStore);

export function publicExam(exam) {
  return {
    examId: exam.examId, title: exam.title, instructions: exam.instructions,
    opensAt: exam.opensAt, closesAt: exam.closesAt, durationSeconds: exam.durationSeconds,
    campusNetworkRequired: exam.campusNetworkRequired,
    marksReleased: Boolean(exam.releasedAt),
    questionCount: exam.questions.length,
    totalMarks: exam.questions.reduce((total, question) => total + question.marks, 0),
  };
}

export function publicAttempt(exam, attempt) {
  const question = attempt.status === "active" ? exam.questions[attempt.index] : null;
  const answers = Array.from({ length: exam.questions.length }, (_, index) => attempt.answers[index] ?? null);
  const marked = Array.from({ length: exam.questions.length }, (_, index) => Boolean(attempt.marked?.[index]));
  const visited = Array.from({ length: exam.questions.length }, (_, index) => Boolean(attempt.visited?.[index] || index === attempt.index || index < attempt.answers.length));
  return {
    status: attempt.status, startedAt: attempt.startedAt, deadlineAt: attempt.deadlineAt,
    mode: "exam", index: attempt.index, answeredCount: answers.filter((answer) => answer !== null).length, total: exam.questions.length,
    answers, marked, visited,
    questions: exam.questions.map(({ questionId, prompt, options, marks }) => ({ questionId, prompt, options, marks })),
    warningCount: attempt.incidents?.filter((incident) => warningKinds.has(incident.kind)).length ?? 0,
    ...(question ? { question: { questionId: question.questionId, prompt: question.prompt, options: question.options, marks: question.marks } } : {}),
    ...(exam.releasedAt && attempt.status !== "active" ? { score: attempt.score, totalMarks: attempt.total } : {}),
  };
}

export function validExamInput(body) {
  if (!body || typeof body.title !== "string" || !body.title.trim() || body.title.length > 160
    || typeof body.instructions !== "string" || !body.instructions.trim() || body.instructions.length > 3000
    || !Array.isArray(body.rosterUserIds) || !body.rosterUserIds.length || body.rosterUserIds.length > 1000
    || body.rosterUserIds.some((id) => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
    || new Set(body.rosterUserIds).size !== body.rosterUserIds.length
    || !Number.isInteger(body.durationSeconds) || body.durationSeconds < 60 || body.durationSeconds > 14400
    || body.campusNetworkRequired !== true
    || !Array.isArray(body.questions) || !body.questions.length || body.questions.length > 100) return false;
  const opens = new Date(body.opensAt);
  const closes = new Date(body.closesAt);
  if (Number.isNaN(opens.getTime()) || Number.isNaN(closes.getTime()) || closes <= opens || closes <= new Date()) return false;
  return body.questions.every((question) => typeof question?.prompt === "string" && question.prompt.trim().length >= 12 && question.prompt.length <= 600
    && Array.isArray(question.options) && question.options.length >= 2 && question.options.length <= 5
    && question.options.every((option) => typeof option === "string" && option.trim() && option.length <= 240)
    && new Set(question.options.map((option) => option.trim().toLowerCase())).size === question.options.length
    && Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length
    && Number.isInteger(question.marks) && question.marks >= 1 && question.marks <= 100);
}

async function loadEnrolledExam(examId, userId) {
  return GradedExam.findOne({ examId, status: "published", rosterUserIds: userId }).lean();
}

const scoreAnswers = (exam, answers) => answers.reduce((sum, answer, index) => sum + (answer === exam.questions[index]?.answer ? exam.questions[index].marks : 0), 0);

async function loadAttempt(exam, userId) {
  let attempt = await GradedAttempt.findOne({ examId: exam.examId, userId }).lean();
  if (attempt?.status === "active" && new Date(attempt.deadlineAt) <= new Date()) {
    const now = new Date();
    const score = scoreAnswers(exam, attempt.answers);
    attempt = await GradedAttempt.findOneAndUpdate(
      { examId: exam.examId, userId, status: "active", deadlineAt: { $lte: now } },
      { $set: { status: "expired", completedAt: now, score, total: publicExam(exam).totalMarks } },
      { new: true },
    ).lean() || await GradedAttempt.findOne({ examId: exam.examId, userId }).lean();
  }
  return attempt;
}

router.post("/teacher", requireRole("teacher"), asyncHandler(async (req, res) => {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
    return res.status(503).json({ error: "Graded exam publication is unavailable until verified course enrollment is configured." });
  }
  if (!validExamInput(req.body)) return res.status(400).json({ error: "Provide valid exam rules, an enrolled roster, and 1–100 scored questions. Campus network restriction is required." });
  let ranges;
  try { ranges = parseCampusCidrs(process.env.CAMPUS_EGRESS_CIDRS); }
  catch { return res.status(503).json({ error: "Campus network policy is misconfigured." }); }
  if (!ranges.length) return res.status(503).json({ error: "Campus network policy is not configured." });
  const studentCount = await User.countDocuments({ userId: { $in: req.body.rosterUserIds }, role: "student" });
  if (studentCount !== req.body.rosterUserIds.length) return res.status(400).json({ error: "The roster contains an unknown or non-student account." });
  const exam = await GradedExam.create({
    examId: randomUUID(), ownerId: req.user.userId,
    title: req.body.title.trim(), instructions: req.body.instructions.trim(),
    rosterUserIds: req.body.rosterUserIds, opensAt: new Date(req.body.opensAt), closesAt: new Date(req.body.closesAt),
    durationSeconds: req.body.durationSeconds, campusNetworkRequired: true,
    questions: req.body.questions.map((question) => ({ questionId: randomUUID(), prompt: question.prompt.trim(), options: question.options.map((option) => option.trim()), answer: question.answer, marks: question.marks })),
  });
  res.status(201).json({ exam: publicExam(exam) });
}));

router.get("/teacher", requireRole("teacher"), asyncHandler(async (req, res) => {
  const exams = await GradedExam.find({ ownerId: req.user.userId }).sort({ createdAt: -1 }).lean();
  const counts = await GradedAttempt.aggregate([
    { $match: { examId: { $in: exams.map((exam) => exam.examId) } } },
    { $group: { _id: "$examId", count: { $sum: 1 } } },
  ]);
  const countByExam = new Map(counts.map(({ _id, count }) => [_id, count]));
  res.json({ exams: exams.map((exam) => ({ ...publicExam(exam), attemptCount: countByExam.get(exam.examId) ?? 0 })) });
}));

router.get("/teacher/:examId/attempts", requireRole("teacher"), asyncHandler(async (req, res) => {
  const exam = await GradedExam.findOne({ examId: req.params.examId, ownerId: req.user.userId }).lean();
  if (!exam) return res.status(404).json({ error: "Exam not found." });
  const attempts = await GradedAttempt.find({ examId: exam.examId }).sort({ startedAt: 1 }).lean();
  const students = await User.find({ userId: { $in: exam.rosterUserIds }, role: "student" }).select("userId name email").lean();
  const studentById = new Map(students.map((student) => [student.userId, { name: student.name, email: student.email }]));
  res.json({ exam: publicExam(exam), attempts: attempts.map((attempt) => ({
    userId: attempt.userId, student: studentById.get(attempt.userId) ?? null, status: attempt.status, startedAt: attempt.startedAt,
    deadlineAt: attempt.deadlineAt, answeredCount: attempt.answers.length,
    score: attempt.status === "active" ? null : attempt.score, total: attempt.total,
    incidents: attempt.incidents.map(({ incidentId, kind, receivedAt, decision, reviewReason, reviewedAt, reviewerId }) => ({ incidentId, kind, receivedAt, decision, reviewReason, reviewedAt, reviewerId })),
  })) });
}));

router.post("/teacher/:examId/attempts/:userId/incidents/:incidentId/review", requireRole("teacher"), asyncHandler(async (req, res) => {
  const exam = await GradedExam.findOne({ examId: req.params.examId, ownerId: req.user.userId, status: "published", releasedAt: { $exists: false } }).lean();
  if (!exam) return res.status(404).json({ error: "Unreleased exam not found." });
  const { decision, reason } = req.body ?? {};
  if (!["cleared", "concern"].includes(decision) || typeof reason !== "string" || reason.trim().length < 8 || reason.length > 1000) {
    return res.status(400).json({ error: "Record a decision and a reason of at least eight characters." });
  }
  const updated = await GradedAttempt.findOneAndUpdate(
    { examId: exam.examId, userId: req.params.userId, incidents: { $elemMatch: { incidentId: req.params.incidentId, decision: { $exists: false } } } },
    { $set: { "incidents.$.decision": decision, "incidents.$.reviewReason": reason.trim(), "incidents.$.reviewedAt": new Date(), "incidents.$.reviewerId": req.user.userId } },
    { new: true },
  ).lean();
  if (!updated) return res.status(409).json({ error: "Incident not found or already reviewed." });
  res.json({ reviewed: true });
}));

router.post("/teacher/:examId/release", requireRole("teacher"), asyncHandler(async (req, res) => {
  const exam = await GradedExam.findOne({ examId: req.params.examId, ownerId: req.user.userId, status: "published" }).lean();
  if (!exam) return res.status(404).json({ error: "Exam not found." });
  if (exam.releasedAt) return res.json({ exam: publicExam(exam) });
  const now = new Date();
  if (now < new Date(exam.closesAt)) return res.status(409).json({ error: "Wait until the exam window closes before releasing marks." });
  const attempts = await GradedAttempt.find({ examId: exam.examId }).lean();
  for (const attempt of attempts) {
    if (attempt.status === "active") {
      await GradedAttempt.updateOne(
        { examId: exam.examId, userId: attempt.userId, status: "active", deadlineAt: { $lte: now } },
        { $set: { status: "expired", completedAt: now, score: scoreAnswers(exam, attempt.answers), total: publicExam(exam).totalMarks } },
      );
    }
  }
  const current = await GradedAttempt.find({ examId: exam.examId }).lean();
  if (current.some((attempt) => attempt.status === "active" || attempt.incidents.some((incident) => incident.decision !== "cleared"))) {
    return res.status(409).json({ error: "Resolve every incident and active attempt before releasing marks. Concerns require the institutional misconduct process." });
  }
  const released = await GradedExam.findOneAndUpdate(
    { examId: exam.examId, ownerId: req.user.userId, releasedAt: { $exists: false } },
    { $set: { releasedAt: now } }, { new: true },
  ).lean();
  res.json({ exam: publicExam(released || await GradedExam.findOne({ examId: exam.examId }).lean()) });
}));

router.get("/mine", requireRole("student"), asyncHandler(async (req, res) => {
  const exams = await GradedExam.find({ rosterUserIds: req.user.userId, status: "published" }).sort({ opensAt: -1 }).lean();
  res.json({ exams: exams.map(publicExam) });
}));

router.get("/:examId", requireRole("student"), asyncHandler(async (req, res, next) => {
  const exam = await loadEnrolledExam(req.params.examId, req.user.userId);
  if (!exam) return res.status(404).json({ error: "Exam not found." });
  const sendState = async () => {
    const attempt = await loadAttempt(exam, req.user.userId);
    res.json({ exam: publicExam(exam), attempt: attempt ? publicAttempt(exam, attempt) : null });
  };
  if (exam.campusNetworkRequired) return requireCampusNetwork(req, res, () => sendState().catch(next));
  return sendState();
}));

router.post("/:examId/start", requireRole("student"), asyncHandler(async (req, res, next) => {
  const exam = await loadEnrolledExam(req.params.examId, req.user.userId);
  if (!exam) return res.status(404).json({ error: "Exam not found." });
  if (exam.campusNetworkRequired) return requireCampusNetwork(req, res, () => startExam(req, res, exam).catch(next));
  return startExam(req, res, exam);
}));

async function startExam(req, res, exam) {
  const now = new Date();
  const existing = await loadAttempt(exam, req.user.userId);
  if (existing) return res.json({ exam: publicExam(exam), attempt: publicAttempt(exam, existing) });
  if (now < new Date(exam.opensAt) || now >= new Date(exam.closesAt)) return res.status(403).json({ error: "This exam is outside its admission window." });
  const deadlineAt = new Date(Math.min(now.getTime() + exam.durationSeconds * 1000, new Date(exam.closesAt).getTime()));
  let attempt;
  try { attempt = await GradedAttempt.create({ examId: exam.examId, userId: req.user.userId, startedAt: now, deadlineAt, answers: [], marked: [], visited: [true] }); }
  catch (error) {
    if (error.code !== 11000) throw error;
    attempt = await loadAttempt(exam, req.user.userId);
  }
  res.status(201).json({ exam: publicExam(exam), attempt: publicAttempt(exam, attempt) });
}

router.post("/:examId/answer", requireRole("student"), asyncHandler(async (req, res, next) => {
  const exam = await loadEnrolledExam(req.params.examId, req.user.userId);
  if (!exam) return res.status(404).json({ error: "Exam not found." });
  if (exam.campusNetworkRequired) return requireCampusNetwork(req, res, () => answerExam(req, res, exam).catch(next));
  return answerExam(req, res, exam);
}));

async function answerExam(req, res, exam) {
  const attempt = await loadAttempt(exam, req.user.userId);
  if (!attempt) return res.status(409).json({ error: "Start the exam before answering." });
  if (attempt.status !== "active") return res.status(409).json({ error: "This exam attempt is closed.", attempt: publicAttempt(exam, attempt) });
  const question = exam.questions[attempt.index];
  if (req.body?.questionId !== question.questionId) return res.status(409).json({ error: "This question is no longer current.", attempt: publicAttempt(exam, attempt) });
  const selected = req.body?.selected;
  if (selected !== null && (!Number.isInteger(selected) || selected < 0 || selected >= question.options.length)) return res.status(400).json({ error: "Choose a valid answer or explicitly skip." });
  const nextIndex = req.body?.index ?? attempt.index;
  if (!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex >= exam.questions.length) return res.status(400).json({ error: "Choose a valid question." });
  if (req.body?.marked !== undefined && typeof req.body.marked !== "boolean") return res.status(400).json({ error: "Invalid review mark." });
  if (req.body?.submit !== undefined && req.body.submit !== true) return res.status(400).json({ error: "Invalid submit request." });
  const now = new Date();
  const answers = Array.from({ length: exam.questions.length }, (_, index) => attempt.answers[index] ?? null);
  answers[attempt.index] = selected;
  const marked = Array.from({ length: exam.questions.length }, (_, index) => Boolean(attempt.marked?.[index]));
  if (req.body?.marked !== undefined) marked[attempt.index] = req.body.marked;
  const visited = Array.from({ length: exam.questions.length }, (_, index) => Boolean(attempt.visited?.[index] || index === attempt.index));
  visited[nextIndex] = true;
  const complete = req.body?.submit === true;
  const score = complete ? scoreAnswers(exam, answers) : undefined;
  const updated = await GradedAttempt.findOneAndUpdate(
    { examId: exam.examId, userId: req.user.userId, status: "active", index: attempt.index, deadlineAt: { $gt: now } },
    { $set: { answers, marked, visited, index: nextIndex, ...(complete ? { status: "submitted", completedAt: now, score, total: publicExam(exam).totalMarks } : {}) } },
    { new: true },
  ).lean();
  if (!updated) {
    const latest = await loadAttempt(exam, req.user.userId);
    return res.status(409).json({ error: "The attempt changed or its deadline passed.", attempt: publicAttempt(exam, latest) });
  }
  res.json({ attempt: publicAttempt(exam, updated) });
}

router.post("/:examId/incident", requireRole("student"), asyncHandler(async (req, res, next) => {
  const exam = await loadEnrolledExam(req.params.examId, req.user.userId);
  if (!exam) return res.status(404).json({ error: "Exam not found." });
  if (exam.campusNetworkRequired) return requireCampusNetwork(req, res, () => recordIncident(req, res, exam).catch(next));
  return recordIncident(req, res, exam);
}));

async function recordIncident(req, res, exam) {
  if (!incidentKinds.has(req.body?.kind)) return res.status(400).json({ error: "Invalid exam incident." });
  const now = new Date();
  const updated = await GradedAttempt.findOneAndUpdate(
    { examId: exam.examId, userId: req.user.userId, status: "active", deadlineAt: { $gt: now } },
    { $push: { incidents: { incidentId: randomUUID(), kind: req.body.kind, receivedAt: now } } },
    { new: true },
  ).lean();
  if (!updated) return res.status(409).json({ error: "No active exam attempt." });
  const warningCount = updated.incidents.filter((incident) => warningKinds.has(incident.kind)).length;
  if (warningCount >= 3) {
    const submitted = await GradedAttempt.findOneAndUpdate(
      { examId: exam.examId, userId: req.user.userId, status: "active" },
      { $set: { status: "submitted", completedAt: now, score: scoreAnswers(exam, updated.answers), total: publicExam(exam).totalMarks } },
      { new: true },
    ).lean();
    return res.status(201).json({ recorded: true, attempt: publicAttempt(exam, submitted || updated) });
  }
  res.status(201).json({ recorded: true, attempt: publicAttempt(exam, updated) });
}

export default router;
