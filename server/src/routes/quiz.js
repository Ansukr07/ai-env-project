import { Router } from "express";
import { randomUUID } from "node:crypto";
import { categories, questionBank, publicQuestion } from "../data/questionBank.js";
import { approvedGeneratedQuestions, learningResourcesFor } from "../services/contentRepository.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { ADAPTATION_POLICY_VERSION, BASELINE_LENGTH, BASELINE_QUESTIONS_PER_CATEGORY, chooseAdaptiveDecision, LEARNING_END, pickInitialQuestion, pickPostAssessmentQuestion, resultSummary, SESSION_LENGTH } from "../services/adaptive.js";
import { deleteSession, getSession, listSessionsForUser, saveSession } from "../services/sessionRepository.js";
import { answerReplayFor, sessionResumeState } from "../services/sessionResume.js";
import { isQuestionQuarantined, quarantinedQuestionIds, recordQuestionReport } from "../services/questionQualityRepository.js";
import { versionQuestion } from "../services/questionVersion.js";
import { curriculum } from "../data/curriculum.js";
import { misconceptionForAnswer } from "../services/distractorDiagnosis.js";
import { teacherQuestionsForPractice } from "../services/teacherQuestionRepository.js";
import { requireRole } from "../middleware/auth.js";
import { loadAiInsight } from "../services/aiInsight.js";
import { listStudentClasses } from "../services/classRepository.js";

const practiceQuestions = async (userId) => [...await approvedGeneratedQuestions(), ...await teacherQuestionsForPractice((await listStudentClasses(userId)).map((item) => item.classId))];

const router = Router();
const buildResults = async (session) => {
  const blocked = await quarantinedQuestionIds();
  const responses = session.responses.filter((response) => !blocked.has(response.questionId));
  const results = resultSummary(responses);
  results.excludedQuarantinedResponses = session.responses.length - responses.length;
  const targets = results.categories.filter((item) => item.baselineAnswered >= BASELINE_QUESTIONS_PER_CATEGORY && item.baselineMastery < 70).map((item) => item.id);
  results.resources = await learningResourcesFor(targets);
  results.aiInsight = await loadAiInsight(responses, session.questionSnapshots ?? {});
  return results;
};

async function replaceQuarantinedCurrentQuestion(session, questionId) {
  const blocked = await quarantinedQuestionIds();
  if (!blocked.has(questionId)) return null;
  const currentIndex = session.questionOrder.lastIndexOf(questionId);
  if (currentIndex < 0 || currentIndex !== session.questionOrder.length - 1) return null;
  const usedIds = session.questionOrder.slice(0, -1);
  let adaptiveSelection = null;
  const selectedQuestion = session.phase === "baseline"
    ? pickInitialQuestion(usedIds, [...blocked])
    : session.phase === "learning"
      ? (adaptiveSelection = chooseAdaptiveDecision(session.responses, usedIds, await practiceQuestions(session.ownerId), [...blocked]))?.question
      : session.phase === "post"
        ? pickPostAssessmentQuestion(usedIds, [...blocked], session.responses)
        : null;
  const nextQuestion = selectedQuestion ? versionQuestion(selectedQuestion) : null;
  if (!nextQuestion) return { unavailable: true };
  session.qualityTrace = [...(session.qualityTrace || []), { questionId, replacementQuestionId: nextQuestion.id, phase: session.phase, reason: "question-quarantined", recordedAt: new Date() }];
  session.questionOrder = [...usedIds, nextQuestion.id];
  session.questionSnapshots = { ...(session.questionSnapshots || {}), [nextQuestion.id]: nextQuestion };
  if (adaptiveSelection) session.adaptationTrace = [...(session.adaptationTrace || []), { decisionType: "quarantine-replacement", usedQuestionIds: usedIds, afterResponseCount: session.responses.length, ...adaptiveSelection.decision, reason: "content-quarantined", selectedQuestionId: nextQuestion.id, replacedQuestionId: questionId, recordedAt: new Date() }];
  return { question: nextQuestion, index: session.responses.length };
}

router.get("/meta", (_req, res) => res.json({ categories, curriculum, sessionLength: SESSION_LENGTH, baselineLength: BASELINE_LENGTH, baselineQuestionsPerCategory: BASELINE_QUESTIONS_PER_CATEGORY }));
router.use(requireRole("student"));
router.get("/mine", asyncHandler(async (req, res) => {
  const sessions = await listSessionsForUser(req.user.userId);
  res.set("Cache-Control", "no-store").json({ sessions: await Promise.all(sessions.map(async (session) => ({
    sessionId: session.sessionId, phase: session.phase, index: session.responses.length, total: SESSION_LENGTH, createdAt: session.createdAt,
    ...(session.phase === "complete" ? { results: await buildResults(session) } : {}),
  }))) });
}));

