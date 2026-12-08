import assert from "node:assert/strict";
import test from "node:test";
import { categories, questionBank } from "../src/data/questionBank.js";
import { BASELINE_LENGTH, BASELINE_QUESTIONS_PER_CATEGORY, POST_LENGTH, POST_QUESTIONS_PER_CATEGORY, categoryStats, chooseAdaptiveDecision, pickInitialQuestion, pickPostAssessmentQuestion, resultSummary } from "../src/services/adaptive.js";

test("profile reports approximate ranges and avoids weak-area claims from one sampled answer", () => {
  const stats = categoryStats([
    { category: "waste", phase: "baseline", correct: false, misconception: "all-paper-items-are-recyclable" },
    { category: "water", phase: "baseline", correct: true },
  ]);
  const waste = stats.find((item) => item.id === "waste");
  assert.equal(waste.mastery, 0);
  assert.equal(waste.confidence, "more questions needed");
  assert.deepEqual(waste.uncertainty, { lower: 0, upper: 98 });
  assert.equal(waste.misconception, null);
  assert.equal(waste.baselineScore, 0);
  assert.equal(waste.postScore, null);
});

test("profile names only a repeated, tagged misconception", () => {
  const stats = categoryStats([
    { category: "waste", phase: "baseline", correct: false, misconception: "all-paper-items-are-recyclable" },
    { category: "waste", phase: "learning", correct: true, misconception: "all-paper-items-are-recyclable" },
    { category: "waste", phase: "post", correct: false, misconception: "all-paper-items-are-recyclable" },
    { category: "water", phase: "baseline", correct: true },
  ]);
  const waste = stats.find((item) => item.id === "waste");
  assert.deepEqual(waste.misconception, { tag: "all-paper-items-are-recyclable", label: "Every paper-like item belongs in paper recycling", concept: "Preventing contamination", occurrences: 2 });
  assert.equal(waste.confidence, "early signal");
  assert.equal(waste.baselineScore, 0);
  assert.equal(waste.postScore, 0);
});

test("skipped items do not count as wrong answers or reduce category evidence", () => {
  const responses = [
    { category: "waste", phase: "baseline", correct: false, skipped: true },
    { category: "waste", phase: "learning", correct: true, confidence: 1 },
    { category: "water", phase: "baseline", correct: true },
  ];
  const waste = categoryStats(responses).find((item) => item.id === "waste");
  const summary = resultSummary(responses);
  assert.equal(waste.answered, 1);
  assert.equal(waste.skipped, 1);
  assert.equal(waste.mastery, 100);
  assert.equal(waste.baselineScore, null);
  assert.equal(waste.postScore, null);
  assert.equal(summary.answered, 2);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.score, 100);
});

test("low self-reported confidence increases a category's sampling priority", () => {
  const responses = [
    { category: "waste", phase: "baseline", correct: true, confidence: 1 },
    { category: "waste", phase: "learning", correct: true, confidence: 1 },
    { category: "water", phase: "baseline", correct: true, confidence: 3 },
    { category: "energy", phase: "baseline", correct: true, confidence: 3 },
    { category: "ewaste", phase: "baseline", correct: true, confidence: 3 },
    { category: "plastics", phase: "baseline", correct: true, confidence: 3 },
  ];
  const decision = chooseAdaptiveDecision(responses, ["waste-01", "water-01", "energy-01", "ewaste-01", "plastics-01", "waste-02"]);
  assert.equal(decision.decision.category, "waste");
  assert.equal(decision.decision.meanResponseConfidence, 1);
  assert.equal(decision.decision.reason, "follow-low-confidence");
});

test("confidence values outside the learner-facing three-point scale are ignored", () => {
  const waste = categoryStats([
    { category: "waste", phase: "baseline", correct: true, confidence: 5 },
  ]).find((item) => item.id === "waste");
  assert.equal(waste.meanResponseConfidence, null);
});

test("quarantined questions are skipped during baseline and adaptive selection", () => {
  const first = pickInitialQuestion([], ["waste-01"]);
  assert.notEqual(first.id, "waste-01");
  assert.equal(first.category, "waste");
  const selection = chooseAdaptiveDecision([], ["waste-01"], [], ["waste-02"]);
  assert.ok(selection);
  assert.notEqual(selection.question.id, "waste-02");
});

test("post check replaces a quarantined official item with a same topic item", () => {
  const post = pickPostAssessmentQuestion([], ["waste-post-01"], []);
  assert.equal(post.category, "waste");
  assert.notEqual(post.id, "waste-post-01");
});

