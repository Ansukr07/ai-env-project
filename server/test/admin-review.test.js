import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import test from "node:test";
import adminContentRouter from "../src/routes/adminContent.js";
import { approvedGeneratedQuestions, createCandidate, createSource, findSource, listCandidates, updateSourceStatus } from "../src/services/contentRepository.js";

test("candidate approval requires and records all quality attestations", async (t) => {
  const previousKey = process.env.ADMIN_API_KEY;
  process.env.ADMIN_API_KEY = `test-${randomUUID()}`;
  const sourceId = randomUUID();
  const candidateId = randomUUID();
  const questionId = `gen-${randomUUID()}`;
  const today = new Date();
  const source = await createSource({ sourceId, title: "Campus recycling guide", url: "https://campus.example/recycling", owner: "Sustainability office", category: "waste", excerpt: "Follow the current collection labels posted beside each campus recycling station.", effectiveDate: new Date(today.getTime() - 86400000), reviewDate: new Date(today.getTime() + 86400000 * 30) });
  await updateSourceStatus(source.sourceId, "approved");
  const approvedSource = await findSource(sourceId);
  await createCandidate({ candidateId, questionId, category: "waste", concept: "collection labels", difficulty: 1, prompt: "What should a student check before sorting an item?", options: ["The posted collection label", "A random bin", "The nearest classroom"], answer: 0, explanation: "The posted collection label gives the current local sorting guidance.", misconception: "all-bins-accept-the-same-items", sourceIds: [sourceId], sourceSnapshots: [{ sourceId, version: approvedSource.version, title: approvedSource.title, url: approvedSource.url }], model: "test-model" });

  const app = express();
  app.use(express.json());
  app.use("/api/admin", (req, _res, next) => { req.user = { userId: "test-staff", role: "staff" }; next(); }, adminContentRouter);
  const server = app.listen(0);
  t.after(() => { server.close(); if (previousKey === undefined) delete process.env.ADMIN_API_KEY; else process.env.ADMIN_API_KEY = previousKey; });
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/admin/candidates/${candidateId}/approve`;
  const headers = { "Content-Type": "application/json", "x-admin-key": process.env.ADMIN_API_KEY };

  const missing = await fetch(url, { method: "POST", headers, body: JSON.stringify({}) });
  assert.equal(missing.status, 400);
  const incomplete = await fetch(url, { method: "POST", headers, body: JSON.stringify({ reviewChecklist: { sourceSupported: true, oneDefensibleAnswer: true, clearAndAppropriate: false } }) });
  assert.equal(incomplete.status, 400);
  const approved = await fetch(url, { method: "POST", headers, body: JSON.stringify({ reviewChecklist: { sourceSupported: true, oneDefensibleAnswer: true, clearAndAppropriate: true, extra: true } }) });
  assert.equal(approved.status, 200);
  const result = await approved.json();
  assert.equal(result.candidate.status, "approved");
  assert.deepEqual(result.candidate.reviewChecklist, { sourceSupported: true, oneDefensibleAnswer: true, clearAndAppropriate: true });
  const stored = (await listCandidates()).find((candidate) => candidate.candidateId === candidateId);
  assert.deepEqual(stored.reviewChecklist, result.candidate.reviewChecklist);

  await updateSourceStatus(sourceId, "expired");
  const stale = (await listCandidates("stale")).find((candidate) => candidate.candidateId === candidateId);
  assert.ok(stale, "source revocation should move the approved candidate into the stale queue");
  assert.ok(!(await approvedGeneratedQuestions()).some((question) => question.id === questionId));
});
