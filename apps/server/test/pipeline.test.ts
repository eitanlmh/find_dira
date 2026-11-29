import { describe, expect, it } from 'vitest';
import { getCity, type NormalizedListing } from '@find-dira/shared';
import { loadConfig } from '../src/config';
import { openDb } from '../src/db/database';
import { getListing } from '../src/db/listings';
import { ensureSourceState, getSourceState } from '../src/db/sources';
import type { Http, HttpResponse } from '../src/http/client';
import { BlockedError } from '../src/http/errors';
import { isAllowed, parseRobots } from '../src/http/robots';
import { Crawler } from '../src/pipeline/crawler';
import { dedupKey, jaccard } from '../src/pipeline/dedup';
import { ingestListing } from '../src/pipeline/ingest';
import type { SourceAdapter } from '../src/sources/types';

const base = (over: Partial<NormalizedListing>): NormalizedListing => ({
  source: 'komo',
  sourceId: '1',
  url: 'https://example.com/1',
  dealType: 'rent',
  cityId: 'tel-aviv',
  city: 'תל אביב-יפו',
  amenities: {},
  images: [],
  ...over,
});

describe('price per m² sanity', () => {
  it('only compares like with like', async () => {
    const { isPpsqmComparable } = await import('../src/ranking/area-stats');
    expect(isPpsqmComparable({ propertyType: 'apartment', rooms: 3, sqm: 75 })).toBe(true);
    expect(isPpsqmComparable({ propertyType: 'house', rooms: 3, sqm: 140 })).toBe(false);
    expect(isPpsqmComparable({ propertyType: 'apartment', rooms: 2, sqm: 160 })).toBe(false);
    expect(isPpsqmComparable({ propertyType: 'room', rooms: 1, sqm: 12 })).toBe(false);
  });
});

describe('robots.txt', () => {
  const komo = `User-agent: *
Disallow: /api/
Allow: /api/modaot/tmunot/showPic/list/

User-agent: GPTBot
Disallow: /

User-agent: Googlebot
Allow: /
Disallow: /*currPage=`;
  it('applies the * group to us and honours Allow over a shorter Disallow', () => {
    const rules = parseRobots(komo, 'FindDira');
    expect(isAllowed(rules, '/code/nadlan/apartments-for-rent.asp?nehes=1&currPage=2')).toBe(true);
    expect(isAllowed(rules, '/api/modaot/list')).toBe(false);
    expect(isAllowed(rules, '/api/modaot/tmunot/showPic/list/?picNum=1')).toBe(true);
  });
  it('uses a group naming our agent when present', () => {
    const rules = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: FindDira\nDisallow: /private', 'FindDira');
    expect(isAllowed(rules, '/private/x')).toBe(false);
    expect(isAllowed(rules, '/public')).toBe(true);
  });
});

describe('dedup + ingest', () => {
  it('builds keys only with a full address', () => {
    expect(dedupKey(base({ street: "רח' הרצל", houseNumber: '10', rooms: 3 }))).toBe('rent|tel-aviv|הרצל|10|3');
    expect(dedupKey(base({ street: 'הרצל', rooms: 3 }))).toBeUndefined();
  });

  it('measures text similarity', () => {
    expect(jaccard('דירה יפה עם מרפסת גדולה וחניה', 'דירה יפה עם מרפסת גדולה וחניה!')).toBe(1);
    expect(jaccard('דירה יפה', 'פנטהאוז מפואר')).toBe(0);
  });

  it('groups the same apartment from two sources and tracks price drops', () => {
    const db = openDb(':memory:');
    const a = ingestListing(db, base({ source: 'komo', sourceId: '1', street: 'הרצל', houseNumber: '10', rooms: 3, floor: 2, price: 6000, sqm: 70 }));
    const b = ingestListing(db, base({ source: 'onmap', sourceId: 'X', street: "רח' הרצל", houseNumber: '10', rooms: 3, floor: 2, price: 6100, sqm: 72 }));
    const c = ingestListing(db, base({ source: 'onmap', sourceId: 'Y', street: 'הרצל', houseNumber: '10', rooms: 3, floor: 4, price: 6000 }));
    expect(a.status).toBe('new');
    expect(b.groupId).toBe(a.groupId);
    expect(c.groupId).not.toBe(a.groupId); // different floor = different apartment

    const again = ingestListing(db, base({ source: 'komo', sourceId: '1', price: 5700 }));
    expect(again.status).toBe('updated');
    expect(again.priceChanged).toBe(true);
    const stored = getListing(db, 'komo:1');
    expect(stored?.street).toBe('הרצל'); // not erased by the partial update
    expect(stored?.priceHistory.map((p) => p.price)).toEqual([6000, 5700]);
  });

  it('keeps the detail-page gallery when a list page re-sends one thumbnail', () => {
    const db = openDb(':memory:');
    ingestListing(db, base({ sourceId: 'img', images: ['a'] }));
    ingestListing(db, base({ sourceId: 'img', images: ['a', 'b', 'c'] }));
    ingestListing(db, base({ sourceId: 'img', images: ['a'] }));
    expect(getListing(db, 'komo:img')?.images).toEqual(['a', 'b', 'c']);
    ingestListing(db, base({ sourceId: 'img', images: ['x', 'y', 'z'] }));
    expect(getListing(db, 'komo:img')?.images).toEqual(['x', 'y', 'z']);
  });

  it('does not merge different apartments that share a template description', () => {
    const db = openDb(':memory:');
    const text = 'להשכרה דירת 3 חדרים מרווחת ומוארת עם מרפסת שמש, מעלית וחניה, קרוב לתחבורה ציבורית ולפארק. ללא תיווך! לפרטים נוספים צרו קשר.';
    const a = ingestListing(db, base({ sourceId: 't1', rooms: 3, price: 7000, street: 'דיזנגוף', description: text }));
    const b = ingestListing(db, base({ source: 'onmap', sourceId: 't2', rooms: 3, price: 7100, street: 'אבן גבירול', description: text }));
    const c = ingestListing(db, base({ source: 'onmap', sourceId: 't3', rooms: 3, price: 7050, description: text }));
    expect(b.groupId).not.toBe(a.groupId);
    expect(c.groupId).toBe(a.groupId); // nothing contradicts: same text, same price band
  });

  it('groups by location when there is no street', () => {
    const db = openDb(':memory:');
    const a = ingestListing(db, base({ sourceId: 'g1', lat: 32.08, lng: 34.78, rooms: 2, price: 5000 }));
    const b = ingestListing(db, base({ source: 'yad2', sourceId: 'g2', lat: 32.0801, lng: 34.7801, rooms: 2, price: 5100 }));
    const far = ingestListing(db, base({ source: 'yad2', sourceId: 'g3', lat: 32.09, lng: 34.78, rooms: 2, price: 5000 }));
    expect(b.groupId).toBe(a.groupId);
    expect(far.groupId).not.toBe(a.groupId);
  });
});

