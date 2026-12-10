import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import adminContentRouter from "../src/routes/adminContent.js";

test("the legacy candidate generator is disconnected", async (t) => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async (url) => {
    called = true;
    throw new Error(`Unexpected fetch ${url}`);
  };
  const app = express();
  app.use(express.json());
  app.use("/api/admin", (req, _res, next) => { req.user = { userId: "test-staff", role: "staff" }; next(); }, adminContentRouter);
  const server = app.listen(0);
  t.after(() => { server.close(); globalThis.fetch = originalFetch; });
  await new Promise((resolve) => server.once("listening", resolve));

  const response = await originalFetch(`http://127.0.0.1:${server.address().port}/api/admin/candidates/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category: "waste", concept: "sorting", difficulty: 1 }),
  });
  const body = await response.json();
  assert.equal(response.status, 410);
  assert.match(body.error, /Bloom/);
  assert.equal(called, false);
});
