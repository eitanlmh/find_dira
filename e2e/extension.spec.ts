import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

/**
 * Loads the real FindDira browser extension in Chromium and serves a fake Facebook group page at
 * a facebook.com URL (markup modelled on Facebook's stable markers: aria-posinset containers,
 * data-ad-comet-preview="message", /groups/<id>/posts/<id> permalinks, fbcdn images).
 * The extension must forward apartment posts to the FindDira test server.
 */

const post = (n: number, body: string, extra = '') => `
  <div aria-posinset="${n}">
    <div><a href="https://www.facebook.com/groups/givatayim.rent/" role="link">דירות להשכרה בגבעתיים</a> ${extra}</div>
    <div data-ad-comet-preview="message"><div dir="auto">${body}</div></div>
    <div role="article" aria-label="תגובה"><div dir="auto">מתעניין! שלחתי הודעה 7000 ₪?</div></div>
  </div>`;

const PAGE = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>(3) דירות להשכרה בגבעתיים | Facebook</title></head><body>
<div role="feed" id="feed">
  ${post(
    1,
    'להשכרה! דירת 3 חדרים ברחוב כצנלסון 12, 75 מ"ר, קומה 2 עם מעלית ומרפסת. 7,200 ₪ לחודש. ללא תיווך… <div role="button">ראה עוד</div>',
    `<a href="https://www.facebook.com/groups/givatayim.rent/posts/1234567890/?__cft__[0]=abc">שעתיים</a>
     <a href="https://www.facebook.com/photo/?fbid=99&set=gm.1234567890"><img src="https://scontent.ftlv5-1.fna.fbcdn.net/v/t39/apt1.jpg" width="600" height="400"></a>
     <img src="https://scontent.ftlv5-1.fna.fbcdn.net/v/t39/avatar.jpg" width="40" height="40">`,
  )}
  ${post(2, 'מחפשת דירת 2 חדרים בגבעתיים עד 6,000 ₪, מישהו מכיר משהו?')}
  ${post(3, 'מוכרת ספה תלת מושבית במצב מעולה, 500 ש"ח, איסוף מגבעתיים')}
  ${post(4, 'דירת 4 חדרים בבורוכוב, 95 מ"ר, קומה 3, ממ"ד וחניה. 8,900 ₪. כניסה מיידית')}
</div>
<script>
  // Infinite scroll: another post shows up a bit later.
  setTimeout(() => document.getElementById('feed').insertAdjacentHTML('beforeend', ${JSON.stringify(
    post(5, 'סאבלט לחודשיים: 2.5 חדרים, 60 מ"ר, 5,400 ש"ח כולל חשבונות, מרפסת שמש'),
  )}), 1500);
</script>
</body></html>`;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('the browser extension sends apartment posts from Facebook groups to FindDira', async ({ request, baseURL }) => {
  const session = (await (await request.post('/api/session', { data: { name: 'FB' } })).json()) as { token: string };
  const headers = { authorization: `Bearer ${session.token}` };
  await request.patch('/api/me', {
    headers,
    data: {
      filters: { dealType: 'rent', cityIds: ['givatayim'], neighborhoods: [], mustHave: [], noAgency: false, requirePhotos: false, propertyTypes: [] },
      onboarded: true,
    },
  });

  const ext = path.resolve('extension');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await worker.evaluate(
      ({ url, key }) => (globalThis as unknown as { chrome: { storage: { local: { set(v: object): Promise<void> } } } }).chrome.storage.local.set({ fdUrl: url, fdKey: key }),
      { url: baseURL, key: session.token },
    );
    await context.route('https://www.facebook.com/groups/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: PAGE }));
    await context.route('https://*.fbcdn.net/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));

    const page = await context.newPage();
    await page.goto('https://www.facebook.com/groups/givatayim.rent/');

    type Card = { sources: Array<{ source: string; url: string }>; listing: { price?: number; rooms?: number; cityId?: string; images: string[]; isAgency?: boolean } };
    const facebookCards = async () =>
      ((await (await request.get('/api/deck?limit=50', { headers })).json()) as { cards: Card[] }).cards.filter((c) =>
        c.sources.some((s) => s.source === 'facebook'),
      );
    await expect.poll(async () => (await facebookCards()).length, { timeout: 20_000 }).toBe(3);

    const cards = await facebookCards();
    const first = cards.find((c) => c.listing.price === 7200);
    expect(first?.sources[0]?.url).toBe('https://www.facebook.com/groups/givatayim.rent/posts/1234567890/');
    expect(first?.listing).toMatchObject({ rooms: 3, cityId: 'givatayim', isAgency: false });
    expect(first?.listing.images).toEqual(['https://scontent.ftlv5-1.fna.fbcdn.net/v/t39/apt1.jpg']);
    expect(cards.map((c) => c.listing.price).sort()).toEqual([5400, 7200, 8900]);

    // The popup shows what was sent.
    const extId = new URL(worker.url()).host;
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    await expect(popup.locator('#stats')).toContainText('3');
  } finally {
    await context.close();
  }
});
