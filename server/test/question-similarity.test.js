import assert from "node:assert/strict";
import test from "node:test";
import { isNearDuplicate } from "../src/services/questionSimilarity.js";

test("detects exact and near repeated questions while allowing distinct questions", () => {
  const first = "A student finds a mostly empty drink container beside campus recycling bins. What should they do?";
  assert.equal(isNearDuplicate(first, [first]), true);
  assert.equal(isNearDuplicate("A student finds a mostly empty drink container beside the campus recycling bins. What can they do?", [first]), true);
  assert.equal(isNearDuplicate("Which office maintains the campus e-waste drop-off point and collection hours?", [first]), false);
});
