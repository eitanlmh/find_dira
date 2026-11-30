// FindDira: read group posts from the Facebook page the user is looking at.
// Facebook's class names are obfuscated and change constantly, so this relies on its more stable
// markers: the post message attribute, ARIA post containers, and permalink URL patterns.
(function (root) {
  const MESSAGE = '[data-ad-preview="message"], [data-ad-comet-preview="message"]';
  const POST = '[aria-posinset], [role="article"]';
  const SEE_MORE = /^(see more|ראה עוד|הצג עוד|עוד)$/i;
  const LISTING_HINT =
    /להשכרה|להשכיר|השכרה|שכירות|למכירה|סאבלט|דירה|דירת|חדרים|חד['׳]|מ["״']{1,2}ר|₪|ש["״]ח|שקל|for rent|for sale|apartment|bedroom|sublet|\brooms?\b/i;

  /** Outermost post container (comments are articles nested inside the post). */
  function topLevelPost(el) {
    let post = el.closest(POST);
    while (post && post.parentElement && post.parentElement.closest(POST)) post = post.parentElement.closest(POST);
    return post;
  }

  function cleanMessage(text) {
    return String(text || '')
      .replace(/\s*(?:…|\.\.\.)?\s*(?:See more|ראה עוד|הצג עוד)\s*$/i, '')
      .replace(/[ \t ]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function groupOf(post, pageUrl, doc) {
    for (const a of post.querySelectorAll('a[href*="/groups/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/groups\/([^/?#]+)\/?(?:[?#]|$)/);
      const name = (a.textContent || '').trim();
      if (m && m[1] !== 'feed' && name) return { id: m[1], name };
    }
    const pm = new URL(pageUrl).pathname.match(/^\/groups\/([^/]+)/);
    if (pm && pm[1] !== 'feed') {
      const name = (doc.title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*\|\s*Facebook\s*$/i, '').trim();
      return { id: pm[1], name: name || undefined };
    }
    return undefined;
  }

  function permalinkOf(post, group) {
    for (const a of post.querySelectorAll('a[href]')) {
      const href = a.href || '';
      let m = href.match(/\/groups\/([^/?#]+)\/(?:posts|permalink)\/(\d+)/);
      if (m) return { groupId: m[1], postId: m[2] };
      m = href.match(/[?&]story_fbid=(\d+)/) || href.match(/[?&]set=gm\.(\d+)/) || href.match(/[?&]multi_permalinks=(\d+)/);
      if (m) return { groupId: group && group.id, postId: m[1] };
    }
    return undefined;
  }

  function imagesOf(post) {
    const out = [];
    for (const img of post.querySelectorAll('img')) {
      const src = img.currentSrc || img.src || '';
      if (!/^https:\/\/[a-z0-9.-]+\.fbcdn\.net\//i.test(src)) continue;
      // Displayed size tells post photos from avatars/emoji (Facebook serves avatars at high
      // resolution but shows them at ~40px); fall back to the file's size before layout.
      const w = img.width || img.naturalWidth || 0;
      if (w && w < 120) continue;
      if (!out.includes(src)) out.push(src);
    }
    return out.slice(0, 10);
  }

  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }

  /** Expand truncated posts ("See more"). Only called when the user presses "capture now". */
  function expandAll(doc) {
    let n = 0;
    for (const msg of doc.querySelectorAll(MESSAGE)) {
      for (const b of msg.querySelectorAll('[role="button"]')) {
        if (SEE_MORE.test((b.textContent || '').trim())) {
          b.click();
          n++;
        }
      }
    }
    return n;
  }

  function extractPosts(doc, pageUrl) {
    const results = [];
    const seen = new Set();
    for (const msg of doc.querySelectorAll(MESSAGE)) {
      const post = topLevelPost(msg) || msg.parentElement;
      if (!post || seen.has(post)) continue;
      seen.add(post);
      const text = cleanMessage(msg.innerText || msg.textContent);
      if (text.length < 20) continue;
      const group = groupOf(post, pageUrl, doc);
      const link = permalinkOf(post, group);
      const gid = (link && link.groupId) || (group && group.id);
      results.push({
        id: link ? `${gid || 'g'}/${link.postId}` : `${gid || 'g'}/t${hash(text.slice(0, 500))}`,
        text,
        url: link && gid ? `https://www.facebook.com/groups/${gid}/posts/${link.postId}/` : undefined,
        images: imagesOf(post),
        group: group && group.name,
      });
    }
    return results;
  }

  function isLikelyListing(text) {
    return typeof text === 'string' && text.length >= 30 && LISTING_HINT.test(text);
  }

  root.FindDiraExtract = { extractPosts, isLikelyListing, cleanMessage, expandAll };
})(globalThis);
