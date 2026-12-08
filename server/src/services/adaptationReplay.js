import { ADAPTATION_POLICY_VERSION, replayAdaptiveDecision } from "./adaptive.js";

const DECISION_FIELDS = [
  "selectedQuestionId",
  "category",
  "difficulty",
  "reason",
  "targetDifficulty",
  "observedCategoryAnswers",
  "observedCategoryScore",
  "skippedCategoryQuestions",
  "meanResponseConfidence",
  "difficultyMatched",
];

export function replayAdaptationTraces(sessions) {
  const byPolicy = new Map();
  let standardDecisions = 0;
  let replayableDecisions = 0;
  let matchedDecisions = 0;
  let excludedReplacements = 0;
  let unreplayableDecisions = 0;
  const mismatchFields = {};

  for (const session of sessions) {
    for (const trace of session.adaptationTrace ?? []) {
      if (trace.decisionType === "quarantine-replacement") {
        excludedReplacements += 1;
        continue;
      }
      standardDecisions += 1;
      const policyVersion = trace.policyVersion ?? session.policyVersion ?? "unknown";
      const policy = byPolicy.get(policyVersion) ?? { policyVersion, total: 0, replayable: 0, matched: 0, unreplayable: 0 };
      policy.total += 1;
      byPolicy.set(policyVersion, policy);

      const isReplayable = policyVersion === ADAPTATION_POLICY_VERSION
        && trace.decisionType === "adaptive-selection"
        && Array.isArray(trace.candidatePoolSnapshot)
        && Array.isArray(trace.usedQuestionIds)
        && Number.isInteger(trace.afterResponseCount)
        && trace.afterResponseCount >= 1
        && trace.afterResponseCount <= (session.responses?.length ?? 0)
        && trace.candidatePoolSnapshot.every((item) => typeof item.id === "string" && typeof item.category === "string" && Number.isInteger(item.difficulty));
      if (!isReplayable) {
        unreplayableDecisions += 1;
        policy.unreplayable += 1;
        continue;
      }

      const candidateIds = trace.candidatePoolSnapshot.map((item) => item.id);
      if (new Set(candidateIds).size !== candidateIds.length || candidateIds.some((id) => trace.usedQuestionIds.includes(id))) {
        unreplayableDecisions += 1;
        policy.unreplayable += 1;
        continue;
      }

      const prefix = session.responses.slice(0, trace.afterResponseCount);
      const replay = replayAdaptiveDecision(prefix, trace.candidatePoolSnapshot);
      if (!replay) {
        unreplayableDecisions += 1;
        policy.unreplayable += 1;
        continue;
      }
      replayableDecisions += 1;
      policy.replayable += 1;
      const expected = { ...replay.decision, selectedQuestionId: replay.question.id };
      const mismatches = [
        ...DECISION_FIELDS.filter((field) => expected[field] !== trace[field]),
        ...(trace.candidatePoolSize !== trace.candidatePoolSnapshot.length ? ["candidatePoolSize"] : []),
      ];
      if (!mismatches.length) {
        matchedDecisions += 1;
        policy.matched += 1;
      } else {
        for (const field of mismatches) mismatchFields[field] = (mismatchFields[field] ?? 0) + 1;
      }
    }
  }

  return {
    policyVersion: ADAPTATION_POLICY_VERSION,
    standardDecisions,
    replayableDecisions,
    matchedDecisions,
    replayAccuracyPercent: replayableDecisions ? Math.round(matchedDecisions / replayableDecisions * 1000) / 10 : null,
    excludedQuarantineReplacements: excludedReplacements,
    unreplayableDecisions,
    mismatchFields,
    byPolicy: [...byPolicy.values()],
  };
}
