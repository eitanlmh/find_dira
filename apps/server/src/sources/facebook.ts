import type { SourceAdapter } from './types';

/**
 * Facebook groups. Not crawled by the server (Facebook forbids automated access and detects
 * automated logins). Instead the FindDira browser extension, running in the user's own logged-in
 * browser, reads the group posts the user scrolls past and sends likely apartment posts to
 * POST /api/import/batch. This passive adapter only gives the source a place on the Sources page.
 */
export const facebookAdapter: SourceAdapter = {
  id: 'facebook',
  name: 'Facebook groups',
  homepage: 'https://www.facebook.com/groups/feed/',
  description: 'Posts from the groups you are in, collected by the FindDira browser extension while you browse.',
  experimental: false,
  mode: 'feed',
  passive: true,
  supports: () => false,
  async *search() {
    // Filled by the browser extension; nothing to crawl.
  },
};
