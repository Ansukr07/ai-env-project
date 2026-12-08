import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { getSession, saveSession } from "../src/services/sessionRepository.js";
import { listQuestionReports, recordQuestionReport } from "../src/services/questionQualityRepository.js";
import { configuredRetentionDays, sessionExpired, sessionExpiryDate } from "../src/services/sessionRetention.js";

test("retention configuration is optional and rejects invalid policy values", () => {
  assert.equal(configuredRetentionDays(""), null);
  assert.equal(configuredRetentionDays("180"), 180);
  for (const value of ["0", "-1", "1.5", "3651", "not-a-number"]) {
    assert.throws(() => configuredRetentionDays(value), RangeError);
  }
});

test("expiry is fixed from session creation and compared at the exact configured boundary", () => {
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const expiry = sessionExpiryDate(createdAt, 30);
  assert.equal(expiry.toISOString(), "2026-01-31T00:00:00.000Z");
  assert.equal(sessionExpired({ createdAt }, new Date("2026-01-30T23:59:59.999Z"), 30), false);
  assert.equal(sessionExpired({ createdAt }, expiry, 30), true);
  assert.equal(sessionExpired({ createdAt }, expiry, null), false);
});

test("expired anonymous sessions and their in-memory question reports disappear from reads", async (t) => {
  const previousRetention = process.env.SESSION_RETENTION_DAYS;
  process.env.SESSION_RETENTION_DAYS = "1";
  t.after(() => { if (previousRetention === undefined) delete process.env.SESSION_RETENTION_DAYS; else process.env.SESSION_RETENTION_DAYS = previousRetention; });

  const sessionId = randomUUID();
  const questionId = `retention-test-${randomUUID()}`;
  const session = { sessionId, phase: "complete", responses: [], questionOrder: [questionId], reports: [], consented: true, createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) };
  await saveSession(session);
  await recordQuestionReport({ sessionId, questionId, reason: "unclear", expiresAt: session.expiresAt });

  assert.equal(await getSession(sessionId), null);
  assert.equal((await listQuestionReports()).some((report) => report.sessionId === sessionId), false);
});
