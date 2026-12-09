export function aiServiceUrl() {
  return process.env.AI_SERVICE_URL || "http://127.0.0.1:8002";
}

function errorMessage(payload, fallback) {
  const detail = payload?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object" && typeof detail.reason === "string" && detail.reason.trim()) return detail.reason;
  if (typeof payload?.error === "string" && payload.error.trim()) return payload.error;
  return fallback;
}

export async function aiRequest(path, { method = "GET", body, headers = {}, timeoutMs = 20000, fetchImpl = globalThis.fetch } = {}) {
  let response;
  try {
    response = await fetchImpl(`${aiServiceUrl().replace(/\/$/, "")}${path}`, {
      method,
      headers: { "Accept": "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (cause) {
    const error = new Error("The EcoGyaan AI service is unavailable.");
    error.status = 503;
    error.cause = cause;
    throw error;
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(errorMessage(payload, "The EcoGyaan AI service rejected the request."));
    error.status = response.status >= 500 ? 502 : response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}
