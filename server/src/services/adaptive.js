import { categories, questionBank } from "../data/questionBank.js";
import { findConcept, findMisconception } from "../data/curriculum.js";

export const BASELINE_QUESTIONS_PER_CATEGORY = 3;
export const BASELINE_LENGTH = categories.length * BASELINE_QUESTIONS_PER_CATEGORY;
export const LEARNING_LENGTH = categories.length;
export const POST_QUESTIONS_PER_CATEGORY = 3;
export const POST_LENGTH = categories.length * POST_QUESTIONS_PER_CATEGORY;
export const LEARNING_END = BASELINE_LENGTH + LEARNING_LENGTH;
export const SESSION_LENGTH = BASELINE_LENGTH + LEARNING_LENGTH + POST_LENGTH;
export const ADAPTATION_POLICY_VERSION = "adaptive-v4";

export function pickInitialQuestion(usedIds = [], excludedIds = []) {
  const unavailable = new Set([...usedIds, ...excludedIds]);
  const candidates = questionBank.filter((question) => !["post", "practice"].includes(question.assessmentRole) && !unavailable.has(question.id));
  const usedCounts = new Map(categories.map((category) => [category.id, 0]));
  for (const id of usedIds) {
    const question = questionBank.find((item) => item.id === id);
    if (question) usedCounts.set(question.category, usedCounts.get(question.category) + 1);
  }
  const availableCategories = new Set(candidates.map((question) => question.category));
  const minimumCount = Math.min(...[...availableCategories].map((id) => usedCounts.get(id) ?? 0));
  const nextCategory = categories.find((category) => availableCategories.has(category.id) && (usedCounts.get(category.id) ?? 0) === minimumCount);
  return candidates.find((question) => question.category === nextCategory?.id);
}

export function categoryStats(responses) {
  return categories.map((category) => {
    const relevant = responses.filter((response) => response.category === category.id);
    const scored = relevant.filter((response) => !response.skipped);
    const correct = scored.filter((response) => response.correct).length;
    const baselineResponses = relevant.filter((response) => response.phase === "baseline");
    const baseline = baselineResponses.filter((response) => !response.skipped);
    const post = scored.filter((response) => response.phase === "post");
    const totalCount = scored.length;
    const standardError = totalCount ? Math.sqrt((0.5 * 0.5) / totalCount) * 1.96 : null;
    const mastery = totalCount ? Math.round((correct / totalCount) * 100) : null;
    const baselineMastery = baseline.length ? Math.round((baseline.filter((response) => response.correct).length / baseline.length) * 100) : null;
    const baselineStandardError = baseline.length ? Math.sqrt((0.5 * 0.5) / baseline.length) * 1.96 : null;
    const confidenceResponses = scored.filter((response) => Number.isInteger(response.confidence) && response.confidence >= 1 && response.confidence <= 3);
    const meanResponseConfidence = confidenceResponses.length
      ? Math.round((confidenceResponses.reduce((sum, response) => sum + response.confidence, 0) / confidenceResponses.length) * 10) / 10
      : null;
    const misconceptions = relevant.filter((response) => !response.correct && response.misconception)
      .reduce((counts, response) => ({ ...counts, [response.misconception]: (counts[response.misconception] || 0) + 1 }), {});
    const repeatedMisconception = Object.entries(misconceptions).sort((a, b) => b[1] - a[1])[0];
    return {
      ...category,
      answered: totalCount,
      baselineAnswered: baseline.length,
      baselineMinimumAnswers: BASELINE_QUESTIONS_PER_CATEGORY,
      baselineMastery,
      baselineConfidence: baseline.length < BASELINE_QUESTIONS_PER_CATEGORY ? "more questions needed" : baseline.length < 5 ? "early signal" : "still a small sample",
      baselineUncertainty: baseline.length ? { lower: Math.max(0, Math.round((baselineMastery / 100) * 100 - baselineStandardError * 100)), upper: Math.min(100, Math.round((baselineMastery / 100) * 100 + baselineStandardError * 100)) } : null,
      skipped: relevant.filter((response) => response.skipped).length,
      correct,
      mastery,
      meanResponseConfidence,
      confidence: totalCount < 3 ? "more questions needed" : totalCount < 5 ? "early signal" : "still a small sample",
      uncertainty: totalCount ? { lower: Math.max(0, Math.round((correct / totalCount) * 100 - standardError * 100)), upper: Math.min(100, Math.round((correct / totalCount) * 100 + standardError * 100)) } : null,
      baselineScore: baselineMastery,
      postScore: post.length ? Math.round((post.filter((response) => response.correct).length / post.length) * 100) : null,
      misconception: totalCount >= 2 && repeatedMisconception?.[1] >= 2
        ? {
          tag: repeatedMisconception[0],
          label: findMisconception(category.id, repeatedMisconception[0])?.label ?? repeatedMisconception[0].replaceAll("-", " "),
          concept: findMisconception(category.id, repeatedMisconception[0])?.conceptLabel ?? null,
          occurrences: repeatedMisconception[1],
        }
        : null,
    };
  });
}

