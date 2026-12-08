import assert from "node:assert/strict";
import test from "node:test";
import { categories } from "../src/data/questionBank.js";
import { evaluateWeakAreaCases } from "../src/services/weakAreaEvaluation.js";

function rows({ weak = [], unclassified = [] } = {}) {
  return categories.map(({ id }) => ({ id, baselineAnswered: unclassified.includes(id) ? 2 : 3, baselineMastery: unclassified.includes(id) ? null : weak.includes(id) ? 40 : 80 }));
}

function references({ weak = [] } = {}) {
  return categories.map(({ id }) => ({ id, correct: weak.includes(id) ? 1 : 3, total: 3 }));
}

test("weak-area evaluation reports category confusion, macro scores, abstentions, and calibration", () => {
  const result = evaluateWeakAreaCases([{ predictedCategories: rows({ weak: ["waste"] , unclassified: ["plastics"] }), referenceCategories: references({ weak: ["waste", "plastics"] }) }]);
  assert.equal(result.assessments, 1);
  assert.equal(result.categoryComparisons, 5);
  assert.equal(result.unclassifiedRate, 0.2);
  assert.equal(result.macroF1, 0.5);
  assert.equal(result.macroPrecision, 1);
  assert.equal(result.macroRecall, 0.5);
  assert.equal(result.calibrationN, 4);
  assert.ok(Math.abs(result.calibrationBrierScore - 0.07) < 1e-12);
  assert.deepEqual(result.perCategory.find((item) => item.id === "plastics"), {
    id: "plastics", label: "Single-use plastics", tp: 0, fp: 0, fn: 1, tn: 0,
    precision: null, recall: 0, f1: 0, unclassified: 1, brierScore: null, calibrationN: 0,
  });
});

test("weak-area evaluation rejects incomplete independent reference coverage", () => {
  const refs = references();
  refs[0] = { id: "waste", correct: 1, total: 2 };
  assert.throws(() => evaluateWeakAreaCases([{ predictedCategories: rows(), referenceCategories: refs }]), /at least 3 items/);
});

test("weak-area evaluation rejects identity-bearing fields instead of silently accepting them", () => {
  assert.throws(() => evaluateWeakAreaCases([{ participantId: "student-1", predictedCategories: rows(), referenceCategories: references() }]), /omit participant or session identifiers/);
});
