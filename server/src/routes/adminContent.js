import { Router } from "express";
import { randomUUID } from "node:crypto";
import { categories } from "../data/questionBank.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { createSource, findQuestionForReview, findSource, listCandidates, listSources, updateCandidateStatus, updateSourceStatus } from "../services/contentRepository.js";
import { buildEvaluationCsv, campusAwarenessOverview, MINIMUM_COHORT_SIZE } from "../services/analytics.js";
import { listCompletedSessions } from "../services/sessionRepository.js";
import { isQuestionQuarantined, listQuestionModeration, listQuestionReports, quarantinedQuestionIds, setQuestionModeration, setQuestionReportsStatus } from "../services/questionQualityRepository.js";
import { replayAdaptationTraces } from "../services/adaptationReplay.js";
import { recentAdminActions, recordAdminAction } from "../services/adminAudit.js";
import { archiveClassroomPost, createClassroomPost, listClassroomPosts } from "../services/classroomRepository.js";
import { createUser, listUsersByRole, userByEmail, usersByIds } from "../services/authRepository.js";
import { createCampusClass, listCampusClasses, listClassMemberIds } from "../services/classRepository.js";
import mongoose from "mongoose";
import { GradedExam } from "../models/GradedExam.js";
import { GradedAttempt } from "../models/GradedAttempt.js";
import { listScoredCompletions } from "./student.js";

const router = Router();
const categoryIds = new Set(categories.map((category) => category.id));
const startOfDay = (value) => { const date = new Date(value); date.setHours(0, 0, 0, 0); return date; };
const endOfDay = (value) => { const date = new Date(value); date.setHours(23, 59, 59, 999); return date; };
router.use(requireAdmin);

router.get("/teachers", asyncHandler(async (_req, res) => res.set("Cache-Control", "no-store").json({ teachers: await listUsersByRole("teacher") })));
router.post("/teachers", asyncHandler(async (req, res) => {
  const { name, email, password } = req.body ?? {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    || typeof password !== "string" || password.length < 12 || password.length > 128) return res.status(400).json({ error: "Enter a teacher name, valid email, and temporary password of at least 12 characters." });
  if (await userByEmail(normalizedEmail)) return res.status(409).json({ error: "An account with this email already exists." });
  const teacher = await createUser({ name: name.trim(), email: normalizedEmail, password, role: "teacher" });
  await recordAdminAction("teacher.create", "teacher", teacher.userId);
  res.status(201).set("Cache-Control", "no-store").json({ teacher });
}));
router.get("/classes", asyncHandler(async (_req, res) => {
  const classes = await listCampusClasses();
  const teachers = await usersByIds(classes.map((item) => item.ownerId));
  const rows = await Promise.all(classes.map(async ({ classId, ownerId, name, joinCode, createdAt }) => ({ classId, ownerId, name, joinCode, createdAt, teacher: teachers.get(ownerId)?.name ?? "Teacher", studentCount: (await listClassMemberIds(classId)).length })));
  res.set("Cache-Control", "no-store").json({ classes: rows });
}));
router.post("/classes", asyncHandler(async (req, res) => {
  const { name, teacherId } = req.body ?? {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120 || typeof teacherId !== "string") return res.status(400).json({ error: "Choose a teacher and enter a class name of up to 120 characters." });
  const teachers = await usersByIds([teacherId]);
  if (teachers.get(teacherId)?.role !== "teacher") return res.status(404).json({ error: "Teacher not found." });
  const classroom = await createCampusClass(teacherId, name);
  await recordAdminAction("class.create", "class", classroom.classId);
  res.status(201).set("Cache-Control", "no-store").json({ classroom });
}));
router.get("/activity", asyncHandler(async (_req, res) => {
  const [posts, classes] = await Promise.all([listClassroomPosts(true), listCampusClasses()]);
  const completions = (await Promise.all(posts.filter((post) => post.kind === "assignment" && post.classId).map((post) => listScoredCompletions(post.postId)))).flat();
  const exams = mongoose.connection.readyState === 1 ? await GradedExam.find({}).sort({ createdAt: -1 }).lean() : [];
  const attempts = mongoose.connection.readyState === 1 ? await GradedAttempt.find({ examId: { $in: exams.map((exam) => exam.examId) } }).lean() : [];
  const people = await usersByIds([...completions.map((item) => item.userId), ...attempts.map((item) => item.userId)]);
  const assignments = posts.filter((post) => post.kind === "assignment" && post.classId).map((post) => ({ postId: post.postId, title: post.title, className: classes.find((item) => item.classId === post.classId)?.name ?? "Class", submissions: completions.filter((item) => item.postId === post.postId).map((item) => ({ student: people.get(item.userId)?.name ?? "Student", score: item.score ?? null, total: item.total ?? null, items: (post.questions ?? []).map((question, index) => ({ prompt: question.prompt, options: question.options, selected: item.answers?.[index] ?? null, correct: question.answer })) })) }));
  const gradedExams = exams.map((exam) => ({ examId: exam.examId, title: exam.title, className: classes.find((item) => item.ownerId === exam.ownerId)?.name ?? "Teacher exam", questionCount: exam.questions?.length ?? 0, submissions: attempts.filter((item) => item.examId === exam.examId).map((item) => ({ student: people.get(item.userId)?.name ?? "Student", status: item.status, score: item.status === "active" ? null : item.score ?? null, total: item.total ?? null, items: item.status === "active" ? null : exam.questions.map((question, index) => ({ prompt: question.prompt, options: question.options, selected: item.answers?.[index] ?? null, correct: question.answer })), reviewSignals: (item.incidents ?? []).map(({ kind, receivedAt }) => ({ kind, receivedAt })) })) }));
  res.set("Cache-Control", "no-store").json({ assignments, exams: gradedExams });
}));

