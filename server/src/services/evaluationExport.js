import { categories } from "../data/questionBank.js";
import { BASELINE_QUESTIONS_PER_CATEGORY } from "./adaptive.js";

export const MINIMUM_COHORT_SIZE = 10;

export function evaluationCohort(sessions) {
  return sessions.filter((session) => {
    const responses = session.responses ?? [];
    const baseline = responses.filter((response) => response.phase === "baseline" && !response.skipped);
    const post = responses.filter((response) => response.phase === "post" && !response.skipped);
    return session.phase === "complete" && session.consented === true && categories.every((category) =>
      baseline.filter((response) => response.category === category.id).length >= BASELINE_QUESTIONS_PER_CATEGORY
      && post.filter((response) => response.category === category.id).length >= BASELINE_QUESTIONS_PER_CATEGORY);
  });
}

function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function csvRow(values) { return values.map(csvCell).join(","); }

export function buildEvaluationCsv(sessions, minimum = MINIMUM_COHORT_SIZE) {
  const cohort = evaluationCohort(sessions);
  if (cohort.length < minimum) return { suppressed: true, minimumParticipants: minimum };

  const rows = [["record_type", "item_id", "item_version", "category", "concept", "difficulty", "phase", "exposures", "scored", "correct", "accuracy_percent", "skipped", "skip_percent", "mean_confidence", "question_reports", "policy_version", "decision_reason", "target_difficulty", "adaptation_decisions", "difficulty_mismatches"]];
  const itemGroups = new Map();
  const decisionGroups = new Map();
  for (const session of cohort) {
    for (const response of session.responses ?? []) {
      const itemVersion = response.questionVersion ?? "unknown";
      const key = `${response.questionId}\u001f${itemVersion}\u001f${response.phase}`;
      const group = itemGroups.get(key) ?? { questionId: response.questionId, itemVersion, category: response.category, concept: response.concept ?? "", difficulty: session.questionSnapshots?.[response.questionId]?.difficulty ?? "", phase: response.phase, policyVersion: response.policyVersion ?? session.policyVersion ?? "unknown", exposures: 0, scored: 0, correct: 0, skipped: 0, confidence: [], reports: 0 };
      group.exposures += 1;
      if (response.skipped) group.skipped += 1;
      else { group.scored += 1; if (response.correct) group.correct += 1; }
      if (!response.skipped && Number.isInteger(response.confidence) && response.confidence >= 1 && response.confidence <= 3) group.confidence.push(response.confidence);
      itemGroups.set(key, group);
    }
    for (const report of session.reports ?? []) {
      const item = session.responses.find((response) => response.questionId === report.questionId);
      if (item) itemGroups.get(`${item.questionId}\u001f${item.questionVersion ?? "unknown"}\u001f${item.phase}`).reports += 1;
    }
    for (const trace of session.adaptationTrace ?? []) {
      const key = [trace.policyVersion ?? session.policyVersion ?? "unknown", trace.category ?? "unknown", trace.reason ?? "unknown", trace.selectedDifficulty ?? trace.difficulty ?? ""].join("\u001f");
      const group = decisionGroups.get(key) ?? { policy: trace.policyVersion ?? session.policyVersion ?? "unknown", category: trace.category ?? "unknown", reason: trace.reason ?? "unknown", difficulty: trace.selectedDifficulty ?? trace.difficulty ?? "", count: 0, mismatches: 0, targetDifficulty: trace.targetDifficulty ?? "" };
      group.count += 1;
      if (trace.difficultyMatched === false) group.mismatches += 1;
      decisionGroups.set(key, group);
    }
  }
  for (const item of itemGroups.values()) {
    if (item.exposures < minimum) continue;
    rows.push(["item", item.questionId, item.itemVersion, item.category, item.concept, item.difficulty, item.phase, item.exposures, item.scored, item.correct,
      item.scored ? Math.round(item.correct / item.scored * 100) : "", item.skipped, item.exposures ? Math.round(item.skipped / item.exposures * 100) : "",
      item.confidence.length ? Math.round(item.confidence.reduce((sum, value) => sum + value, 0) / item.confidence.length * 10) / 10 : "", item.reports, item.policyVersion, "", "", "", ""]);
  }
  for (const decision of decisionGroups.values()) rows.push(["adaptation", "", "", decision.category, "", decision.difficulty, "learning", "", "", "", "", "", "", "", "", decision.policy, decision.reason, decision.targetDifficulty, decision.count, decision.mismatches]);
  return { suppressed: false, participantCount: cohort.length, csv: rows.map(csvRow).join("\r\n") + "\r\n" };
}
