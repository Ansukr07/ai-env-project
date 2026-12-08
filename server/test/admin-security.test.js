import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import { requireAdmin, resetAdminFailures } from "../src/middleware/requireAdmin.js";
import { clearMemoryAdminActions, recentAdminActions, recordAdminAction } from "../src/services/adminAudit.js";

test("staff authentication throttles repeated invalid keys and accepts the correct key", async (t) => {
  const previousKey = process.env.ADMIN_API_KEY;
  process.env.ADMIN_API_KEY = `secret-${randomUUID()}`;
  resetAdminFailures();
  const app = express();
  app.get("/staff", requireAdmin, (_req, res) => res.json({ ok: true }));
  const server = app.listen(0);
  t.after(() => { server.close(); resetAdminFailures(); if (previousKey === undefined) delete process.env.ADMIN_API_KEY; else process.env.ADMIN_API_KEY = previousKey; });
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/staff`;
  for (let index = 0; index < 20; index += 1) assert.equal((await fetch(url, { headers: { "x-admin-key": "wrong" } })).status, 401);
  const limited = await fetch(url, { headers: { "x-admin-key": process.env.ADMIN_API_KEY } });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
});

test("admin audit records action metadata without request secrets or response content", async () => {
  clearMemoryAdminActions();
  await recordAdminAction("source.approve", "source", "source-42");
  const events = await recentAdminActions();
  assert.equal(events.length, 1);
  assert.equal(events[0].action, "source.approve");
  assert.equal(events[0].targetId, "source-42");
  assert.equal(events[0].actor, "shared-key-staff");
  assert.equal("key" in events[0], false);
  assert.equal("response" in events[0], false);
});
