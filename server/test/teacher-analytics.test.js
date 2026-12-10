import assert from "node:assert/strict";
import test from "node:test";
import { teacherSubmissionSummary } from "../src/services/teacherAnalytics.js";

test("teacher average is suppressed below ten completed submissions", () => {
  assert.equal(teacherSubmissionSummary({ count: 9, scoreSum: 9, totalSum: 90 }, true).averageScorePercent, null);
  assert.equal(teacherSubmissionSummary({ count: 10, scoreSum: 70, totalSum: 100 }, true).averageScorePercent, 70);
  assert.equal(teacherSubmissionSummary({ count: 10, scoreSum: 70, totalSum: 100 }, false).submissionCount, null);
});
