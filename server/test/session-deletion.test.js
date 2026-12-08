import assert from "node:assert/strict";
import test from "node:test";
import { deleteSessionRecords } from "../src/services/sessionDeletion.js";

test("deletes in-memory sessions and refuses to claim deletion while configured MongoDB is unavailable", async () => {
  const sessions = new Map([["session-a", { sessionId: "session-a" }]]);
  const dependencies = { mongoConfigured: true, mongoReady: false, memorySessions: sessions, deleteMemoryReports: () => {} };
  await assert.rejects(deleteSessionRecords("session-a", dependencies), { code: "SESSION_STORAGE_UNAVAILABLE" });
  assert.equal(sessions.has("session-a"), true);

  await deleteSessionRecords("session-a", { ...dependencies, mongoConfigured: false });
  assert.equal(sessions.has("session-a"), false);
});

test("removes both persisted records before clearing the in-memory copy", async () => {
  const sessions = new Map([["session-b", { sessionId: "session-b" }]]);
  const deleted = [];
  await deleteSessionRecords("session-b", {
    mongoConfigured: true,
    mongoReady: true,
    deletePersistedSession: async (id) => { deleted.push(`session:${id}`); },
    deletePersistedReports: async (id) => { deleted.push(`reports:${id}`); },
    deleteMemoryReports: () => {},
    memorySessions: sessions,
  });
  assert.deepEqual(deleted, ["session:session-b", "reports:session-b"]);
  assert.equal(sessions.has("session-b"), false);
});

test("keeps the in-memory copy if a persisted deletion fails so the student can retry", async () => {
  const sessions = new Map([["session-c", { sessionId: "session-c" }]]);
  await assert.rejects(deleteSessionRecords("session-c", {
    mongoConfigured: true,
    mongoReady: true,
    deletePersistedSession: async () => { throw new Error("database write failed"); },
    deletePersistedReports: async () => {},
    deleteMemoryReports: () => {},
    memorySessions: sessions,
  }), /database write failed/);
  assert.equal(sessions.has("session-c"), true);
});