router.get("/classroom", asyncHandler(async (_req, res) => res.json({ posts: await listClassroomPosts(true) })));
router.post("/classroom", asyncHandler(async (req, res) => {
  const { kind, title, body, teacher, topic = "all", dueAt } = req.body ?? {};
  const dueDate = dueAt ? new Date(dueAt) : null;
  if (!["assignment", "announcement"].includes(kind)
    || typeof title !== "string" || !title.trim() || title.trim().length > 160
    || typeof body !== "string" || !body.trim() || body.trim().length > 3000
    || typeof teacher !== "string" || !teacher.trim() || teacher.trim().length > 100
    || !(categoryIds.has(topic) || topic === "all")
    || (dueAt && Number.isNaN(dueDate.getTime()))) {
    return res.status(400).json({ error: "Provide a post type, title, message, teacher name, valid topic, and optional due date." });
  }
  const post = await createClassroomPost({ postId: randomUUID(), kind, title: title.trim(), body: body.trim(), teacher: teacher.trim(), topic, ...(kind === "assignment" && dueDate ? { dueAt: dueDate } : {}) });
  await recordAdminAction("classroom.publish", "classroom-post", post.postId);
  res.status(201).json({ post });
}));
router.post("/classroom/:postId/archive", asyncHandler(async (req, res) => {
  const post = await archiveClassroomPost(req.params.postId);
  if (!post) return res.status(404).json({ error: "Classroom post not found." });
  await recordAdminAction("classroom.archive", "classroom-post", post.postId);
  res.json({ post });
}));

router.get("/analytics/overview", asyncHandler(async (_req, res) => res.json(await campusAwarenessOverview())));
router.get("/audit", asyncHandler(async (_req, res) => res.json({ events: await recentAdminActions() })));
router.get("/analytics/adaptation-replay", asyncHandler(async (_req, res) => {
  const cohort = await campusAwarenessOverview();
  if (cohort.suppressed) return res.json({ suppressed: true, minimumParticipants: MINIMUM_COHORT_SIZE });
  const quarantined = await quarantinedQuestionIds();
  const sessions = (await listCompletedSessions()).map((session) => ({
    ...session,
    responses: (session.responses ?? []).filter((response) => !quarantined.has(response.questionId)),
  }));
  res.set("Cache-Control", "no-store").json({ suppressed: false, minimumParticipants: MINIMUM_COHORT_SIZE, ...replayAdaptationTraces(sessions) });
}));
router.get("/analytics/evaluation.csv", asyncHandler(async (_req, res) => {
  const quarantined = await quarantinedQuestionIds();
  const sessions = (await listCompletedSessions()).map((session) => ({ ...session, responses: (session.responses ?? []).filter((response) => !quarantined.has(response.questionId)), reports: (session.reports ?? []).filter((report) => !quarantined.has(report.questionId)) }));
  const result = buildEvaluationCsv(sessions);
  if (result.suppressed) return res.status(409).json({ error: `Evaluation export requires at least ${MINIMUM_COHORT_SIZE} opted-in complete assessments.` });
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="campus-environmental-evaluation.csv"', "Cache-Control": "no-store" });
  res.send(result.csv);
}));

