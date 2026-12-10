import { aiRequest } from "./aiClient.js";

const TOPICS = new Set(["waste", "water", "energy", "ewaste", "plastics"]);

export function responsesForWeakness(responses, snapshots = {}) {
  return responses.filter((response) => TOPICS.has(response.category)).map((response) => {
    const difficulty = snapshots[response.questionId]?.difficulty;
    const confidence = response.confidence;
    return {
      question_id: response.questionId,
      topic: response.category,
      level: difficulty >= 1 && difficulty <= 3 ? difficulty : 1,
      correct: Boolean(response.correct),
      skipped: Boolean(response.skipped),
      misconception: typeof response.misconception === "string" && response.misconception ? response.misconception : null,
      confidence: Number.isInteger(confidence) && confidence >= 1 && confidence <= 3 ? confidence : null,
    };
  });
}

function topicLabel(analysis, topicId) {
  return analysis.topics?.find((topic) => topic.topic === topicId)?.label ?? topicId;
}

export function publicInsight(analysis, advice = null) {
  if (!analysis || !Array.isArray(analysis.topics)) return null;
  const advisory = advice?.advisory;
  return {
    policyVersion: analysis.policy_version ?? null,
    overall: analysis.overall ?? null,
    focusOrder: (analysis.focus_order ?? []).map((topicId) => topicLabel(analysis, topicId)),
    weakAreas: (analysis.weak_areas ?? []).map((topic) => ({
      topic: topic.topic,
      label: topic.label,
      accuracyPercent: topic.accuracy_percent ?? null,
      stuckLevel: topic.stuck_level_label ?? null,
    })),
    strengths: (analysis.strengths ?? []).map((topic) => topic.label),
    advisory: advisory ? {
      status: advice.status ?? "validated",
      summary: advisory.summary,
      strengths: advisory.strengths ?? [],
      focusOrder: advisory.focus_order ?? [],
      weakAreas: (advisory.weak_areas ?? []).map((area) => ({
        topic: area.topic,
        bloomLevel: area.bloom_level,
        whatWentWrong: area.what_went_wrong,
        misconception: area.misconception ?? null,
        whatToStudy: (area.what_to_study ?? []).map((item) => item.text).filter(Boolean),
        nextStep: area.next_step,
        sourceLinks: (area.source_links ?? []).filter((link) => typeof link === "string" && link.startsWith("https://")),
      })),
    } : null,
  };
}

export function responsesForAssignment(post, record) {
  return (post?.questions || []).map((question, index) => ({
    questionId: question.questionId,
    category: question.category,
    correct: record?.answers?.[index] === question.answer,
    skipped: record?.answers?.[index] == null,
  })).filter((item) => typeof item.questionId === "string" && TOPICS.has(item.category));
}

export function snapshotsForAssignment(post) {
  return Object.fromEntries((post?.questions || []).filter((question) => typeof question?.questionId === "string").map((question) => [question.questionId, { difficulty: question.difficulty }]));
}

export async function loadAiInsight(responses, snapshots = {}, request = aiRequest) {
  const mapped = responsesForWeakness(responses, snapshots);
  if (!mapped.length) return null;
  try {
    const analysis = await request("/weakness/analyze", { method: "POST", body: { responses: mapped }, timeoutMs: 4000 });
    let advice = null;
    try {
      advice = await request("/advise", { method: "POST", body: { analysis, scope: "global", k: 3 }, timeoutMs: 12000 });
    } catch {
      advice = null;
    }
    return publicInsight(analysis, advice);
  } catch {
    return null;
  }
}
