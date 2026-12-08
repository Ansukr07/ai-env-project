import { timingSafeEqual } from "node:crypto";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 20;
const failures = new Map();

function clientKey(req) {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

export function resetAdminFailures() {
  failures.clear();
}

export function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_API_KEY;
  const provided = req.get("x-admin-key") || "";
  if (!expected) return res.status(503).json({ error: "Staff review is not configured. Set ADMIN_API_KEY on the API server." });
  const key = clientKey(req);
  const now = Date.now();
  const prior = failures.get(key);
  if (prior && now - prior.startedAt >= WINDOW_MS) failures.delete(key);
  const active = failures.get(key);
  if (active?.count >= MAX_FAILURES) {
    res.set("Retry-After", String(Math.ceil((WINDOW_MS - (now - active.startedAt)) / 1000)));
    return res.status(429).json({ error: "Too many unsuccessful staff sign-in attempts. Try again later." });
  }
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(provided);
  if (expectedBytes.length !== providedBytes.length || !timingSafeEqual(expectedBytes, providedBytes)) {
    const state = failures.get(key) ?? { startedAt: now, count: 0 };
    state.count += 1;
    failures.set(key, state);
    return res.status(401).json({ error: "A valid staff review key is required." });
  }
  failures.delete(key);
  next();
}
