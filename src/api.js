export const ACTIVE_SESSION_KEY = "campus-field-notes-active-session";
export const SAVED_SESSION_IDS_KEY = "campus-field-notes-saved-sessions";

let onUnauthorized = null;

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

export function clearSessionShortcuts() {
  try {
    window.localStorage.removeItem(ACTIVE_SESSION_KEY);
    window.localStorage.removeItem(SAVED_SESSION_IDS_KEY);
  } catch { /* Browser storage may be unavailable. */ }
}

export function readActiveSessionId() {
  try { return window.localStorage.getItem(ACTIVE_SESSION_KEY); } catch { return null; }
}

export function readSavedSessionIds() {
  try {
    const ids = JSON.parse(window.localStorage.getItem(SAVED_SESSION_IDS_KEY) || "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch { return []; }
}

export function saveActiveSessionId(sessionId) {
  try {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
    const ids = readSavedSessionIds();
    if (!ids.includes(sessionId)) window.localStorage.setItem(SAVED_SESSION_IDS_KEY, JSON.stringify([...ids, sessionId]));
  } catch { /* The server list remains the source of truth when storage is unavailable. */ }
}

export function clearActiveSessionId() {
  try { window.localStorage.removeItem(ACTIVE_SESSION_KEY); } catch { /* Server sessions stay authoritative. */ }
}

export function forgetSavedSessionId(sessionId) {
  try { window.localStorage.setItem(SAVED_SESSION_IDS_KEY, JSON.stringify(readSavedSessionIds().filter((id) => id !== sessionId))); } catch { /* Server deletion remains authoritative. */ }
  if (readActiveSessionId() === sessionId) clearActiveSessionId();
}

export function pruneSessionShortcuts(serverIds) {
  const ids = new Set(serverIds);
  const hint = readActiveSessionId();
  if (hint && !ids.has(hint)) clearActiveSessionId();
  try { window.localStorage.setItem(SAVED_SESSION_IDS_KEY, JSON.stringify(readSavedSessionIds().filter((id) => ids.has(id)))); } catch { /* Shortcut only. */ }
}

export async function api(path, { method = "GET", body, headers, signal, adminKey, cache = "no-store" } = {}) {
  const payload = body == null ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    cache,
    signal,
    headers: {
      ...(payload != null ? { "Content-Type": "application/json" } : {}),
      ...(adminKey ? { "x-admin-key": adminKey } : {}),
      ...headers,
    },
    body: payload,
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || data.detail || "The request could not be completed.");
    error.status = response.status;
    error.payload = data;
    const authEntry = /\/api\/auth\/(signin|signup)(?:\?|$)/.test(path);
    if (response.status === 401 && !adminKey && !authEntry) onUnauthorized?.(error);
    throw error;
  }
  return data;
}