const reportReasons = new Set(["factual_error", "campus_policy", "ambiguous", "safety", "other"]);
router.get("/reports", asyncHandler(async (req, res) => {
  const status = req.query.status;
  if (status && !["new", "reviewed", "quarantined"].includes(status)) return res.status(400).json({ error: "Unknown report status." });
  const [reports, moderation] = await Promise.all([listQuestionReports(status), listQuestionModeration()]);
  const moderationById = new Map(moderation.map((item) => [item.questionId, item]));
  const rows = await Promise.all(reports.map(async (report) => {
    const question = await findQuestionForReview(report.questionId);
    if (!question) return null;
    const { sessionId, ...safeReport } = report;
    return { ...safeReport, reportId: report.reportId ?? report.questionId, question, moderation: moderationById.get(report.questionId) ?? null };
  }));
  res.json({ reports: rows.filter(Boolean) });
}));

router.post("/reports/:questionId/review", asyncHandler(async (req, res) => {
  const reports = await listQuestionReports();
  if (!reports.some((report) => report.questionId === req.params.questionId)) return res.status(404).json({ error: "Question report not found." });
  if (await isQuestionQuarantined(req.params.questionId)) return res.status(409).json({ error: "A quarantined question must be restored before changing its review status." });
  await setQuestionReportsStatus(req.params.questionId, "reviewed");
  res.json({ status: "reviewed" });
}));

router.post("/reports/:questionId/quarantine", asyncHandler(async (req, res) => {
  const { reason, note = "" } = req.body ?? {};
  if (!reportReasons.has(reason) || typeof note !== "string" || note.length > 500) return res.status(400).json({ error: "Provide a quarantine reason and a note of at most 500 characters." });
  if (!await findQuestionForReview(req.params.questionId)) return res.status(404).json({ error: "Question not found." });
  const moderation = await setQuestionModeration(req.params.questionId, "quarantined", reason, note.trim());
  await setQuestionReportsStatus(req.params.questionId, "quarantined");
  await recordAdminAction("question.quarantine", "question", req.params.questionId);
  res.json({ status: "quarantined", moderation });
}));

router.post("/reports/:questionId/restore", asyncHandler(async (req, res) => {
  const moderation = (await listQuestionModeration()).find((item) => item.questionId === req.params.questionId);
  if (!moderation || moderation.status !== "quarantined") return res.status(409).json({ error: "This question is not quarantined." });
  await setQuestionModeration(req.params.questionId, "cleared", moderation.reason, moderation.note);
  await setQuestionReportsStatus(req.params.questionId, "reviewed");
  await recordAdminAction("question.restore", "question", req.params.questionId);
  res.json({ status: "cleared" });
}));

router.get("/sources", asyncHandler(async (_req, res) => res.json({ sources: await listSources() })));

router.post("/sources", asyncHandler(async (req, res) => {
  const { title, url, owner, category, excerpt, effectiveDate, reviewDate } = req.body ?? {};
  const parsedUrl = typeof url === "string" ? URL.canParse(url) && new URL(url) : null;
  if (typeof title !== "string" || !title.trim() || typeof owner !== "string" || !owner.trim()
      || !(categoryIds.has(category) || category === "all") || typeof excerpt !== "string" || excerpt.trim().length < 40
      || excerpt.length > 5000 || !parsedUrl || !["https:", "http:"].includes(parsedUrl.protocol)
      || !Number.isFinite(Date.parse(effectiveDate)) || !Number.isFinite(Date.parse(reviewDate))
      || Date.parse(reviewDate) < Date.parse(effectiveDate)) {
    return res.status(400).json({ error: "Provide a title, valid URL, owner, category, 40–5000 character excerpt, and valid effective/review dates." });
  }
  const source = await createSource({ sourceId: randomUUID(), title: title.trim(), url: parsedUrl.toString(), owner: owner.trim(), category, excerpt: excerpt.trim(), effectiveDate: new Date(effectiveDate), reviewDate: new Date(reviewDate) });
  await recordAdminAction("source.create", "source", source.sourceId);
  res.status(201).json({ source });
}));

