import assert from "node:assert/strict";
import test from "node:test";
import { categories } from "../src/data/questionBank.js";
import { buildEvaluationCsv, MINIMUM_COHORT_SIZE } from "../src/services/evaluationExport.js";

test("evaluation CSV suppresses small cohorts and exports item and adaptation aggregates without session identifiers", () => {
  const sessions = Array.from({ length: MINIMUM_COHORT_SIZE }, (_, index) => ({
    sessionId: `private-session-${index}`,
    phase: "complete",
    consented: true,
    policyVersion: "adaptive-v3",
    questionSnapshots: { "waste-01": { difficulty: 1 } },
    responses: categories.flatMap((category) => [
      ...[1, 2, 3].map((difficulty) => ({ questionId: category.id === "waste" && difficulty === 1 ? "waste-01" : `${category.id}-base-${difficulty}`, questionVersion: category.id === "waste" && difficulty === 1 ? "waste-v1" : "base-v1", policyVersion: "adaptive-v3", category: category.id, concept: "sorting", phase: "baseline", correct: index % 2 === 0, confidence: 2 })),
      ...[1, 2, 3].map((difficulty) => ({ questionId: `${category.id}-post-${difficulty}`, questionVersion: "post-v1", policyVersion: "adaptive-v3", category: category.id, concept: "sorting", phase: "post", correct: true })),
    ]).concat([{ questionId: "waste-01", questionVersion: "waste-v1", category: "waste", concept: "sorting", phase: "learning", skipped: true, correct: false }, ...(index === 0 ? [{ questionId: "gen-one-off", category: "energy", concept: "rare", phase: "learning", correct: false }] : [])]),
    reports: [{ questionId: "waste-01", reason: "unclear" }],
    adaptationTrace: [{ policyVersion: "adaptive-v3", category: "waste", reason: "address-lower-scoring-topic", selectedDifficulty: 2, targetDifficulty: 3, difficultyMatched: false }],
  }));
  assert.equal(buildEvaluationCsv(sessions.slice(0, MINIMUM_COHORT_SIZE - 1)).suppressed, true);
  const result = buildEvaluationCsv(sessions);
  assert.equal(result.suppressed, false);
  assert.equal(result.participantCount, MINIMUM_COHORT_SIZE);
  assert.match(result.csv, /record_type/);
  assert.match(result.csv, /"adaptation"/);
  assert.match(result.csv, /"item","waste-01","waste-v1","waste","sorting","1","baseline","10","10","5"/);
  assert.match(result.csv, /item_id","item_version"/);
  assert.match(result.csv, /"0","0","2","10"/);
  assert.match(result.csv, /"3","10","10"\r\n/);
  assert.doesNotMatch(result.csv, /private-session|recordedAt|createdAt/);
  assert.doesNotMatch(result.csv, /gen-one-off/);
  const injection = buildEvaluationCsv(sessions.map((session) => ({ ...session, responses: session.responses.map((response) => response.questionId === "waste-01" ? { ...response, questionId: "=1+1" } : response) })));
  assert.match(injection.csv, /"'=1\+1"/);
});
