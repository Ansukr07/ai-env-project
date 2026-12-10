import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import authRouter from "../src/routes/auth.js";
import adminRouter from "../src/routes/adminContent.js";

test("admin signup requires a server configured code and creates a staff session", async (t) => {
  const previous = process.env.STAFF_SIGNUP_CODE;
  process.env.STAFF_SIGNUP_CODE = "campus-setup-code-2026";
  t.after(() => { if (previous === undefined) delete process.env.STAFF_SIGNUP_CODE; else process.env.STAFF_SIGNUP_CODE = previous; });
  const app = express(); app.use(express.json()); app.use("/auth", authRouter);
  const server = app.listen(0); t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/auth/staff-signup`;
  const input = { name: "Campus Admin", email: `admin-${Date.now()}@example.test`, password: "long-admin-password", setupCode: "wrong-code" };
  assert.equal((await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) })).status, 403);
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, setupCode: process.env.STAFF_SIGNUP_CODE }) });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).user.role, "staff");
  assert.match(response.headers.get("set-cookie") ?? "", /HttpOnly/i);
});

test("admin management routes reject unauthenticated and student requests", async (t) => {
  const app = express(); app.use(express.json()); app.use((req, _res, next) => { req.user = req.get("x-test-role") ? { userId: "student-test", role: req.get("x-test-role") } : null; next(); }); app.use("/admin", adminRouter);
  const server = app.listen(0); t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/admin/classes`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { "x-test-role": "student" } })).status, 403);
  assert.equal((await fetch(url, { headers: { "x-test-role": "staff" } })).status, 200);
});