router.post("/sources/:sourceId/approve", asyncHandler(async (req, res) => {
  const source = await findSource(req.params.sourceId);
  if (!source) return res.status(404).json({ error: "Source not found." });
  if (source.status !== "draft") return res.status(409).json({ error: "Only a draft source can be approved. Add a new reviewed version if this source changed." });
  if (startOfDay(source.effectiveDate) > new Date() || endOfDay(source.reviewDate) < new Date()) return res.status(409).json({ error: "This source is outside its effective review dates." });
  const updated = await updateSourceStatus(source.sourceId, "approved");
  await recordAdminAction("source.approve", "source", source.sourceId);
  res.json({ source: updated });
}));

router.post("/sources/:sourceId/revoke", asyncHandler(async (req, res) => {
  const existing = await findSource(req.params.sourceId);
  if (!existing) return res.status(404).json({ error: "Source not found." });
  if (existing.status !== "approved") return res.status(409).json({ error: "Only an approved source can be revoked." });
  const source = await updateSourceStatus(req.params.sourceId, "expired");
  await recordAdminAction("source.revoke", "source", source.sourceId);
  res.json({ source });
}));

router.post("/candidates/generate", asyncHandler(async (_req, res) => {
  res.status(410).json({ error: "The legacy candidate generator is disconnected. Teachers generate Bloom quizzes from class notes through the EcoGyaan AI service." });
}));

router.get("/candidates", asyncHandler(async (req, res) => {
  const status = req.query.status;
  if (status && !["pending_review", "approved", "rejected", "stale"].includes(status)) return res.status(400).json({ error: "Unknown candidate status." });
  res.json({ candidates: await listCandidates(status) });
}));

router.post("/candidates/:candidateId/approve", asyncHandler(async (req, res) => {
  const candidate = (await listCandidates()).find((item) => item.candidateId === req.params.candidateId);
  if (!candidate) return res.status(404).json({ error: "Candidate not found." });
  if (candidate.status !== "pending_review") return res.status(409).json({ error: "Only a pending candidate can be approved." });
  const checks = req.body?.reviewChecklist;
  const requiredChecks = ["sourceSupported", "oneDefensibleAnswer", "clearAndAppropriate"];
  if (!checks || requiredChecks.some((key) => checks[key] !== true)) return res.status(400).json({ error: "Confirm source support, one defensible answer, and clear, appropriate wording before approval." });
  const currentSources = await Promise.all(candidate.sourceIds.map((id) => findSource(id)));
  const valid = currentSources.every((source, index) => source && source.status === "approved"
    && source.version === candidate.sourceSnapshots[index]?.version
    && startOfDay(source.effectiveDate) <= new Date() && endOfDay(source.reviewDate) >= new Date());
  if (!valid) {
    await updateCandidateStatus(candidate.candidateId, "stale");
    return res.status(409).json({ error: "A source changed or expired. Generate a fresh candidate before review." });
  }
  const updated = await updateCandidateStatus(candidate.candidateId, "approved", Object.fromEntries(requiredChecks.map((key) => [key, true])));
  await recordAdminAction("candidate.approve", "candidate", candidate.candidateId);
  res.json({ candidate: updated });
}));

router.post("/candidates/:candidateId/reject", asyncHandler(async (req, res) => {
  const existing = (await listCandidates()).find((item) => item.candidateId === req.params.candidateId);
  if (!existing) return res.status(404).json({ error: "Candidate not found." });
  if (existing.status !== "pending_review") return res.status(409).json({ error: "Only a pending candidate can be rejected." });
  const candidate = await updateCandidateStatus(req.params.candidateId, "rejected");
  await recordAdminAction("candidate.reject", "candidate", req.params.candidateId);
  res.json({ candidate });
}));

export default router;
