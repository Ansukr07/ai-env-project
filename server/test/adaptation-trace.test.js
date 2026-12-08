import assert from "node:assert/strict";
import test from "node:test";
import { categories, questionBank } from "../src/data/questionBank.js";
import { chooseAdaptiveDecision, difficultyTargetFor } from "../src/services/adaptive.js";

test("difficulty targets use documented lower, middle, and higher score bands", () => {
  assert.equal(difficultyTargetFor(null), 1);
  assert.equal(difficultyTargetFor(34), 1);
  assert.equal(difficultyTargetFor(35), 2);
  assert.equal(difficultyTargetFor(74), 2);
  assert.equal(difficultyTargetFor(75), 3);
});

test("adaptive decision identifies low evidence and records its selection inputs", () => {
  const responses = categories.map((category, index) => ({
    category: category.id,
    phase: "baseline",
    correct: index !== 0,
  }));
  const decision = chooseAdaptiveDecision(responses, questionBank.slice(0, 5).map((question) => question.id));
  assert.ok(decision);
  assert.equal(decision.decision.policyVersion, "adaptive-v4");
  assert.equal(decision.decision.reason, "sample-more");
  assert.equal(decision.decision.observedCategoryAnswers, 1);
  assert.equal(decision.decision.candidatePoolSize, 25);
  assert.equal(decision.decision.category, decision.question.category);
  assert.equal(decision.decision.selectedDifficulty, decision.question.difficulty);
});

test("adaptive decision marks a repeated low-score category for targeted practice", () => {
  const responses = [
    { category: "waste", phase: "baseline", correct: false },
    { category: "water", phase: "baseline", correct: true },
    { category: "energy", phase: "baseline", correct: true },
    { category: "ewaste", phase: "baseline", correct: true },
    { category: "plastics", phase: "baseline", correct: true },
    { category: "waste", phase: "learning", correct: false },
  ];
  const usedIds = ["waste-01", "water-01", "energy-01", "ewaste-01", "plastics-01", "water-02", "energy-02", "ewaste-02", "plastics-02", "waste-02"];
  const decision = chooseAdaptiveDecision(responses, usedIds);
  assert.ok(decision);
  assert.equal(decision.decision.category, "waste");
  assert.equal(decision.decision.reason, "address-lower-scoring-topic");
  assert.equal(decision.decision.targetDifficulty, 1);
  assert.equal(decision.decision.difficultyMatched, true);
  assert.equal(decision.question.difficulty, 1);
});
