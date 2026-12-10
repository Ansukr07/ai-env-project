async function probeHealth(fetchImpl, url, timeoutMs) {
  try {
    const response = await fetchImpl(`${url.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return { available: false, providerConfigured: false };
    const body = await response.json();
    return { available: body.status === "ok", providerConfigured: body.provider_configured === true, chunkCount: Number.isFinite(body.chunk_count) ? body.chunk_count : null };
  } catch {
    return { available: false, providerConfigured: false, chunkCount: null };
  }
}

export async function runtimeReadiness({
  mongoConfigured,
  mongoConnected,
  aiServiceUrl = "http://127.0.0.1:8002",
  fetchImpl = fetch,
  timeoutMs = 1500,
}) {
  const bloomRag = await probeHealth(fetchImpl, aiServiceUrl, timeoutMs);

  const persistenceReady = !mongoConfigured || mongoConnected;
  const degradedFeatures = [];
  if (!mongoConfigured) degradedFeatures.push("persistent-storage");
  if (!bloomRag.available) degradedFeatures.push("bloom-rag-service");
  else if (!bloomRag.providerConfigured) degradedFeatures.push("bloom-rag-generation");

  return {
    ready: persistenceReady,
    status: persistenceReady ? (degradedFeatures.length ? "degraded" : "ready") : "not-ready",
    dependencies: {
      mongodb: { configured: mongoConfigured, connected: mongoConfigured ? mongoConnected : null },
      bloomRag,
    },
    degradedFeatures,
  };
}
