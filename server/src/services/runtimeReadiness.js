export async function runtimeReadiness({
  mongoConfigured,
  mongoConnected,
  generatorUrl = "http://127.0.0.1:8001",
  fetchImpl = fetch,
  timeoutMs = 1500,
}) {
  let generator = { available: false, providerConfigured: false };
  try {
    const response = await fetchImpl(`${generatorUrl.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (response.ok) {
      const body = await response.json();
      generator = { available: body.status === "ok", providerConfigured: body.provider_configured === true };
    }
  } catch {
    // The approved question bank still supports sessions when generation is offline.
  }

  const persistenceReady = !mongoConfigured || mongoConnected;
  const degradedFeatures = [];
  if (!mongoConfigured) degradedFeatures.push("persistent-storage");
  if (!generator.available) degradedFeatures.push("question-generation-service");
  else if (!generator.providerConfigured) degradedFeatures.push("ai-question-generation");

  return {
    ready: persistenceReady,
    status: persistenceReady ? (degradedFeatures.length ? "degraded" : "ready") : "not-ready",
    dependencies: {
      mongodb: { configured: mongoConfigured, connected: mongoConfigured ? mongoConnected : null },
      generator,
    },
    degradedFeatures,
  };
}