export function difficultyTargetFor(mastery) {
  if (mastery == null || mastery < 35) return 1;
  if (mastery >= 75) return 3;
  return 2;
}

function rankAdaptiveCandidates(responses, candidates) {
  const stats = categoryStats(responses);
  return candidates.map((question) => {
    const stat = stats.find((item) => item.id === question.category);
    const topicScore = stat?.mastery == null ? 0 : 100 - stat.mastery;
    const evidenceBonus = stat?.answered === 0 ? 100 : stat?.answered === 1 ? 35 : stat?.answered === 2 ? 12 : 0;
    const uncertaintyBonus = stat?.meanResponseConfidence == null ? 0 : Math.max(0, 3 - stat.meanResponseConfidence) * 12;
    const recent = responses.slice(-2).some((item) => item.category === question.category);
    return { question, score: topicScore + evidenceBonus + uncertaintyBonus, recent };
  }).sort((a, b) => b.score - a.score || Number(a.recent) - Number(b.recent) || a.question.id.localeCompare(b.question.id));
}

function chooseFromRanked(responses, ranked) {
  const selected = ranked[0]?.question;
  if (!selected) return null;
  const stats = categoryStats(responses);
  const stat = stats.find((item) => item.id === selected.category);
  const targetDifficulty = difficultyTargetFor(stat?.mastery);
  const sameCategory = ranked.filter(({ question }) => question.category === selected.category);
  return sameCategory.sort((a, b) => Math.abs(a.question.difficulty - targetDifficulty) - Math.abs(b.question.difficulty - targetDifficulty)
    || b.score - a.score
    || a.question.id.localeCompare(b.question.id))[0]?.question ?? selected;
}

function availableAdaptiveQuestions(usedIds, generatedQuestions = [], excludedIds = []) {
  return [
    ...questionBank.filter((question) => question.assessmentRole !== "post"),
    ...generatedQuestions,
  ].filter((question) => !usedIds.includes(question.id) && !excludedIds.includes(question.id));
}

function adaptiveDecisionFor(responses, question) {
  if (!question) return null;
  const stats = categoryStats(responses);
  const category = stats.find((item) => item.id === question.category);
  const lowEvidence = category.answered < 2;
  const weak = category.mastery !== null && category.mastery < 70;
  const lowConfidence = category.meanResponseConfidence !== null && category.meanResponseConfidence <= 1.5;
  const targetDifficulty = difficultyTargetFor(category.mastery);
  return {
    question,
    decision: {
      policyVersion: ADAPTATION_POLICY_VERSION,
      category: question.category,
      difficulty: question.difficulty,
      reason: lowEvidence ? "sample-more" : weak ? "address-lower-scoring-topic" : lowConfidence ? "follow-low-confidence" : "maintain-topic-coverage",
      observedCategoryAnswers: category.answered,
      observedCategoryScore: category.mastery,
      skippedCategoryQuestions: category.skipped,
      meanResponseConfidence: category.meanResponseConfidence,
      selectedDifficulty: question.difficulty,
      targetDifficulty,
      difficultyMatched: question.difficulty === targetDifficulty,
    },
  };
}

