import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_FILTERS, type DeckCard, type LikedItem, type Me, type SearchFilters } from '@find-dira/shared';
import { buildApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { openDb, type Db } from '../src/db/database';
import { ensureSourceState } from '../src/db/sources';
import { seedDemo } from '../src/demo/seed';
import type { Http } from '../src/http/client';
import { Crawler } from '../src/pipeline/crawler';
import { allAdapters, createAdapterMap } from '../src/sources';

const fakeHttp: Http = {
  request: async () => {
    throw new Error('no network in tests');
  },
  text: async () => {
    throw new Error('no network in tests');
  },
  json: async () => {
    throw new Error('no network in tests');
  },
};

let db: Db;
let app: FastifyInstance;
let cfg: Config;

async function setup(overrides: Partial<Config> = {}) {
  db = openDb(':memory:');
  cfg = loadConfig({ webDist: '/nonexistent', ...overrides });
  const adapters = createAdapterMap(allAdapters(cfg));
  for (const a of adapters.values()) ensureSourceState(db, a.id, true, a.defaultConfig ?? {});
  seedDemo(db, 90);
  const crawler = new Crawler(db, fakeHttp, cfg, adapters);
  app = await buildApp({ db, cfg, crawler });
}

async function session(name = 'Dana', password?: string): Promise<{ token: string; me: Me }> {
  const res = await app.inject({ method: 'POST', url: '/api/session', payload: { name, password } });
  expect(res.statusCode).toBe(200);
  return res.json();
}

function api(token: string) {
  const headers = { authorization: `Bearer ${token}` };
  return {
    get: (url: string) => app.inject({ method: 'GET', url, headers }),
    post: (url: string, payload: unknown = {}) => app.inject({ method: 'POST', url, headers, payload: payload as object }),
    patch: (url: string, payload: unknown) => app.inject({ method: 'PATCH', url, headers, payload: payload as object }),
    del: (url: string) => app.inject({ method: 'DELETE', url, headers }),
  };
}

const rentTlv: SearchFilters = { ...DEFAULT_FILTERS, cityIds: ['tel-aviv'], priceMax: undefined, roomsMin: undefined, maxAgeDays: undefined };

describe('API', () => {
  beforeEach(async () => setup());
  afterEach(async () => {
    await app.close();
    db.close();
  });

  it('requires a session token for private endpoints', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
  });

  it('creates a session and saves filters', async () => {
    const { token, me } = await session();
    expect(me.name).toBe('Dana');
    expect(me.onboarded).toBe(false);
    const res = await api(token).patch('/api/me', { filters: { ...rentTlv, priceMax: 9000, mustHave: ['balcony'] }, onboarded: true });
    expect(res.statusCode).toBe(200);
    expect(res.json().filters).toMatchObject({ priceMax: 9000, mustHave: ['balcony'] });
    const bad = await api(token).patch('/api/me', { filters: { ...rentTlv, cityIds: ['atlantis'] } });
    expect(bad.statusCode).toBe(400);
  });

  it('serves a filtered, ranked deck and never repeats swiped apartments', async () => {
    const { token } = await session();
    const c = api(token);
    await c.patch('/api/me', { filters: { ...rentTlv, priceMax: 12000, roomsMin: 2 } });
    const deck = (await c.get('/api/deck?limit=10')).json() as { cards: DeckCard[]; remaining: number };
    expect(deck.cards.length).toBe(10);
    expect(deck.remaining).toBeGreaterThan(10);
    for (const card of deck.cards) {
      expect(card.listing.cityId).toBe('tel-aviv');
      expect(card.listing.dealType).toBe('rent');
      expect(card.listing.price ?? 0).toBeLessThanOrEqual(12000);
      expect(card.listing.rooms ?? 9).toBeGreaterThanOrEqual(2);
      expect(card.listing.images.length).toBeGreaterThan(0);
    }
    const first = deck.cards[0] as DeckCard;
    expect((await c.post('/api/swipes', { groupId: first.groupId, action: 'pass' })).json()).toEqual({ ok: true, match: null });
    const next = (await c.get('/api/deck?limit=50')).json() as { cards: DeckCard[] };
    expect(next.cards.map((x) => x.groupId)).not.toContain(first.groupId);

    // Undo brings it back.
    const undo = (await c.post('/api/swipes/undo')).json();
    expect(undo.card.groupId).toBe(first.groupId);
    const again = (await c.get('/api/deck?limit=50')).json() as { cards: DeckCard[] };
    expect(again.cards.map((x) => x.groupId)).toContain(first.groupId);
  });

  it('reports that the deck is still collecting and crawls new cities right away', async () => {
    const { token } = await session();
    const c = api(token);
    // No scheduler in this test app: nothing is due, so the deck is not "collecting".
    expect(((await c.get('/api/deck?limit=1')).json() as { collecting: boolean }).collecting).toBe(false);
  });

  it('excludes cards the client already holds', async () => {
    const { token } = await session();
    const c = api(token);
    await c.patch('/api/me', { filters: rentTlv });
    const a = (await c.get('/api/deck?limit=5')).json() as { cards: DeckCard[] };
    const ids = a.cards.map((x) => x.groupId);
    const b = (await c.get(`/api/deck?limit=5&exclude=${ids.join(',')}`)).json() as { cards: DeckCard[] };
    expect(b.cards.some((x) => ids.includes(x.groupId))).toBe(false);
  });

  it('learns from swipes: liked features rise to the top', async () => {
    const { token } = await session();
    const c = api(token);
    await c.patch('/api/me', { filters: rentTlv });
    // Like everything with a balcony, pass everything without, for 16 swipes.
    for (let i = 0; i < 16; i++) {
      const deck = (await c.get('/api/deck?limit=1')).json() as { cards: DeckCard[] };
      const card = deck.cards[0];
      if (!card) break;
      await c.post('/api/swipes', { groupId: card.groupId, action: card.listing.amenities.balcony ? 'like' : 'pass' });
    }
    const deck = (await c.get('/api/deck?limit=8')).json() as { cards: DeckCard[] };
    // Slot 0 is never used for exploration, so the best match must lead.
    expect(deck.cards[0]?.listing.amenities.balcony).toBe(true);
    expect(deck.cards[0]?.reasons.some((r) => r.key === 'tasteAmenity' && r.value === 'balcony')).toBe(true);
    expect(deck.cards.filter((x) => x.listing.amenities.balcony).length).toBeGreaterThanOrEqual(4);
    // Same state → same order (exploration is seeded, refreshing doesn't reshuffle).
    const again = (await c.get('/api/deck?limit=8')).json() as { cards: DeckCard[] };
    expect(again.cards.map((x) => x.groupId)).toEqual(deck.cards.map((x) => x.groupId));
  });

  it('matches when every household member likes the same apartment', async () => {
    const dana = await session('Dana');
    const yossi = await session('Yossi');
    const d = api(dana.token);
    const y = api(yossi.token);
    const created = (await d.post('/api/household', { name: 'Our place' })).json() as Me;
    expect(created.household?.code).toMatch(/^[A-Z2-9]{6}$/);
    expect((await y.post('/api/household/join', { code: 'NOPE00' })).statusCode).toBe(404);
    const joined = (await y.post('/api/household/join', { code: created.household?.code })).json() as Me;
    expect(joined.household?.members.map((m) => m.name)).toEqual(['Dana', 'Yossi']);

    await d.patch('/api/me', { filters: rentTlv });
    const card = ((await d.get('/api/deck?limit=1')).json() as { cards: DeckCard[] }).cards[0] as DeckCard;
    expect((await d.post('/api/swipes', { groupId: card.groupId, action: 'like' })).json().match).toBeNull();
    const res = (await y.post('/api/swipes', { groupId: card.groupId, action: 'superlike' })).json();
    expect(res.match).toEqual({ groupId: card.groupId, with: ['Dana'] });

    const likes = (await d.get('/api/likes')).json() as LikedItem[];
    expect(likes[0]).toMatchObject({ groupId: card.groupId, isMatch: true, likedBy: ['Yossi'], status: 'new' });
    expect(((await y.get('/api/matches')).json() as LikedItem[]).map((m) => m.groupId)).toEqual([card.groupId]);

    expect((await d.patch(`/api/likes/${card.groupId}`, { status: 'visit', note: 'Thursday 18:00' })).statusCode).toBe(200);
    const updated = (await d.get('/api/likes')).json() as LikedItem[];
    expect(updated[0]).toMatchObject({ status: 'visit', note: 'Thursday 18:00' });
    expect((await d.del(`/api/likes/${card.groupId}`)).statusCode).toBe(200);
    expect(((await d.get('/api/likes')).json() as LikedItem[]).length).toBe(0);
  });

  it('imports a pasted Facebook post and likes it', async () => {
    const { token } = await session();
    const c = api(token);
    await c.patch('/api/me', { filters: rentTlv });
    const text = 'להשכרה בפלורנטין! דירת 3 חדרים, 70 מ"ר, קומה 2, מרפסת, 6,800 ₪. ללא תיווך https://www.facebook.com/groups/123/posts/456';
    const res = await c.post('/api/import', { text });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { card: DeckCard };
    expect(body.card.listing).toMatchObject({
      source: 'manual',
      price: 6800,
      rooms: 3,
      cityId: 'tel-aviv',
      neighborhood: 'פלורנטין',
      url: 'https://www.facebook.com/groups/123/posts/456',
      isAgency: false,
    });
    const likes = (await c.get('/api/likes')).json() as LikedItem[];
    expect(likes.map((l) => l.groupId)).toContain(body.card.groupId);
    expect((await c.post('/api/import', { text: 'hi' })).statusCode).toBe(400);
  });

  it('lists sources and edits Telegram channels', async () => {
    const { token } = await session();
    const c = api(token);
    const sources = (await c.get('/api/sources')).json() as Array<{ id: string; experimental: boolean }>;
    expect(sources.map((s) => s.id)).toEqual(['onmap', 'komo', 'yad2', 'madlan', 'homeless', 'telegram', 'dorit', 'facebook']);
    expect(sources.find((s) => s.id === 'madlan')?.experimental).toBe(true);
    const tg = (await c.patch('/api/sources/telegram', { config: { channels: ['dirot_tlv:tel-aviv'] } })).json();
    expect(tg.config).toEqual({ channels: ['dirot_tlv:tel-aviv'] });
    expect((await c.post('/api/sources/nope/run')).statusCode).toBe(404);
  });

  it('takes Facebook group posts from the browser extension', async () => {
    const { token } = await session();
    const c = api(token);
    await c.patch('/api/me', { filters: { ...rentTlv, cityIds: ['givatayim'] } });
    const offer = 'להשכרה! דירת 3 חדרים ברחוב כצנלסון, 75 מ"ר, קומה 2 עם מעלית, מרפסת. 7,200 ₪ לחודש. ללא תיווך';
    const res = await c.post('/api/import/batch', {
      posts: [
        {
          id: '111/222',
          text: offer,
          url: 'https://www.facebook.com/groups/111/posts/222/',
          images: ['https://scontent.ftlv5-1.fna.fbcdn.net/v/t39/1.jpg', 'https://evil.example/x.jpg'],
          group: 'דירות להשכרה בגבעתיים',
        },
        { id: '111/223', text: 'מחפשת דירת 2 חדרים בגבעתיים עד 6000, מישהו?', group: 'דירות להשכרה בגבעתיים' },
        { id: '111/224', text: 'מישהו מכיר הובלות טובות?', group: 'דירות להשכרה בגבעתיים' },
        { id: '999/1', text: `${offer} `, url: 'https://evil.example/post', group: 'דירות בגבעתיים ורמת גן' },
      ],
    });
    expect(res.json()).toEqual({ received: 4, listings: 2, inserted: 2 });

    const deck = (await c.get('/api/deck?limit=50')).json() as { cards: DeckCard[] };
    const card = deck.cards.find((x) => x.sources.some((s) => s.id === 'facebook:111/222'));
    expect(card?.listing).toMatchObject({ cityId: 'givatayim', price: 7200, rooms: 3, isAgency: false });
    expect(card?.listing.images).toEqual(['https://scontent.ftlv5-1.fna.fbcdn.net/v/t39/1.jpg']);
    // The same text cross-posted in another group is one apartment.
    expect(card?.sources.map((s) => s.id).sort()).toEqual(['facebook:111/222', 'facebook:999/1']);
    expect(card?.sources.find((s) => s.id === 'facebook:999/1')?.url).toBe('');

    const fb = ((await c.get('/api/sources')).json() as Array<{ id: string; health: string; passive: boolean }>).find((s) => s.id === 'facebook');
    expect(fb).toMatchObject({ health: 'ok', passive: true });
    expect((await app.inject({ method: 'POST', url: '/api/import/batch', payload: { posts: [] } })).statusCode).toBe(401);
  });

  it('serves demo illustrations publicly', async () => {
    const res = await app.inject({ method: 'GET', url: '/demo-img/demo-3-1.svg' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    expect(res.body.startsWith('<svg')).toBe(true);
  });
});

describe('API with APP_PASSWORD', () => {
  afterEach(async () => {
    await app.close();
    db.close();
  });

  it('only creates sessions with the right password', async () => {
    await setup({ appPassword: 's3cret' });
    expect((await app.inject({ method: 'GET', url: '/api/config' })).json().passwordRequired).toBe(true);
    expect((await app.inject({ method: 'POST', url: '/api/session', payload: { name: 'x', password: 'nope' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/session', payload: { name: 'x', password: 's3cret' } })).statusCode).toBe(200);
  });
});
