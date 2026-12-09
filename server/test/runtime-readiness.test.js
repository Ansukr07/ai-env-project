import assert from "node:assert/strict";
import test from "node:test";
import { runtimeReadiness } from "../src/services/runtimeReadiness.js";

const generatorResponse = (body, ok = true) => ({ ok, json: async () => body });

test("reports ready when configured MongoDB is connected and generator is available", async () => {
  const result = await runtimeReadiness({
    mongoConfigured: true,
    mongoConnected: true,
    fetchImpl: async () => generatorResponse({ status: "ok", provider_configured: true }),
  });
  assert.equal(result.ready, true);
  assert.equal(result.status, "ready");
  assert.deepEqual(result.degradedFeatures, []);
});

test("marks configured but disconnected MongoDB as not ready", async () => {
  const result = await runtimeReadiness({
    mongoConfigured: true,
    mongoConnected: false,
    fetchImpl: async () => generatorResponse({ status: "ok", provider_configured: true }),
  });
  assert.equal(result.ready, false);
  assert.equal(result.status, "not-ready");
  assert.equal(result.dependencies.mongodb.connected, false);
});

test("keeps the API ready with approved-bank fallback when generator is offline", async () => {
  const result = await runtimeReadiness({
    mongoConfigured: true,
    mongoConnected: true,
    fetchImpl: async () => { throw new Error("connection refused"); },
  });
  assert.equal(result.ready, true);
  assert.equal(result.status, "degraded");
  assert.ok(result.degradedFeatures.includes("question-generation-service"));
});

test("reports memory-demo mode and disabled generation as degraded but usable", async () => {
  const result = await runtimeReadiness({
    mongoConfigured: false,
    mongoConnected: false,
    fetchImpl: async () => generatorResponse({ status: "ok", provider_configured: false }),
  });
  assert.equal(result.ready, true);
  assert.equal(result.status, "degraded");
  assert.deepEqual(result.degradedFeatures, ["persistent-storage", "ai-question-generation", "bloom-rag-generation"]);
});