export function chooseAdaptiveQuestion(responses, usedIds, generatedQuestions = [], excludedIds = []) {
  const pool = availableAdaptiveQuestions(usedIds, generatedQuestions, excludedIds);
  return chooseFromRanked(responses, rankAdaptiveCandidates(responses, pool));
}

export function replayAdaptiveDecision(responses, candidatePool) {
  const question = chooseFromRanked(responses, rankAdaptiveCandidates(responses, candidatePool));
  return adaptiveDecisionFor(responses, question);
}

export function chooseAdaptiveDecision(responses, usedIds, generatedQuestions = [], excludedIds = []) {
  const candidatePool = availableAdaptiveQuestions(usedIds, generatedQuestions, excludedIds);
  const replay = replayAdaptiveDecision(responses, candidatePool);
  if (!replay) return null;
  return {
    ...replay,
    decision: {
      ...replay.decision,
      candidatePoolSize: candidatePool.length,
      candidatePoolSnapshot: candidatePool.map(({ id, category, difficulty }) => ({ id, category, difficulty })),
    },
  };
}

export function pickPostAssessmentQuestion(usedIds = [], excludedIds = [], responses = []) {
  const completedPostIds = new Set([
    ...usedIds.filter((id) => questionBank.find((question) => question.id === id)?.assessmentRole === "post"),
    ...responses.filter((item) => item.phase === "post").map((item) => item.questionId),
  ]);
  const completedCounts = new Map(categories.map((category) => [category.id, [...completedPostIds].filter((id) => questionBank.find((question) => question.id === id)?.category === category.id).length]));
  const availableIds = new Set(questionBank.filter((question) => question.assessmentRole === "post" && !completedPostIds.has(question.id) && !usedIds.includes(question.id) && !excludedIds.includes(question.id)).map((question) => question.id));
  const nextCategory = categories.find((category) => completedCounts.get(category.id) < POST_QUESTIONS_PER_CATEGORY
    && questionBank.some((question) => question.category === category.id && availableIds.has(question.id)));
  const available = questionBank.filter((question) => question.category === nextCategory?.id
    && !usedIds.includes(question.id) && !excludedIds.includes(question.id));
  return available.find((question) => question.assessmentRole === "post")
    ?? available.find((question) => question.assessmentRole !== "post");
}

export function resultSummary(responses) {
  const scoredResponses = responses.filter((response) => !response.skipped);
  const baseline = scoredResponses.filter((response) => response.phase === "baseline");
  const post = scoredResponses.filter((response) => response.phase === "post");
  const scoreOf = (items) => items.length ? Math.round((items.filter((response) => response.correct).length / items.length) * 100) : null;
  const totalCorrect = scoredResponses.filter((response) => response.correct).length;
  return {
    score: scoredResponses.length ? Math.round((totalCorrect / scoredResponses.length) * 100) : null,
    scoreBefore: scoreOf(baseline),
    scoreAfter: scoreOf(post),
    changePoints: scoreOf(baseline) == null || scoreOf(post) == null ? null : scoreOf(post) - scoreOf(baseline),
    answered: scoredResponses.length,
    skipped: responses.filter((response) => response.skipped).length,
    campusSourcedAnswered: scoredResponses.filter((response) => response.sourceLabel?.startsWith("Campus source")).length,
    baselineAnswered: baseline.length,
    postAnswered: post.length,
    categories: categoryStats(responses),
    recommendations: categoryStats(responses)
      .filter((item) => item.baselineAnswered >= BASELINE_QUESTIONS_PER_CATEGORY && item.baselineMastery < 70)
      .map((item) => ({ category: item.label, concept: findConcept(item.id, responses.find((response) => response.category === item.id && response.phase === "baseline" && !response.correct && !response.skipped)?.concept)?.label ?? "Review the explanations from your answers and check the linked local guidance." })),
  };
}
