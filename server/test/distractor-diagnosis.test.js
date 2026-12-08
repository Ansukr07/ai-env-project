import assert from "node:assert/strict";
import test from "node:test";
import { misconceptionForAnswer } from "../src/services/distractorDiagnosis.js";

const question = { answer: 0, optionMisconceptions: [null, "all-paper-items-are-recyclable", null] };

test("diagnosis is specific to the selected mapped distractor", () => {
  assert.equal(misconceptionForAnswer(question, 1), "all-paper-items-are-recyclable");
  assert.equal(misconceptionForAnswer(question, 2), undefined);
  assert.equal(misconceptionForAnswer(question, 0), undefined);
  assert.equal(misconceptionForAnswer(question, 1, true), undefined);
});
