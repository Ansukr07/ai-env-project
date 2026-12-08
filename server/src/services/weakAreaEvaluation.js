import { categories } from "../data/questionBank.js";
import { BASELINE_QUESTIONS_PER_CATEGORY } from "./adaptive.js";

const WEAK_MASTERY_THRESHOLD = 70;
const CATEGORY_IDS = new Set(categories.map(({ id }) => id));
const hasOnlyKeys = (value, allowed) => value && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).every((key) => allowed.includes(key));

const ratio = (numerator, denominator) => denominator ? numerator / denominator : null;

function metrics(counts) {
  const precision = ratio(counts.tp, counts.tp + counts.fp);
  const recall = ratio(counts.tp, counts.tp + counts.fn);
  const f1Denominator = 2 * counts.tp + counts.fp + counts.fn;
  return { ...counts, precision, recall, f1: f1Denominator ? (2 * counts.tp) / f1Denominator : null };
}

export function evaluateWeakAreaCases(cases, options = {}) {
  const weakThreshold = options.weakThreshold ?? WEAK_MASTERY_THRESHOLD;
  const minimumPredictedAnswers = options.minimumPredictedAnswers ?? BASELINE_QUESTIONS_PER_CATEGORY;
  const minimumReferenceAnswers = options.minimumReferenceAnswers ?? BASELINE_QUESTIONS_PER_CATEGORY;
  if (!Array.isArray(cases) || !cases.length) throw new TypeError("Provide at least one paired profile and independent reference assessment.");
  if (!Number.isFinite(weakThreshold) || weakThreshold <= 0 || weakThreshold >= 100) throw new TypeError("weakThreshold must be between 0 and 100.");
  if (!Number.isInteger(minimumPredictedAnswers) || minimumPredictedAnswers < 1 || !Number.isInteger(minimumReferenceAnswers) || minimumReferenceAnswers < 1) throw new TypeError("Minimum answer counts must be positive integers.");

  const totals = new Map(categories.map(({ id }) => [id, { tp: 0, fp: 0, fn: 0, tn: 0, unclassified: 0, brierSum: 0, calibrationN: 0 }]));
  let comparisons = 0;
  let unclassified = 0;

  cases.forEach((assessment, caseIndex) => {
    if (!hasOnlyKeys(assessment, ["predictedCategories", "referenceCategories"]) || !Array.isArray(assessment.predictedCategories) || !Array.isArray(assessment.referenceCategories)) {
      throw new TypeError(`Case ${caseIndex + 1} may contain only predictedCategories and referenceCategories; omit participant or session identifiers.`);
    }
    for (const item of assessment.predictedCategories) {
      if (!hasOnlyKeys(item, ["id", "baselineMastery", "baselineAnswered"]) || !CATEGORY_IDS.has(item.id)) throw new TypeError(`Case ${caseIndex + 1} contains an invalid prediction row or extra field.`);
      if (!Number.isInteger(item.baselineAnswered) || item.baselineAnswered < 0 || !(item.baselineMastery === null || Number.isFinite(item.baselineMastery) && item.baselineMastery >= 0 && item.baselineMastery <= 100)) throw new TypeError(`Case ${caseIndex + 1} contains invalid prediction values for ${item.id}.`);
    }
    for (const item of assessment.referenceCategories) {
      if (!hasOnlyKeys(item, ["id", "correct", "total"]) || !CATEGORY_IDS.has(item.id)) throw new TypeError(`Case ${caseIndex + 1} contains an invalid reference row or extra field.`);
    }
    const predicted = new Map(assessment.predictedCategories.map((item) => [item.id, item]));
    const reference = new Map(assessment.referenceCategories.map((item) => [item.id, item]));
    categories.forEach(({ id }) => {
      const prediction = predicted.get(id);
      const truth = reference.get(id);
      if (!truth || !Number.isInteger(truth.correct) || !Number.isInteger(truth.total)
          || truth.total < minimumReferenceAnswers || truth.correct < 0 || truth.correct > truth.total) {
        throw new TypeError(`Case ${caseIndex + 1} needs valid independent reference counts for ${id} with at least ${minimumReferenceAnswers} items.`);
      }
      const state = totals.get(id);
      const referenceWeak = truth.correct / truth.total * 100 < weakThreshold;
      const hasPrediction = prediction && Number.isInteger(prediction.baselineAnswered)
        && prediction.baselineAnswered >= minimumPredictedAnswers
        && Number.isFinite(prediction.baselineMastery) && prediction.baselineMastery >= 0 && prediction.baselineMastery <= 100;
      const predictedWeak = Boolean(hasPrediction && prediction.baselineMastery < weakThreshold);
      comparisons += 1;
      if (!hasPrediction) {
        state.unclassified += 1;
        unclassified += 1;
      } else {
        const predictedWeakProbability = 1 - prediction.baselineMastery / 100;
        state.brierSum += (predictedWeakProbability - Number(referenceWeak)) ** 2;
        state.calibrationN += 1;
      }
      if (referenceWeak && predictedWeak) state.tp += 1;
      else if (referenceWeak) state.fn += 1;
      else if (predictedWeak) state.fp += 1;
      else state.tn += 1;
    });
  });

  const perCategory = categories.map(({ id, label }) => {
    const state = totals.get(id);
    const evaluated = metrics({ tp: state.tp, fp: state.fp, fn: state.fn, tn: state.tn });
    return { id, label, ...evaluated, unclassified: state.unclassified, brierScore: ratio(state.brierSum, state.calibrationN), calibrationN: state.calibrationN };
  });
  const macroF1Values = perCategory.filter((item) => item.f1 !== null).map((item) => item.f1);
  const precisionValues = perCategory.filter((item) => item.precision !== null).map((item) => item.precision);
  const recallValues = perCategory.filter((item) => item.recall !== null).map((item) => item.recall);
  const brierSum = [...totals.values()].reduce((sum, state) => sum + state.brierSum, 0);
  const calibrationN = [...totals.values()].reduce((sum, state) => sum + state.calibrationN, 0);

  return {
    assessments: cases.length,
    categoryComparisons: comparisons,
    weakThreshold,
    minimumPredictedAnswers,
    minimumReferenceAnswers,
    macroF1: ratio(macroF1Values.reduce((sum, value) => sum + value, 0), macroF1Values.length),
    macroPrecision: ratio(precisionValues.reduce((sum, value) => sum + value, 0), precisionValues.length),
    macroRecall: ratio(recallValues.reduce((sum, value) => sum + value, 0), recallValues.length),
    unclassifiedRate: ratio(unclassified, comparisons),
    calibrationBrierScore: ratio(brierSum, calibrationN),
    calibrationN,
    perCategory,
    notes: [
      "Reference weak areas are defined by the independent assessment score below the configured threshold.",
      "A predicted category with too few scored baseline answers is unclassified; it counts as a miss when the reference category is weak.",
      "Macro F1 averages categories with at least one reference or predicted weak case. Brier score uses classified predictions only.",
    ],
  };
}
