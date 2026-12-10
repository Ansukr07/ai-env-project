const REQUEST = "ecogyaan-tab-check-request";
const RESPONSE = "ecogyaan-tab-check-response";

function requestBrowserTabs(action, expectedCount, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const nonce = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    const onMessage = (event) => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== RESPONSE || event.data.nonce !== nonce) return;
      finish(Number.isInteger(event.data.count) && event.data.count >= 0 ? { status: "ready", count: event.data.count } : { status: "unavailable", count: null, error: event.data.error });
    };
    const timer = setTimeout(() => finish({ status: "unavailable", count: null }), timeoutMs);
    window.addEventListener("message", onMessage);
    window.postMessage({ type: REQUEST, nonce, action, expectedCount }, location.origin);
  });
}

export function countBrowserTabs(timeoutMs) {
  return requestBrowserTabs("count", undefined, timeoutMs);
}

export function closeBrowserTabs(expectedCount) {
  return requestBrowserTabs("close", expectedCount, 5000);
}
