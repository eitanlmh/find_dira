// Runs on facebook.com/groups/* in the user's own browser. Reads posts as they appear while the
// user scrolls and forwards only likely apartment posts to FindDira (via the background worker).
(() => {
  const X = globalThis.FindDiraExtract;
  const seen = new Set();
  let pending = [];
  let flushTimer;
  let scanTimer;

  function scan() {
    for (const post of X.extractPosts(document, location.href)) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      if (X.isLikelyListing(post.text)) pending.push(post);
    }
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 2500);
  }

  function flush() {
    if (!pending.length) return;
    const posts = pending.splice(0, 50);
    chrome.runtime.sendMessage({ type: 'fd-posts', posts }).catch(() => undefined);
    if (pending.length) flushTimer = setTimeout(flush, 1000);
  }

  new MutationObserver(() => {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 1200);
  }).observe(document.body, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'fd-capture') return undefined;
    const expanded = X.expandAll(document);
    setTimeout(() => {
      seen.clear(); // re-read everything on the page, now with full texts
      scan();
      clearTimeout(flushTimer);
      flush();
      sendResponse({ expanded, posts: seen.size });
    }, expanded ? 900 : 50);
    return true;
  });

  scan();
})();
