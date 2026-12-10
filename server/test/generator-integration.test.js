import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import adminContentRouter from "../src/routes/adminContent.js";
import { createSource, updateSourceStatus } from "../src/services/contentRepository.js";

const generatedBody = (sourceId) => ({
  question: {
    prompt: "At the dining hall tray return, a compostable liner is soaked with sauce. What should a student do next?",
    options: ["Check the posted station instructions", "Put it into the paper bin automatically", "Leave it beside the station"],
    answer: 0,
    explanation: "The posted station instructions identify which materials the campus accepts in each collection stream.",
    option_misconceptions: [null, "nearest-bin-is-correct", "largest-material-decides-bin"],
    source_ids: [sourceId],
    category: "waste",
    concept: "sorting",
    difficulty: 1,
  },
  model: "test-model",
  prompt_version: "campus-question-v1",
});

test("Express forwards correlated generation requests and stores validated candidates", async (t) => {
  const previousKey = process.env.ADMIN_API_KEY;
  const previousGenerator = process.env.GENERATOR_URL;
  process.env.ADMIN_API_KEY = `test-${randomUUID()}`;
  process.env.GENERATOR_URL = "http://generator.test/";
  const sourceId = randomUUID();
  const now = new Date();
  const source = await createSource({ sourceId, title: "Dining hall collection guide", url: "https://campus.example/collection", owner: "Facilities", category: "waste", excerpt: "Read the signs at the dining hall return station to sort liners and food-contaminated packaging into the correct collection stream.", effectiveDate: now, reviewDate: new Date(now.getTime() + 86400000 * 30) });
  await updateSourceStatus(sourceId, "approved");
  const originalFetch = globalThis.fetch;
  let forwardedRequestId;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "http://generator.test/generate");
    forwardedRequestId = options.headers["X-Request-ID"];
    const requestBody = JSON.parse(options.body);
    assert.equal(requestBody.concept, "sorting");
    assert.ok(requestBody.allowed_misconception_tags.includes("nearest-bin-is-correct"));
    return { ok: true, status: 200, json: async () => generatedBody(sourceId) };
  };
  const app = express();
  app.use((req, res, next) => { req.requestId = randomUUID(); res.set("X-Request-ID", req.requestId); next(); });
  app.use(express.json());
  app.use("/api/admin", (req, _res, next) => { req.user = { userId: "test-staff", role: "staff" }; next(); }, adminContentRouter);
  const server = app.listen(0);
  t.after(() => {
    server.close(); globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.ADMIN_API_KEY; else process.env.ADMIN_API_KEY = previousKey;
    if (previousGenerator === undefined) delete process.env.GENERATOR_URL; else process.env.GENERATOR_URL = previousGenerator;
  });
  await new Promise((resolve) => server.once("listening", resolve));

  const response = await originalFetch(`http://127.0.0.1:${server.address().port}/api/admin/candidates/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-key": process.env.ADMIN_API_KEY },
    body: JSON.stringify({ category: "waste", concept: "sorting", difficulty: 1 }),
  });
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.reviewRequired, true);
  assert.equal(body.candidate.status, "pending_review");
  assert.deepEqual(body.candidate.optionMisconceptions, [null, "nearest-bin-is-correct", "largest-material-decides-bin"]);
  assert.equal(body.candidate.misconception, "nearest-bin-is-correct, largest-material-decides-bin");
  assert.equal(body.requestId, response.headers.get("x-request-id"));
  assert.equal(forwardedRequestId, body.requestId);
});

test("Express reports a safe correlated service-unavailable result when generation times out", async (t) => {
  const previousKey = process.env.ADMIN_API_KEY;
  const previousGenerator = process.env.GENERATOR_URL;
  process.env.ADMIN_API_KEY = `test-${randomUUID()}`;
  process.env.GENERATOR_URL = "http://generator.test";
  const sourceId = randomUUID();
  const now = new Date();
  await createSource({ sourceId, title: "Reusable container guide", url: "https://campus.example/reuse", owner: "Facilities", category: "waste", excerpt: "Use the posted campus guidance to identify reusable container return points and keep materials out of streams where they do not belong.", effectiveDate: now, reviewDate: new Date(now.getTime() + 86400000 * 30) }).then(() => updateSourceStatus(sourceId, "approved"));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new DOMException("provider key=secret", "TimeoutError"); };
  const app = express();
  app.use((req, res, next) => { req.requestId = randomUUID(); res.set("X-Request-ID", req.requestId); next(); });
  app.use(express.json());
  app.use("/api/admin", (req, _res, next) => { req.user = { userId: "test-staff", role: "staff" }; next(); }, adminContentRouter);
  const server = app.listen(0);
  t.after(() => {
    server.close(); globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.ADMIN_API_KEY; else process.env.ADMIN_API_KEY = previousKey;
    if (previousGenerator === undefined) delete process.env.GENERATOR_URL; else process.env.GENERATOR_URL = previousGenerator;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await originalFetch(`http://127.0.0.1:${server.address().port}/api/admin/candidates/generate`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-admin-key": process.env.ADMIN_API_KEY },
    body: JSON.stringify({ category: "waste", concept: "sorting", difficulty: 1 }),
  });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.match(body.requestId, /^[0-9a-f-]{36}$/);
  assert.equal(response.headers.get("x-request-id"), body.requestId);
  assert.doesNotMatch(JSON.stringify(body), /secret|provider key/i);
});
