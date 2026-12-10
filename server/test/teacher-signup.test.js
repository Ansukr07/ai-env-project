import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import authRouter from "../src/routes/auth.js";

test("production signup rejects self-selected teacher accounts", async (t) => {
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRouter);
  const server = app.listen(0);
  t.after(() => {
    server.close();
    if (prior === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prior;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Unverified Teacher", email: "teacher@example.edu", password: "long-password-123", role: "teacher" }),
  });
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /approved by the institution/);
});
