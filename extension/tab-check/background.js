chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!["ecogyaan-count-tabs", "ecogyaan-close-tabs"].includes(message?.type) || !sender.tab?.id) return;
  chrome.tabs.query({}).then(async (tabs) => {
    const others = tabs.filter((tab) => tab.id !== sender.tab.id);
    if (message.type === "ecogyaan-count-tabs") return respond({ count: others.length });
    if (!Number.isInteger(message.expectedCount) || message.expectedCount !== others.length) {
      return respond({ error: "Tab count changed. Review the count and try again." });
    }
    await chrome.tabs.remove(others.map((tab) => tab.id));
    respond({ count: 0 });
  }).catch(() => respond({ error: "Browser tab action failed" }));
  return true;
});
