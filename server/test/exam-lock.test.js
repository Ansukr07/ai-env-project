import assert from "node:assert/strict";
import test from "node:test";
import { isCaptureKey } from "../../src/examLock.js";

test("exam capture keys include screenshot and print shortcuts", () => {
  assert.equal(isCaptureKey({ key: "PrintScreen" }), true);
  assert.equal(isCaptureKey({ key: "F12" }), true);
  assert.equal(isCaptureKey({ key: "s", metaKey: true, shiftKey: true }), true);
  assert.equal(isCaptureKey({ key: "3", metaKey: true, shiftKey: true }), true);
  assert.equal(isCaptureKey({ key: "p", ctrlKey: true }), true);
  assert.equal(isCaptureKey({ key: "c", ctrlKey: true }), false);
  assert.equal(isCaptureKey({ key: "a" }), false);
});
