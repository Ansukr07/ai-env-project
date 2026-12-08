import assert from "node:assert/strict";
import test from "node:test";
import { categories } from "../src/data/questionBank.js";
import { campusAwarenessOverview, MINIMUM_COHORT_SIZE } from "../src/services/analytics.js";
import { createSource, learningResourcesFor, updateSourceStatus } from "../src/services/contentRepository.js";
import { saveSession } from "../src/services/sessionRepository.js";
import { replayAdaptationTraces } from "../src/services/adaptationReplay.js";
import { ADAPTATION_POLICY_VERSION, chooseAdaptiveDecision } from "../src/services/adaptive.js";

test("links current approved resources and suppresses aggregate metrics below the cohort floor", async () => {
  const today = new Date();
  const source = await createSource({
    sourceId: "analytics-test-waste-source",
    title: "Campus waste sorting guide",
    url: "https://campus.example.edu/waste",
    owner: "Facilities",
    category: "waste",
    excerpt: "Follow the posted collection labels and empty containers before placing them in campus recycling.",
    effectiveDate: new Date(today.getFullYear(), today.getMonth(), today.getDate()),
    reviewDate: new Date(today.getFullYear() + 1, today.getMonth(), today.getDate()),
  });
  assert.equal(source.status, "draft");
  await updateSourceStatus(source.sourceId, "approved");
  const resources = await learningResourcesFor(["waste"]);
  assert.equal(resources.length, 1);
  assert.equal(resources[0].category, categories.find((item) => item.id === "waste").label);
  assert.equal(resources[0].url, source.url);

  for (let sessionIndex = 0; sessionIndex < MINIMUM_COHORT_SIZE - 1; sessionIndex += 1) {
    const responses = categories.flatMap((category) => [
      ...[1, 2, 3].map(() => ({ category: category.id, phase: "baseline", correct: sessionIndex % 2 === 0 })),
      ...[1, 2, 3].map(() => ({ category: category.id, phase: "post", correct: true })),
    ]);
    await saveSession({ sessionId: `analytics-test-${sessionIndex}`, phase: "complete", responses, reports: [], consented: true });
  }

  await saveSession({
    sessionId: "analytics-test-not-consented",
    phase: "complete",
    responses: categories.flatMap((category) => [
      ...[1, 2, 3].map(() => ({ category: category.id, phase: "baseline", correct: true })),
      ...[1, 2, 3].map(() => ({ category: category.id, phase: "post", correct: true })),
    ]),
    reports: [],
    consented: false,
  });

  const suppressed = await campusAwarenessOverview();
  assert.equal(suppressed.suppressed, true);
  assert.equal(suppressed.minimumParticipants, MINIMUM_COHORT_SIZE);
  assert.equal("completedAssessments" in suppressed, false);

  const finalResponses = categories.flatMap((category) => [
    ...[1, 2, 3].map(() => ({ category: category.id, phase: "baseline", correct: false })),
    ...[1, 2, 3].map(() => ({ category: category.id, phase: "post", correct: true, sourceLabel: "Campus source · Campus waste sorting guide" })),
  ]);
  finalResponses.push({ category: "waste", phase: "learning", correct: false, skipped: true });
  await saveSession({ sessionId: "analytics-test-threshold", phase: "complete", responses: finalResponses, reports: [], consented: true });

  const visible = await campusAwarenessOverview();
  assert.equal(visible.suppressed, false);
  assert.equal(visible.completedAssessments, MINIMUM_COHORT_SIZE);
  assert.equal(visible.categories.length, categories.length);
  assert.equal(visible.scoreBefore, 50);
  assert.equal(visible.scoreAfter, 100);
  assert.equal(visible.skippedResponseShare, 0);
});

test("replays standard adaptive decisions from their decision-time candidate snapshot", () => {
  const responses = [{ category: "waste", phase: "learning", correct: false, skipped: false, confidence: 1 }];
  const decision = chooseAdaptiveDecision(responses, [], []);
  const trace = {
    ...decision.decision,
    decisionType: "adaptive-selection",
    usedQuestionIds: [],
    afterResponseCount: 1,
    selectedQuestionId: decision.question.id,
  };
  delete trace.candidatePoolSnapshot;
  trace.candidatePoolSnapshot = decision.decision.candidatePoolSnapshot;
  const result = replayAdaptationTraces([{ policyVersion: ADAPTATION_POLICY_VERSION, responses, adaptationTrace: [trace] }]);
  assert.equal(result.standardDecisions, 1);
  assert.equal(result.replayableDecisions, 1);
  assert.equal(result.matchedDecisions, 1);
  assert.equal(result.replayAccuracyPercent, 100);
  assert.equal("sessionId" in result, false);

  const tampered = replayAdaptationTraces([{ policyVersion: ADAPTATION_POLICY_VERSION, responses, adaptationTrace: [{ ...trace, selectedQuestionId: "tampered" }] }]);
  assert.equal(tampered.replayableDecisions, 1);
  assert.equal(tampered.matchedDecisions, 0);
  assert.equal(tampered.mismatchFields.selectedQuestionId, 1);
});

test("excludes quarantine replacements and marks legacy traces unreplayable", () => {
  const result = replayAdaptationTraces([{ policyVersion: "adaptive-v3", responses: [], adaptationTrace: [
    { decisionType: "quarantine-replacement" },
    { decisionType: "adaptive-selection" },
  ] }]);
  assert.equal(result.excludedQuarantineReplacements, 1);
  assert.equal(result.standardDecisions, 1);
  assert.equal(result.unreplayableDecisions, 1);
  assert.equal(result.replayableDecisions, 0);
  assert.equal(result.replayAccuracyPercent, null);
});
