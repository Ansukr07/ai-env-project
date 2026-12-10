const REQUEST = "ecogyaan-tab-check-request";
const RESPONSE = "ecogyaan-tab-check-response";

window.addEventListener("message", async (event) => {
  if (event.source !== window || event.origin !== location.origin || event.data?.type !== REQUEST) return;
  const nonce = event.data.nonce;
  if (typeof nonce !== "string" || nonce.length > 100) return;
  try {
    const result = await chrome.runtime.sendMessage({
      type: event.data.action === "close" ? "ecogyaan-close-tabs" : "ecogyaan-count-tabs",
      expectedCount: event.data.expectedCount,
    });
    window.postMessage({ type: RESPONSE, nonce, count: result?.count, error: result?.error }, location.origin);
  } catch {
    window.postMessage({ type: RESPONSE, nonce, error: "Tab check extension unavailable" }, location.origin);
  }
});
