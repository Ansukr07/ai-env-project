import assert from "node:assert/strict";
import test from "node:test";
import { createPresenceTracker } from "./facePresence.js";

test("presence needs sustained detections and tolerates one missing sample", () => {
  const tracker = createPresenceTracker({ missingMs: 6000 });
  assert.equal(tracker.sample("one-face", 0), "uncertain");
  assert.equal(tracker.sample("one-face", 1500), "present");
  assert.equal(tracker.sample("no-face", 3000), "present");
  assert.equal(tracker.sample("one-face", 4500), "present");
});

test("absence prompts only after grace period and recovery needs two samples", () => {
  const tracker = createPresenceTracker({ missingMs: 6000 });
  assert.equal(tracker.sample("no-face", 0), "uncertain");
  assert.equal(tracker.sample("no-face", 4500), "uncertain");
  assert.equal(tracker.sample("no-face", 6000), "not-visible");
  assert.equal(tracker.sample("one-face", 7500), "not-visible");
  assert.equal(tracker.sample("one-face", 9000), "present");
});

test("a covered camera alerts only after the grace period", () => {
  const tracker = createPresenceTracker({ missingMs: 2500 });
  assert.equal(tracker.sample("dark", 0), "uncertain");
  assert.equal(tracker.sample("dark", 2000), "uncertain");
  assert.equal(tracker.sample("dark", 2500), "not-visible");
  assert.equal(tracker.sample("one-face", 4000), "not-visible");
  assert.equal(tracker.sample("one-face", 5500), "present");
});

test("ambiguous frames stay uncertain and restart the absence timer", () => {
  const tracker = createPresenceTracker();
  tracker.sample("one-face", 0);
  tracker.sample("one-face", 1500);
  assert.equal(tracker.sample("multiple-faces", 3000), "uncertain");
  assert.equal(tracker.sample("no-face", 4500), "uncertain");
  assert.equal(tracker.sample("dark", 6000), "uncertain");
  assert.equal(tracker.sample("dark", 8500), "not-visible");
});
