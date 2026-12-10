const MODES = new Set(["learning", "secure", "secure_strict"]);
const REVEAL = new Set(["immediate", "after_submit", "after_due"]);
export const INTEGRITY_CODES = new Set([
  "focus_lost", "focus_restored", "fullscreen_exit", "fullscreen_denied", "copy_attempt", "paste_attempt",
  "context_menu", "print_attempt", "screenshot_attempt", "screen_capture_attempt", "camera_covered",
  "devtools_suspect", "heartbeat", "heartbeat_miss", "multi_tab_suspect",
  "violation_threshold", "accessibility_ack",
]);
const DEDUCTIONS = {
  focus_lost: 4,
  fullscreen_exit: 6,
  fullscreen_denied: 3,
  copy_attempt: 5,
  print_attempt: 8,
  screenshot_attempt: 8,
  screen_capture_attempt: 8,
  camera_covered: 6,
  paste_attempt: 1,
  context_menu: 1,
  heartbeat_miss: 2,
  multi_tab_suspect: 15,
  violation_threshold: 10,
};
const GRACE_MS = 1500;
const hits = new Map();

export function isSecureMode(integrity) {
  return integrity?.mode === "secure" || integrity?.mode === "secure_strict";
}

export function normalizeIntegrity(value) {
  if (value == null) {
    return {
      mode: "learning",
      requireFullscreen: false,
      blockCopyPaste: false,
      trackFocusLoss: false,
      maxFocusLossWarnings: 3,
      autoSubmitOnMaxViolations: false,
      revealAnswers: "immediate",
      shuffleOptions: false,
      watermark: false,
    };
  }
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const mode = value.mode ?? "learning";
  if (!MODES.has(mode)) return null;
  const revealAnswers = value.revealAnswers ?? (mode === "learning" ? "immediate" : "after_due");
  if (!REVEAL.has(revealAnswers)) return null;
  const maxFocusLossWarnings = value.maxFocusLossWarnings ?? 3;
  if (!Number.isInteger(maxFocusLossWarnings) || maxFocusLossWarnings < 1 || maxFocusLossWarnings > 20) return null;
  const secure = mode !== "learning";
  return {
    mode,
    requireFullscreen: typeof value.requireFullscreen === "boolean" ? value.requireFullscreen : secure,
    blockCopyPaste: typeof value.blockCopyPaste === "boolean" ? value.blockCopyPaste : secure,
    trackFocusLoss: typeof value.trackFocusLoss === "boolean" ? value.trackFocusLoss : secure,
    maxFocusLossWarnings,
    autoSubmitOnMaxViolations: typeof value.autoSubmitOnMaxViolations === "boolean" ? value.autoSubmitOnMaxViolations : mode === "secure_strict",
    revealAnswers,
    shuffleOptions: value.shuffleOptions === true,
    watermark: typeof value.watermark === "boolean" ? value.watermark : secure,
  };
}

export function dueDateFromInput(dueAt) {
  if (typeof dueAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dueAt)) {
    const date = new Date(`${dueAt}T23:59:59.999Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(dueAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function pastDue(dueAt, now = Date.now()) {
  if (!dueAt) return false;
  const time = new Date(dueAt).getTime();
  return Number.isFinite(time) && time <= now;
}

export function revealPolicy(post) {
  return post?.integrity?.revealAnswers || (isSecureMode(post?.integrity) ? "after_due" : "immediate");
}

export function answersRevealed(post, now = new Date()) {
  const policy = revealPolicy(post);
  if (policy === "immediate" || policy === "after_submit") return true;
  if (!post?.dueAt) return false;
  return new Date(post.dueAt).getTime() <= new Date(now).getTime();
}

export function emptySummary() {
  return {
    focusLossCount: 0,
    fullscreenExitCount: 0,
    fullscreenDeniedCount: 0,
    copyAttemptCount: 0,
    printAttemptCount: 0,
    captureAttemptCount: 0,
    cameraCoveredCount: 0,
    criticalCount: 0,
    warningCount: 0,
    score: 100,
  };
}

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return undefined;
  const next = {};
  if (Number.isFinite(Number(meta.hiddenMs))) next.hiddenMs = Math.max(0, Math.min(Number(meta.hiddenMs), 86_400_000));
  if (typeof meta.reason === "string" && meta.reason.trim()) next.reason = meta.reason.trim().slice(0, 80);
  return Object.keys(next).length ? next : undefined;
}

export function summarizeIntegrity(events) {
  const summary = emptySummary();
  for (const event of events) {
    if (event.code === "focus_lost") summary.focusLossCount += 1;
    if (event.code === "fullscreen_exit") summary.fullscreenExitCount += 1;
    if (event.code === "fullscreen_denied") summary.fullscreenDeniedCount += 1;
    if (event.code === "copy_attempt") summary.copyAttemptCount += 1;
    if (event.code === "print_attempt") summary.printAttemptCount += 1;
    if (event.code === "screenshot_attempt" || event.code === "screen_capture_attempt") summary.captureAttemptCount += 1;
    if (event.code === "camera_covered") summary.cameraCoveredCount += 1;
    if (event.code === "violation_threshold" || event.code === "multi_tab_suspect") summary.criticalCount += 1;
    summary.score -= DEDUCTIONS[event.code] || 0;
  }
  summary.warningCount = summary.focusLossCount + summary.fullscreenExitCount + summary.fullscreenDeniedCount + summary.copyAttemptCount + summary.printAttemptCount + summary.captureAttemptCount + summary.cameraCoveredCount;
  summary.score = Math.max(0, summary.score);
  return summary;
}

export function recordIntegrityEvents(existing, incoming, { questionIndex = 0, maxWarnings = 3, now = new Date() } = {}) {
  if (!Array.isArray(incoming) || !incoming.length || incoming.length > 20) {
    const error = new Error("Send 1–20 integrity events.");
    error.status = 400;
    throw error;
  }
  if (incoming.some((event) => !INTEGRITY_CODES.has(event?.code))) {
    const error = new Error("One or more integrity event codes are not recognized.");
    error.status = 400;
    throw error;
  }
  const events = [...(existing || [])];
  for (const raw of incoming) {
    const meta = sanitizeMeta(raw.meta);
    if (raw.code === "focus_lost" && meta?.hiddenMs != null && meta.hiddenMs < GRACE_MS) continue;
    events.push({
      code: raw.code,
      at: now.toISOString(),
      ...(typeof raw.clientAt === "string" ? { clientAt: raw.clientAt.slice(0, 40) } : {}),
      questionIndex,
      ...(typeof raw.questionId === "string" ? { questionId: raw.questionId.slice(0, 80) } : {}),
      ...(meta ? { meta } : {}),
    });
  }
  let summary = summarizeIntegrity(events);
  if (summary.warningCount >= maxWarnings && !events.some((event) => event.code === "violation_threshold")) {
    events.push({ code: "violation_threshold", at: now.toISOString(), questionIndex, meta: { warningCount: summary.warningCount } });
    summary = summarizeIntegrity(events);
  }
  return { events: events.slice(-200), summary };
}

export function takeRateLimit(key, limit = 60, windowMs = 60_000, now = Date.now()) {
  const recent = (hits.get(key) || []).filter((stamp) => now - stamp < windowMs);
  if (recent.length >= limit) {
    const retryAfter = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
    hits.set(key, recent);
    return { limited: true, retryAfter };
  }
  recent.push(now);
  hits.set(key, recent);
  return { limited: false, retryAfter: 0 };
}

export function resetRateLimits() {
  hits.clear();
}
