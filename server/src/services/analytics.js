import { categories } from "../data/questionBank.js";
import { listCompletedSessions } from "./sessionRepository.js";
import { evaluationCohort, MINIMUM_COHORT_SIZE } from "./evaluationExport.js";
import { quarantinedQuestionIds } from "./questionQualityRepository.js";

export { buildEvaluationCsv, MINIMUM_COHORT_SIZE } from "./evaluationExport.js";

const score = (responses) => {
  const scored = responses.filter((response) => !response.skipped);
  return scored.length
  ? Math.round((scored.filter((response) => response.correct).length / scored.length) * 100)
  : null;
};

export async function campusAwarenessOverview() {
  const quarantined = await quarantinedQuestionIds();
  const sessions = (await listCompletedSessions()).map((session) => ({
    ...session,
    responses: (session.responses ?? []).filter((response) => !quarantined.has(response.questionId)),
    reports: (session.reports ?? []).filter((report) => !quarantined.has(report.questionId)),
  }));
  const completeAssessments = evaluationCohort(sessions);

  if (completeAssessments.length < MINIMUM_COHORT_SIZE) {
    return { suppressed: true, minimumParticipants: MINIMUM_COHORT_SIZE };
  }

  const allResponses = completeAssessments.flatMap((session) => session.responses);
  const responses = allResponses.filter((response) => !response.skipped);
  const baseline = responses.filter((response) => response.phase === "baseline");
  const post = responses.filter((response) => response.phase === "post");
  const scoreBefore = score(baseline);
  const scoreAfter = score(post);

  return {
    suppressed: false,
    minimumParticipants: MINIMUM_COHORT_SIZE,
    completedAssessments: completeAssessments.length,
    scoreBefore,
    scoreAfter,
    changePoints: scoreAfter - scoreBefore,
    skippedResponseShare: Math.round((allResponses.filter((response) => response.skipped).length / allResponses.length) * 100),
    campusSourcedResponseShare: Math.round((responses.filter((response) => response.sourceLabel?.startsWith("Campus source")).length / responses.length) * 100),
    questionReports: completeAssessments.reduce((total, session) => total + (session.reports?.length ?? 0), 0),
    categories: categories.map((category) => {
      const categoryBaseline = baseline.filter((response) => response.category === category.id);
      const categoryPost = post.filter((response) => response.category === category.id);
      const before = score(categoryBaseline);
      const after = score(categoryPost);
      return { id: category.id, label: category.label, scoreBefore: before, scoreAfter: after, changePoints: after - before };
    }),
    updatedAt: new Date().toISOString(),
  };
}
