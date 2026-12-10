import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { requireAdmin } from "../src/middleware/requireAdmin.js";
import { clearMemoryAdminActions, recentAdminActions, recordAdminAction, withAuditActor } from "../src/services/adminAudit.js";

test("staff routes require an authenticated staff role", async (t) => {
  const app = express();
  app.use((req, _res, next) => { req.user = req.get("x-test-role") ? { userId: "test-user", role: req.get("x-test-role") } : null; next(); });
  app.get("/staff", requireAdmin, (_req, res) => res.json({ ok: true }));
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/staff`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { "x-test-role": "student" } })).status, 403);
  assert.equal((await fetch(url, { headers: { "x-test-role": "staff" } })).status, 200);
  assert.equal((await fetch(url, { headers: { "x-admin-key": "legacy-secret" } })).status, 401);
});

test("admin audit records action metadata without request secrets or response content", async () => {
  clearMemoryAdminActions();
  await recordAdminAction("source.approve", "source", "source-42");
  const events = await recentAdminActions();
  assert.equal(events.length, 1);
  assert.equal(events[0].action, "source.approve");
  assert.equal(events[0].targetId, "source-42");
  assert.equal(events[0].actor, "system");
  assert.equal("key" in events[0], false);
  assert.equal("response" in events[0], false);
});

test("admin audit attributes actions to the authenticated account", async (t) => {
  clearMemoryAdminActions();
  const app = express();
  app.use((req, _res, next) => { req.user = { userId: "staff-42", role: "staff" }; next(); });
  app.use(withAuditActor);
  app.post("/action", requireAdmin, async (_req, res) => { await recordAdminAction("source.approve", "source", "source-42"); res.json({ ok: true }); });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/action`, { method: "POST" })).status, 200);
  assert.equal((await recentAdminActions())[0].actor, "staff-42");
});
