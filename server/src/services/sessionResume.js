import { questionBank, publicQuestion } from "../data/questionBank.js";
import { versionQuestion } from "./questionVersion.js";

export function sessionResumeState(session, total) {
  const answeredIds = new Set(session.responses.map((response) => response.questionId));
  const currentQuestionId = [...session.questionOrder].reverse().find((questionId) => !answeredIds.has(questionId));
  const currentQuestion = currentQuestionId
    ? session.questionSnapshots?.[currentQuestionId] || questionBank.find((question) => question.id === currentQuestionId)
    : null;
  if (!currentQuestion) return null;

  const lastResponse = session.responses.at(-1);
  const lastQuestion = lastResponse?.phase === "learning"
    ? session.questionSnapshots?.[lastResponse.questionId] || questionBank.find((question) => question.id === lastResponse.questionId)
    : null;
  const feedback = lastQuestion ? {
    correct: lastResponse.correct,
    skipped: lastResponse.skipped === true,
    explanation: lastQuestion.explanation,
    sourceLabel: lastQuestion.sourceLabel,
  } : null;
  const lastDecision = session.adaptationTrace?.at(-1);
  return {
    sessionId: session.sessionId,
    phase: session.phase,
    index: session.responses.length,
    total,
    question: publicQuestion(versionQuestion(currentQuestion)),
    selectionReason: currentQuestionId === lastDecision?.selectedQuestionId ? lastDecision.reason : null,
    feedback,
    feedbackQuestionId: feedback ? lastResponse.questionId : null,
  };
}

export function answerReplayFor(session, questionId, selected, total) {
  const existing = session.responses.find((response) => response.questionId === questionId);
  if (!existing) return { kind: "new" };
  if (existing.selected !== selected) return { kind: "conflict" };
  if (session.phase === "complete") return { kind: "complete" };
  const state = sessionResumeState(session, total);
  return state ? { kind: "replay", state } : { kind: "unavailable" };
}