router.post("/start", asyncHandler(async (req, res) => {
  const sessionId = randomUUID();
  const selectedFirstQuestion = pickInitialQuestion([], [...await quarantinedQuestionIds()]);
  if (!selectedFirstQuestion) return res.status(503).json({ error: "No reviewed starting question is currently available. Please try again later." });
  const firstQuestion = versionQuestion(selectedFirstQuestion);
  const session = { sessionId, ownerId: req.user.userId, phase: "baseline", responses: [], questionOrder: [firstQuestion.id], questionSnapshots: { [firstQuestion.id]: firstQuestion }, reports: [], policyVersion: ADAPTATION_POLICY_VERSION, consented: req.body?.aggregateConsent === true, createdAt: new Date() };
  await saveSession(session);
  res.status(201).json({ sessionId, phase: session.phase, index: 0, total: SESSION_LENGTH, question: publicQuestion(firstQuestion), message: `We’ll begin with ${BASELINE_QUESTIONS_PER_CATEGORY} questions from each topic to get a balanced starting point.` });
}));

router.get("/:sessionId/resume", asyncHandler(async (req, res) => {
  const session = await getSession(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "This assignment is no longer available. You can start a new one." });
  if (session.ownerId !== req.user.userId) return res.status(404).json({ error: "Assignment not found." });
  if (session.phase === "complete") {
    return res.json({ sessionId: session.sessionId, phase: "complete", index: session.responses.length, total: SESSION_LENGTH, results: await buildResults(session) });
  }

  let resumeState = sessionResumeState(session, SESSION_LENGTH);
  if (!resumeState) return res.status(409).json({ error: "The next question could not be restored. You can start a new assignment." });
  if (await isQuestionQuarantined(resumeState.question.id)) {
    const replacement = await replaceQuarantinedCurrentQuestion(session, resumeState.question.id);
    if (!replacement?.question) return res.status(503).json({ error: "A question in this assignment was withdrawn and no reviewed replacement is available yet. Keep this assignment saved and try again later." });
    await saveSession(session);
    resumeState = sessionResumeState(session, SESSION_LENGTH);
    resumeState.selectionReason = "content-quarantined";
    resumeState.notice = "A reported question was withdrawn. A reviewed replacement is ready.";
  }
  return res.json(resumeState);
}));

router.delete("/:sessionId", asyncHandler(async (req, res) => {
  const sessionId = req.params.sessionId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
    return res.status(400).json({ error: "This assignment code is invalid." });
  }
  const session = await getSession(sessionId);
  if (!session) return res.status(404).json({ error: "This assignment is already deleted or no longer available." });
  if (session.ownerId !== req.user.userId) return res.status(404).json({ error: "Assignment not found." });
  try {
    await deleteSession(sessionId);
  } catch (error) {
    if (error.code === "SESSION_STORAGE_UNAVAILABLE") {
      return res.status(503).json({ error: error.message, recovery: "Keep this page open and try again when storage is available." });
    }
    throw error;
  }
  res.status(204).end();
}));

router.post("/:sessionId/report", asyncHandler(async (req, res) => {
  const session = await getSession(req.params.sessionId);
  if (session && session.ownerId !== req.user.userId) return res.status(404).json({ error: "Assignment not found." });
  const questionId = req.body?.questionId;
  if (!session || !session.questionOrder.includes(questionId)) return res.status(404).json({ error: "We couldn’t find that question in this assignment." });
  if (session.reports?.some((report) => report.questionId === questionId)) return res.json({ received: true });
  const report = await recordQuestionReport({ sessionId: session.sessionId, questionId, reason: "unclear", ...(session.expiresAt ? { expiresAt: session.expiresAt } : {}) });
  session.reports = [...(session.reports || []), { questionId, reason: "unclear", createdAt: report.createdAt }];
  await saveSession(session);
  res.status(201).json({ received: true });
}));

