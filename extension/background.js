// Sends batches of posts to the user's FindDira (POST /api/import/batch) and keeps simple counters.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'fd-posts') return undefined;
  send(msg.posts).then(sendResponse, (err) => sendResponse({ error: String(err && err.message ? err.message : err) }));
  return true;
});

async function send(posts) {
  const { fdUrl, fdKey, stats } = await chrome.storage.local.get(['fdUrl', 'fdKey', 'stats']);
  if (!fdUrl || !fdKey) {
    await chrome.storage.local.set({ lastError: 'not_configured' });
    return { error: 'not_configured' };
  }
  let res;
  try {
    res = await fetch(new URL('/api/import/batch', fdUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${fdKey}` },
      body: JSON.stringify({ posts }),
    });
  } catch (err) {
    await chrome.storage.local.set({ lastError: 'unreachable' });
    return { error: 'unreachable' };
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = body.error || `HTTP ${res.status}`;
    await chrome.storage.local.set({ lastError: error });
    return { error };
  }
  const s = stats || { sent: 0, listings: 0, inserted: 0 };
  const next = {
    sent: s.sent + posts.length,
    listings: s.listings + (body.listings || 0),
    inserted: s.inserted + (body.inserted || 0),
    lastSync: new Date().toISOString(),
  };
  await chrome.storage.local.set({ stats: next, lastError: null });
  if (body.inserted) chrome.action.setBadgeText({ text: String(next.inserted) }).catch(() => undefined);
  return body;
}