class FakeHttp implements Http {
  async request(): Promise<HttpResponse> {
    throw new Error('not used');
  }
  async text(): Promise<string> {
    return '';
  }
  async json<T>(): Promise<T> {
    return {} as T;
  }
}

describe('crawler', () => {
  const cfg = loadConfig({ maxDetailsPerRun: 10, staleAfterDays: 30 });
  const city = getCity('tel-aviv');
  if (!city) throw new Error('missing city');

  it('ingests listings, fetches details for new ones and records health', async () => {
    const db = openDb(':memory:');
    const adapter: SourceAdapter = {
      id: 'komo',
      name: 'Fake',
      homepage: '',
      description: '',
      experimental: false,
      mode: 'targets',
      supports: () => true,
      async *search() {
        yield base({ sourceId: 'a', price: 5000, rooms: 2 });
        yield base({ sourceId: 'b', price: 6000, rooms: 3 });
      },
      async details(l) {
        return { description: `details for ${l.sourceId}`, amenities: { elevator: true } };
      },
    };
    ensureSourceState(db, 'komo', true, {});
    const crawler = new Crawler(db, new FakeHttp(), cfg, new Map([['komo', adapter]]));
    const r = await crawler.runSource('komo', { targets: [{ city, dealType: 'rent' }] });
    expect(r).toMatchObject({ status: 'ok', found: 2, inserted: 2, details: 2 });
    expect(getListing(db, 'komo:a')?.description).toBe('details for a');
    expect(getListing(db, 'komo:a')?.amenities.elevator).toBe(true);
    expect(getSourceState(db, 'komo')).toMatchObject({ health: 'ok', lastFound: 2, lastNew: 2, failures: 0 });

    const second = await crawler.runSource('komo', { targets: [{ city, dealType: 'rent' }] });
    expect(second).toMatchObject({ inserted: 0, details: 0 });
  });

  it('marks a source blocked (and does not retry details) when bot protection answers', async () => {
    const db = openDb(':memory:');
    const adapter: SourceAdapter = {
      id: 'yad2',
      name: 'Fake',
      homepage: '',
      description: '',
      experimental: true,
      mode: 'targets',
      supports: () => true,
      // eslint-disable-next-line require-yield
      async *search() {
        throw new BlockedError('captcha', 'Redirected to a captcha (validate.perfdrive.com)');
      },
    };
    ensureSourceState(db, 'yad2', true, {});
    const crawler = new Crawler(db, new FakeHttp(), cfg, new Map([['yad2', adapter]]));
    const r = await crawler.runSource('yad2', { targets: [{ city, dealType: 'rent' }] });
    expect(r.status).toBe('blocked');
    expect(getSourceState(db, 'yad2')).toMatchObject({ health: 'blocked', failures: 1, message: 'Redirected to a captcha (validate.perfdrive.com)' });
  });

  it('reports a config problem instead of running', async () => {
    const db = openDb(':memory:');
    const adapter: SourceAdapter = {
      id: 'telegram',
      name: 'Fake',
      homepage: '',
      description: '',
      experimental: false,
      mode: 'feed',
      supports: () => true,
      configProblem: () => 'Add a channel',
      async *search() {},
    };
    ensureSourceState(db, 'telegram', true, {});
    const crawler = new Crawler(db, new FakeHttp(), cfg, new Map([['telegram', adapter]]));
    expect((await crawler.runSource('telegram')).status).toBe('disabled');
    expect(getSourceState(db, 'telegram')?.health).toBe('disabled');
  });
});
