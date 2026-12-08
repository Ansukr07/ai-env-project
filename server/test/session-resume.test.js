import assert from "node:assert/strict";
import test from "node:test";
import { answerReplayFor, sessionResumeState } from "../src/services/sessionResume.js";

test("resume returns the current unanswered question without an answer key", () => {
  const state = sessionResumeState({
    sessionId: "resume-baseline",
    phase: "baseline",
    questionOrder: ["waste-01", "water-01"],
    responses: [{ questionId: "waste-01", phase: "baseline", correct: true }],
    questionSnapshots: {},
  }, 15);
  assert.equal(state.sessionId, "resume-baseline");
  assert.equal(state.index, 1);
  assert.equal(state.question.id, "water-01");
  assert.equal("answer" in state.question, false);
  assert.equal(state.feedback, null);
});

test("resume restores a pending practice explanation and adaptive reason", () => {
  const state = sessionResumeState({
    sessionId: "resume-practice",
    phase: "learning",
    questionOrder: ["waste-01", "water-01", "energy-01"],
    responses: [
      { questionId: "waste-01", phase: "baseline", correct: false },
      { questionId: "water-01", phase: "learning", correct: true },
    ],
    questionSnapshots: {},
    adaptationTrace: [{ selectedQuestionId: "energy-01", reason: "sample-more" }],
  }, 15);
  assert.equal(state.question.id, "energy-01");
  assert.equal("answer" in state.question, false);
  assert.equal(state.feedback.correct, true);
  assert.equal(state.feedbackQuestionId, "water-01");
  assert.equal(state.selectionReason, "sample-more");
});

test("resume distinguishes a skipped practice item from an incorrect response", () => {
  const session = {
    sessionId: "resume-skipped-practice",
    phase: "learning",
    questionOrder: ["waste-01", "water-01", "energy-01"],
    responses: [
      { questionId: "waste-01", phase: "baseline", correct: true },
      { questionId: "water-01", phase: "learning", correct: false, skipped: true, selected: null },
    ],
    questionSnapshots: {},
    adaptationTrace: [{ selectedQuestionId: "energy-01", reason: "sample-more" }],
  };
  const state = sessionResumeState(session, 15);
  assert.equal(state.feedback.correct, false);
  assert.equal(state.feedback.skipped, true);
  assert.equal(answerReplayFor(session, "water-01", null, 15).kind, "replay");
  assert.equal(answerReplayFor(session, "water-01", 0, 15).kind, "conflict");
});

test("resume reports an unrecoverable active session when it has no unanswered question", () => {
  const state = sessionResumeState({
    sessionId: "resume-invalid",
    phase: "learning",
    questionOrder: ["waste-01"],
    responses: [{ questionId: "waste-01", phase: "baseline", correct: true }],
    questionSnapshots: {},
  }, 15);
  assert.equal(state, null);
});

test("answer retry replays saved state for the same choice and conflicts on a changed choice", () => {
  const session = {
    sessionId: "retry-session",
    phase: "baseline",
    questionOrder: ["waste-01", "water-01"],
    responses: [{ questionId: "waste-01", selected: 1, phase: "baseline", correct: true }],
    questionSnapshots: {},
  };
  const replay = answerReplayFor(session, "waste-01", 1, 15);
  assert.equal(replay.kind, "replay");
  assert.equal(replay.state.question.id, "water-01");
  assert.equal("answer" in replay.state.question, false);
  assert.equal(answerReplayFor(session, "waste-01", 0, 15).kind, "conflict");
  assert.equal(answerReplayFor(session, "water-01", 0, 15).kind, "new");
});

test("answer retry returns completed state after a lost final response", () => {
  const session = {
    sessionId: "retry-complete",
    phase: "complete",
    questionOrder: ["plastics-post-01"],
    responses: [{ questionId: "plastics-post-01", selected: 0, phase: "post", correct: true }],
    questionSnapshots: {},
  };
  assert.equal(answerReplayFor(session, "plastics-post-01", 0, 15).kind, "complete");
  assert.equal(answerReplayFor(session, "plastics-post-01", 1, 15).kind, "conflict");
});