router.post("/:sessionId/answer", asyncHandler(async (req, res) => {
  const session = await getSession(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found", recovery: "Start a new assessment to continue." });
  if (session.ownerId !== req.user.userId) return res.status(404).json({ error: "Assignment not found." });
  const { questionId, selected, confidence, elapsedMs, skip } = req.body ?? {};
  const skipped = skip === true;
  if (typeof questionId !== "string" || (skipped ? selected !== undefined && selected !== null : !Number.isInteger(selected))) {
    return res.status(400).json({ error: "Choose one of the available answers." });
  }
  const savedCurrent = session.phase === "complete" ? null : sessionResumeState(session, SESSION_LENGTH)?.question;
  if (savedCurrent && await isQuestionQuarantined(savedCurrent.id)) {
    const replacedQuestionId = savedCurrent.id;
    const replacement = await replaceQuarantinedCurrentQuestion(session, replacedQuestionId);
    if (!replacement?.question) return res.status(503).json({ error: "This question was withdrawn and no reviewed replacement is available yet. Your answer has not been recorded; keep this assignment saved and try again later." });
    await saveSession(session);
    if (questionId === replacedQuestionId) return res.status(409).json({ error: "A reviewer withdrew this question before your answer was recorded. A replacement is ready below.", phase: session.phase, index: replacement.index, total: SESSION_LENGTH, replacementQuestion: publicQuestion(replacement.question), selectionReason: "content-quarantined" });
  }
  const replay = answerReplayFor(session, questionId, skipped ? null : selected, SESSION_LENGTH);
  if (replay.kind === "conflict") return res.status(409).json({ error: "A different answer was already saved for this question. Resume the assignment to continue." });
  if (replay.kind === "complete") return res.json({ phase: "complete", feedback: null, results: await buildResults(session) });
  if (replay.kind === "replay") return res.json(replay.state);
  if (replay.kind === "unavailable") return res.status(409).json({ error: "The saved next question could not be restored. Resume the assignment to continue." });
  if (session.phase === "complete") return res.status(409).json({ error: "This assessment is already complete." });

  const expectedQuestionId = session.questionOrder.at(-1);
  if (questionId !== expectedQuestionId || (!skipped && !Number.isInteger(selected))) {
    return res.status(400).json({ error: "That answer does not match the current question." });
  }
  const generatedQuestions = session.phase === "learning" ? await practiceQuestions(session.ownerId) : [];
  const selectedQuestion = session.questionSnapshots?.[questionId]
    || questionBank.find((item) => item.id === questionId)
    || generatedQuestions.find((item) => item.id === questionId);
  const question = selectedQuestion ? versionQuestion(selectedQuestion) : null;
  if (!question || (!skipped && (selected < 0 || selected >= question.options.length))) return res.status(400).json({ error: "Choose one of the available answers." });
  const answeredPhase = session.phase;
  const validConfidence = Number.isInteger(confidence) && confidence >= 1 && confidence <= 3 ? confidence : undefined;
  session.questionSnapshots = { ...(session.questionSnapshots || {}), [questionId]: question };
  const response = { questionId, questionVersion: question.questionVersion, policyVersion: session.policyVersion, category: question.category, concept: question.concept, misconception: misconceptionForAnswer(question, selected, skipped), phase: answeredPhase, selected: skipped ? null : selected, skipped, correct: !skipped && selected === question.answer, sourceLabel: question.sourceLabel, confidence: skipped ? undefined : validConfidence, elapsedMs: Number.isFinite(elapsedMs) ? elapsedMs : undefined, createdAt: new Date() };
  session.responses.push(response);
  const answered = session.responses.length;
  const nextPhase = answered < BASELINE_LENGTH ? "baseline" : answered < LEARNING_END ? "learning" : answered < SESSION_LENGTH ? "post" : "complete";
  session.phase = nextPhase;

  if (nextPhase === "complete") {
    await saveSession(session);
    return res.json({ phase: "complete", feedback: answeredPhase === "learning" ? { correct: response.correct, skipped: response.skipped, explanation: question.explanation, sourceLabel: question.sourceLabel } : null, results: await buildResults(session) });
  }

  const adaptiveSelection = nextPhase === "learning"
    ? chooseAdaptiveDecision(session.responses, session.questionOrder, await practiceQuestions(session.ownerId), [...await quarantinedQuestionIds()])
    : null;
  const nextSelectedQuestion = nextPhase === "baseline"
    ? pickInitialQuestion(session.questionOrder, [...await quarantinedQuestionIds()])
    : nextPhase === "learning"
      ? adaptiveSelection?.question
      : pickPostAssessmentQuestion(session.questionOrder, [...await quarantinedQuestionIds()], session.responses);
  const nextQuestion = nextSelectedQuestion ? versionQuestion(nextSelectedQuestion) : null;
  if (!nextQuestion) {
    session.phase = "complete";
    await saveSession(session);
    return res.json({ phase: "complete", results: await buildResults(session), message: "The question bank is complete. Your results include the topics covered." });
  }
  session.questionOrder.push(nextQuestion.id);
  session.questionSnapshots = { ...(session.questionSnapshots || {}), [nextQuestion.id]: nextQuestion };
  if (adaptiveSelection) {
    session.adaptationTrace = [...(session.adaptationTrace || []), { decisionType: "adaptive-selection", usedQuestionIds: [...session.questionOrder].slice(0, -1), afterResponseCount: answered, ...adaptiveSelection.decision, selectedQuestionId: nextQuestion.id, recordedAt: new Date() }];
  }
  await saveSession(session);
  const { candidatePoolSnapshot, ...publicAdaptation } = adaptiveSelection?.decision ?? {};
  res.json({
    phase: nextPhase,
    index: answered,
    total: SESSION_LENGTH,
    feedback: answeredPhase === "learning" ? { correct: response.correct, skipped: response.skipped, explanation: question.explanation, sourceLabel: question.sourceLabel } : null,
    question: publicQuestion(nextQuestion),
    selectionReason: adaptiveSelection?.decision.reason ?? null,
    adaptation: adaptiveSelection ? publicAdaptation : null,
  });
}));

export default router;
