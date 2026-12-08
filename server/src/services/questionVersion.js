import { createHash } from "node:crypto";

export function versionQuestion(question) {
  if (question.questionVersion) return question;
  const material = {
    assessmentRole: question.assessmentRole,
    category: question.category,
    concept: question.concept,
    difficulty: question.difficulty,
    prompt: question.prompt,
    options: question.options,
    answer: question.answer,
    explanation: question.explanation,
    learningObjective: question.learningObjective,
    optionMisconceptions: question.optionMisconceptions,
    sourceLabel: question.sourceLabel,
    sourceIds: question.sourceIds,
    sourceSnapshots: question.sourceSnapshots,
    model: question.model,
    promptVersion: question.promptVersion,
  };
  const questionVersion = createHash("sha256").update(JSON.stringify(material)).digest("hex").slice(0, 16);
  return { ...question, questionVersion };
}
