const CHANNEL = "ecogyaan-site";

let examActive = false;
let channel = null;
let peerCount = 0;
let closeRequested = false;
const listeners = new Set();

export function setExamSessionActive(value) {
  examActive = Boolean(value);
  if (examActive) closeRequested = false;
}

export function examSessionActive() {
  return examActive;
}

export function isCaptureKey(event) {
  const key = String(event?.key || "");
  const lower = key.toLowerCase();
  if (key === "PrintScreen" || key === "F12" || key === "F11") return true;
  const meta = Boolean(event?.metaKey || event?.ctrlKey);
  if (meta && event?.shiftKey && ["3", "4", "5", "s"].includes(lower)) return true;
  if (meta && ["p", "s", "u"].includes(lower)) return true;
  return false;
}

function notify() {
  const snapshot = { peerCount, closeRequested };
  for (const listener of listeners) listener(snapshot);
}

function ensureChannel() {
  if (channel || typeof BroadcastChannel === "undefined") return;
  const id = globalThis.crypto?.randomUUID?.() || `tab-${Date.now()}`;
  channel = new BroadcastChannel(CHANNEL);
  const peers = new Map();
  const refresh = () => {
    const now = Date.now();
    for (const [peer, at] of peers) if (now - at > 2500) peers.delete(peer);
    peerCount = peers.size;
    notify();
  };
  channel.onmessage = (event) => {
    const data = event.data || {};
    if (data.id === id) return;
    if (data.type === "close-for-exam") {
      closeRequested = !examActive;
      notify();
      return;
    }
    if (data.type === "bye") peers.delete(data.id);
    else if (data.type === "beat" || data.type === "hello") {
      peers.set(data.id, Date.now());
      if (data.type === "hello") channel.postMessage({ type: "beat", id, at: Date.now() });
    }
    refresh();
  };
  setInterval(() => {
    channel.postMessage({ type: "beat", id, at: Date.now() });
    refresh();
  }, 1000);
  channel.postMessage({ type: "hello", id, at: Date.now() });
}

export function subscribeSiteTabs(listener) {
  ensureChannel();
  listeners.add(listener);
  listener({ peerCount, closeRequested });
  return () => listeners.delete(listener);
}

export function requestCloseOtherTabs() {
  ensureChannel();
  channel?.postMessage({ type: "close-for-exam", id: "exam", at: Date.now() });
}

export function dismissCloseRequest() {
  closeRequested = false;
  notify();
}

export async function lockCaptureKeys() {
  const keyboard = globalThis.navigator?.keyboard;
  if (!keyboard?.lock || !globalThis.document?.fullscreenElement) return false;
  try {
    await keyboard.lock(["PrintScreen", "Escape", "F11", "F12"]);
    return true;
  } catch {
    return false;
  }
}

export function blockPageCapture(onAttempt) {
  const onKey = (event) => {
    if (!isCaptureKey(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const lower = String(event.key || "").toLowerCase();
    onAttempt(lower === "p" ? "print" : "screenshot");
  };
  const onPrint = () => onAttempt("print");
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("beforeprint", onPrint);
  const devices = navigator.mediaDevices;
  const original = devices?.getDisplayMedia?.bind(devices);
  if (devices && original) {
    devices.getDisplayMedia = () => {
      onAttempt("screen");
      return Promise.reject(new DOMException("Screen sharing is blocked during an exam.", "NotAllowedError"));
    };
  }
  void lockCaptureKeys();
  const onFull = () => { void lockCaptureKeys(); };
  document.addEventListener("fullscreenchange", onFull);
  return () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("beforeprint", onPrint);
    document.removeEventListener("fullscreenchange", onFull);
    if (devices && original) devices.getDisplayMedia = original;
    navigator.keyboard?.unlock?.();
  };
}
