import { Router } from "express";
import { randomUUID } from "node:crypto";
import { categories, questionBank } from "../data/questionBank.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { approvedSourcesFor, createCandidate, createSource, findQuestionForReview, findSource, listCandidates, listSources, updateCandidateStatus, updateSourceStatus } from "../services/contentRepository.js";
import { buildEvaluationCsv, campusAwarenessOverview, MINIMUM_COHORT_SIZE } from "../services/analytics.js";
import { listCompletedSessions } from "../services/sessionRepository.js";
import { isQuestionQuarantined, listQuestionModeration, listQuestionReports, quarantinedQuestionIds, setQuestionModeration, setQuestionReportsStatus } from "../services/questionQualityRepository.js";
import { isNearDuplicate } from "../services/questionSimilarity.js";
import { versionQuestion } from "../services/questionVersion.js";
import { replayAdaptationTraces } from "../services/adaptationReplay.js";
import { recentAdminActions, recordAdminAction } from "../services/adminAudit.js";
import { findConcept } from "../data/curriculum.js";
import { archiveClassroomPost, createClassroomPost, listClassroomPosts } from "../services/classroomRepository.js";

const router = Router();
const categoryIds = new Set(categories.map((category) => category.id));
const labelFor = (id) => categories.find((category) => category.id === id)?.label;
const startOfDay = (value) => { const date = new Date(value); date.setHours(0, 0, 0, 0); return date; };
const endOfDay = (value) => { const date = new Date(value); date.setHours(23, 59, 59, 999); return date; };
router.use(requireAdmin);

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

router.post("/candidates/generate", asyncHandler(async (req, res) => {
  const { category, concept, difficulty } = req.body ?? {};
  const conceptEntry = findConcept(category, concept);
  if (!categoryIds.has(category) || !conceptEntry || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 3) {
    return res.status(400).json({ error: "Provide a category, concept, and difficulty from 1 to 3." });
  }
  const sources = (await approvedSourcesFor(category)).slice(0, 5);
  if (!sources.length) return res.status(409).json({ error: "No approved, current source excerpts are available for this category." });
  const recentCandidates = (await listCandidates()).filter((item) => item.category === category && ["pending_review", "approved"].includes(item.status)).slice(0, 10);
  const recentPrompts = [...questionBank.filter((item) => item.category === category).map((item) => item.prompt), ...recentCandidates.map((item) => item.prompt)].slice(-10);
  const generatorUrl = process.env.GENERATOR_URL || "http://127.0.0.1:8001";
  let response;
  try {
    response = await fetch(`${generatorUrl.replace(/\/$/, "")}/generate`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Request-ID": req.requestId },
      body: JSON.stringify({ category, category_label: labelFor(category), concept, concept_label: conceptEntry.label,
        allowed_misconception_tags: conceptEntry.misconceptions.map((item) => item.tag), difficulty,
        sources: sources.map((source) => ({ source_id: source.sourceId, title: source.title, text: source.excerpt })), recent_prompts: recentPrompts }),
      signal: AbortSignal.timeout(28000),
    });
  } catch (error) {
    console.warn(`generator_request_failed request_id=${req.requestId} error_type=${error.name || "Error"}`);
    return res.status(503).json({ error: "The question generator is unavailable. Try again later.", requestId: req.requestId });
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const status = response.status >= 500 ? 502 : response.status;
    return res.status(status).json({ error: body?.detail || "The question generator could not create a candidate.", requestId: req.requestId });
  }
  if (!body || typeof body !== "object") return res.status(502).json({ error: "The generator returned an invalid response.", requestId: req.requestId });
  const generated = body.candidate || body;
  const question = generated?.question || generated;
  const sourceIds = question?.source_ids || question?.sourceIds || generated?.source_ids || generated?.sourceIds || sources.map((source) => source.sourceId);
  const optionMisconceptions = question?.option_misconceptions || question?.optionMisconceptions;
  if (!question || typeof question.prompt !== "string" || question.prompt.trim().length < 12 || question.prompt.length > 600
      || !Array.isArray(question.options) || question.options.length < 3 || question.options.length > 5
      || question.options.some((option) => typeof option !== "string" || option.trim().length < 1 || option.length > 240)
      || new Set(question.options.map((option) => option.trim().toLowerCase())).size !== question.options.length || !Number.isInteger(question.answer)
      || question.answer < 0 || question.answer >= question.options.length || typeof question.explanation !== "string"
      || question.explanation.trim().length < 12 || question.explanation.length > 1200
      || !Array.isArray(optionMisconceptions) || optionMisconceptions.length !== question.options.length
      || optionMisconceptions[question.answer] !== null
      || optionMisconceptions.some((tag) => tag !== null && (!conceptEntry.misconceptions.some((item) => item.tag === tag)))) {
    return res.status(502).json({ error: "The generator returned a question that failed structural validation.", requestId: req.requestId });
  }
  if (isNearDuplicate(question.prompt, recentPrompts)) return res.status(409).json({ error: "The generator returned a question too similar to a recent item. Change the concept or try again for a distinct item.", requestId: req.requestId });
  if (!Array.isArray(sourceIds) || !sourceIds.length || new Set(sourceIds).size !== sourceIds.length || sourceIds.some((id) => !sources.some((source) => source.sourceId === id))) {
    return res.status(502).json({ error: "The generator returned references outside the approved source set.", requestId: req.requestId });
  }
  if (question.category !== category || question.concept !== concept || question.difficulty !== difficulty) {
    return res.status(502).json({ error: "The generator returned metadata that does not match the requested category, concept, or difficulty.", requestId: req.requestId });
  }
  const snapshots = sourceIds.map((id) => sources.find((source) => source.sourceId === id)).map((source) => ({ sourceId: source.sourceId, version: source.version, title: source.title, url: source.url, excerpt: source.excerpt }));
  const questionId = `gen-${randomUUID()}`;
  const model = generated.model || body.model || "configured-provider";
  const promptVersion = body.prompt_version || "campus-question-v1";
  const finalConcept = generated.concept || concept;
  const finalDifficulty = generated.difficulty || difficulty;
  const sourceLabel = `Campus source${snapshots.length === 1 ? "" : "s"} · ${snapshots.map((source) => source.title).join(", ")}`;
  const { option_misconceptions: _rawOptionMisconceptions, ...questionFields } = question;
  const questionVersion = versionQuestion({ id: questionId, category, concept: finalConcept, difficulty: finalDifficulty, ...questionFields, optionMisconceptions, sourceLabel, sourceIds, sourceSnapshots: snapshots, model, promptVersion }).questionVersion;
  const candidate = await createCandidate({ candidateId: randomUUID(), questionId, questionVersion, promptVersion, category, concept: finalConcept, difficulty: finalDifficulty,
    prompt: question.prompt, options: question.options, answer: question.answer, explanation: question.explanation,
    misconception: optionMisconceptions.filter(Boolean).join(", ") || "No option-specific misconception tag",
    optionMisconceptions, sourceIds, sourceSnapshots: snapshots, model });
  await recordAdminAction("candidate.generate", "candidate", candidate.candidateId);
  res.status(201).json({ candidate, reviewRequired: true, requestId: req.requestId });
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
