import assert from "node:assert/strict";
import test from "node:test";
import { publicQuestion } from "../src/data/questionBank.js";

test("student question payload excludes answer keys and internal source/model metadata", () => {
  const safe = publicQuestion({ id: "q1", prompt: "Prompt?", options: ["A", "B", "C"], answer: 0, optionMisconceptions: [null, "diagnostic-tag", null], sourceIds: ["s1"], sourceSnapshots: [{ sourceId: "s1", excerpt: "A clue that gives away the answer." }], model: "provider-model", promptVersion: "prompt-v1", questionVersion: "version-1" });
  assert.equal(safe.questionVersion, "version-1");
  assert.equal("answer" in safe, false);
  assert.equal("optionMisconceptions" in safe, false);
  assert.equal("sourceIds" in safe, false);
  assert.equal("sourceSnapshots" in safe, false);
  assert.equal("model" in safe, false);
  assert.equal("promptVersion" in safe, false);
});