test("baseline selection evenly samples all topics before repeating any topic", () => {
  const selected = [];
  while (selected.length < BASELINE_LENGTH) {
    const next = pickInitialQuestion(selected.map((question) => question.id));
    assert.ok(next);
    selected.push(next);
  }
  const counts = new Map();
  for (const question of selected) counts.set(question.category, (counts.get(question.category) ?? 0) + 1);
  assert.equal(counts.size, 5);
  for (const count of counts.values()) assert.equal(count, BASELINE_QUESTIONS_PER_CATEGORY);
});

test("starting-point weak-area labels require three scored baseline answers and ignore practice answers", () => {
  const responses = [
    { category: "waste", phase: "baseline", correct: false },
    { category: "waste", phase: "baseline", correct: false },
    { category: "waste", phase: "baseline", correct: false },
    { category: "waste", phase: "learning", correct: true },
    { category: "waste", phase: "post", correct: true },
    { category: "water", phase: "baseline", correct: false },
    { category: "water", phase: "baseline", correct: true },
    { category: "water", phase: "baseline", correct: true },
  ];
  const summary = resultSummary(responses);
  assert.equal(summary.categories.find((item) => item.id === "waste").baselineMastery, 0);
  assert.equal(summary.categories.find((item) => item.id === "waste").mastery, 40);
  assert.equal(summary.categories.find((item) => item.id === "water").baselineMastery, 67);
  assert.deepEqual(summary.recommendations.map((item) => item.category), ["Waste & recycling", "Water care"]);
  const insufficient = categoryStats([{ category: "plastics", phase: "baseline", correct: false }]).find((item) => item.id === "plastics");
  assert.equal(insufficient.baselineMastery, 0);
  assert.equal(insufficient.baselineConfidence, "more questions needed");
});

test("recommendations use a scored baseline response and ignore skipped or later-phase answers", () => {
  const responses = [
    ...Array.from({ length: 4 }, (_, index) => ({ category: "waste", phase: "baseline", correct: false, skipped: index === 0 })),
    { category: "waste", phase: "learning", correct: false, concept: "reuse" },
    ...Array.from({ length: 3 }, () => ({ category: "water", phase: "baseline", correct: false, concept: "leaks" })),
  ];
  const recommendations = resultSummary(responses).recommendations;
  assert.equal(recommendations.find((item) => item.category === "Waste & recycling").concept, "Review the explanations from your answers and check the linked local guidance.");
  assert.equal(recommendations.find((item) => item.category === "Water care").concept, "Leaks and reporting");
});

test("post-check form matches baseline category and difficulty coverage without repeating items", () => {
  const used = [];
  const responses = [];
  while (responses.filter((item) => item.phase === "post").length < POST_LENGTH) {
    const question = pickPostAssessmentQuestion(used, [], responses);
    assert.ok(question);
    used.push(question.id);
    responses.push({ questionId: question.id, category: question.category, phase: "post" });
  }
  const counts = new Map();
  for (const response of responses) counts.set(response.category, (counts.get(response.category) ?? 0) + 1);
  for (const count of counts.values()) assert.equal(count, POST_QUESTIONS_PER_CATEGORY);
  assert.equal(new Set(responses.map((item) => item.questionId)).size, POST_LENGTH);
  assert.ok(responses.every((item) => questionBank.find((question) => question.id === item.questionId)?.assessmentRole === "post"));
  for (const category of ["waste", "water", "energy", "ewaste", "plastics"]) {
    const baselineDifficulties = [1, 2, 3];
    const postDifficulties = responses.filter((item) => item.category === category).map((item) => questionBank.find((question) => question.id === item.questionId).difficulty).sort();
    assert.deepEqual(postDifficulties, baselineDifficulties);
  }
});

test("adaptive practice selects difficulty near the learner's baseline performance", () => {
  const baseline = categories.flatMap((category) => [1, 2, 3].map(() => ({ category: category.id, phase: "baseline", correct: true, confidence: 3 })));
  const usedIds = questionBank.filter((question) => !["post", "practice"].includes(question.assessmentRole)).map((question) => question.id);
  const decision = chooseAdaptiveDecision(baseline, usedIds);
  assert.ok(decision);
  assert.equal(decision.decision.targetDifficulty, 3);
  assert.equal(decision.question.assessmentRole, "practice");
  assert.equal(decision.question.difficulty, 3);
});
