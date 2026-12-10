export const MINIMUM_TEACHER_AGGREGATE_SUBMISSIONS = 10;

export function teacherSubmissionSummary(summary, persistenceConnected) {
  const submissionCount = persistenceConnected ? summary?.count || 0 : null;
  return {
    submissionCount,
    averageScorePercent: submissionCount >= MINIMUM_TEACHER_AGGREGATE_SUBMISSIONS && summary.totalSum > 0
      ? Math.round(summary.scoreSum / summary.totalSum * 100)
      : null,
    minimumAggregateSubmissions: MINIMUM_TEACHER_AGGREGATE_SUBMISSIONS,
  };
}
