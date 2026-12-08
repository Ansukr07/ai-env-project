import assert from "node:assert/strict";
import test from "node:test";
import { versionQuestion } from "../src/services/questionVersion.js";

test("question versions are stable for identical content and change when an item changes", () => {
  const question = { id: "demo-1", category: "waste", concept: "sorting", difficulty: 1, prompt: "Which bin label should guide sorting?", options: ["Posted label", "Any bin", "No label"], answer: 0, explanation: "Follow current posted collection labels." };
  const first = versionQuestion(question);
  assert.equal(first.questionVersion, versionQuestion(question).questionVersion);
  assert.notEqual(first.questionVersion, versionQuestion({ ...question, explanation: "Check campus guidance." }).questionVersion);
  assert.notEqual(first.questionVersion, versionQuestion({ ...question, sourceLabel: "Approved campus source" }).questionVersion);
  assert.notEqual(first.questionVersion, versionQuestion({ ...question, optionMisconceptions: [null, "nearest-bin-is-correct", null] }).questionVersion);
  assert.equal(versionQuestion(first).questionVersion, first.questionVersion);
});
