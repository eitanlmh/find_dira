import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_FILTERS, type SourceInfo } from '@find-dira/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { openDb, type Db } from '../src/db/database';
import { getListing } from '../src/db/listings';
import { ensureSourceState, getSourceState } from '../src/db/sources';
import type { Http } from '../src/http/client';
import { Crawler } from '../src/pipeline/crawler';
import { allAdapters, createAdapterMap } from '../src/sources';
import { parseDoritListings, toolError, toolPayload } from '../src/sources/dorit/parse';
import { SEARCH_RESULT, startMockDorit, type MockDorit } from './dorit-mock';

describe('Dorit result parsing', () => {
  it('finds listings anywhere in the payload and maps flexible field names', () => {
    const listings = parseDoritListings(SEARCH_RESULT, 'rent');
    expect(listings.map((l) => l.sourceId)).toEqual(['101', '102']);
    expect(listings[0]).toMatchObject({
      source: 'dorit',
      url: 'https://dorit.bot/apartment/101',
      price: 7200,
      rooms: 3,
      sqm: 70,
      floor: 2,
      cityId: 'tel-aviv',
      neighborhood: 'פלורנטין',
      street: 'ויטל',
      houseNumber: '5',
      isAgency: false,
      extra: { via: 'facebook_group' },
    });
    expect(listings[0]?.amenities).toEqual({ balcony: true, elevator: false });
    expect(listings[1]).toMatchObject({ cityId: 'tel-aviv', neighborhood: 'הצפון הישן', images: ['https://cdn.dorit.example/102.jpg'] });
    expect(listings[1]?.amenities).toEqual({ parking: true, mamad: true });
  });

  it('reads the error contract Dorit uses', () => {
    const err = toolError({
      isError: true,
      content: [{ type: 'text', text: '{"error":"access_required","message":"trial ended","renew_url":"https://dorit.bot/payment"}' }],
    });
    expect(err).toEqual({ code: 'access_required', message: 'trial ended', renewUrl: 'https://dorit.bot/payment' });
    expect(toolPayload({ structuredContent: { listings: [] } })).toEqual({ listings: [] });
  });
});

const noNetwork: Http = {
  request: async () => {
    throw new Error('no network');
  },
  text: async () => {
    throw new Error('no network');
  },
  json: async () => {
    throw new Error('no network');
  },
};

describe('Dorit connection (OAuth + MCP against a local mock)', () => {
  let mock: MockDorit;
  let db: Db;
  let app: FastifyInstance;
  let crawler: Crawler;
  let token: string;

  beforeAll(async () => {
    mock = await startMockDorit();
    const cfg = loadConfig({ doritMcpUrl: mock.mcpUrl, webDist: '/nonexistent', maxDetailsPerRun: 10, publicUrl: 'http://localhost:8787' });
    db = openDb(':memory:');
    const adapters = createAdapterMap(allAdapters(cfg));
    for (const a of adapters.values()) ensureSourceState(db, a.id, true, a.defaultConfig ?? {});
    crawler = new Crawler(db, noNetwork, cfg, adapters);
    app = await buildApp({ db, cfg, crawler });
    token = (await app.inject({ method: 'POST', url: '/api/session', payload: { name: 'Dana' } })).json().token;
    await app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { filters: { ...DEFAULT_FILTERS, cityIds: ['tel-aviv'], priceMax: 10000, roomsMin: 2 } },
    });
  });

  afterAll(async () => {
    await app.close();
    db.close();
    await mock.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });
  const doritInfo = async () =>
    ((await app.inject({ method: 'GET', url: '/api/sources', headers: auth() })).json() as SourceInfo[]).find((s) => s.id === 'dorit');

  it('asks the user to connect before it can run', async () => {
    const r = await crawler.runSource('dorit');
    expect(r.status).toBe('disabled');
    expect(r.message).toMatch(/Connect your Dorit account/);
    expect((await doritInfo())?.config).toMatchObject({ connected: false });
  });

  it('connects through the OAuth flow and syncs listings', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/sources/dorit/connect', headers: auth() });
    expect(res.statusCode).toBe(200);
    const authorizeUrl = new URL(res.json().authorizeUrl as string);
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe(`${mock.url}/oauth/authorize`);
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe('http://localhost:8787/api/dorit/callback');
    expect(mock.state.registrations).toBe(1);

    // The "user" approves; Dorit redirects the browser back to FindDira.
    const approved = await fetch(authorizeUrl, { redirect: 'manual' });
    const back = new URL(approved.headers.get('location') ?? '');
    const forged = await app.inject({ method: 'GET', url: `/api/dorit/callback?code=x&state=wrong` });
    expect(forged.headers.location).toBe('/sources?dorit=error&reason=state_mismatch');
    const cb = await app.inject({ method: 'GET', url: `${back.pathname}${back.search}` });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe('/sources?dorit=connected');

    const info = await doritInfo();
    expect(info?.config).toMatchObject({ connected: true });
    expect(JSON.stringify(info)).not.toMatch(/tok-|refresh-1|client-1/); // secrets stay on the server

    // The callback kicked off a sync in the background.
    await vi.waitFor(() => expect(getSourceState(db, 'dorit')?.health).toBe('ok'), { timeout: 10_000 });
    const search = mock.state.calls.find((c) => c.name === 'search_listings');
    expect(search?.args).toMatchObject({ cities: ['tel-aviv'], transaction_type: 'rent', max_price: 10000, min_rooms: 2, llm_model: 'none' });
    const l101 = getListing(db, 'dorit:101');
    expect(l101).toMatchObject({ price: 7200, cityId: 'tel-aviv', entryDate: '2027-01-01', isAgency: false, active: true });
    expect(l101?.images).toEqual(['https://cdn.dorit.example/101-1.jpg', 'https://cdn.dorit.example/101-2.jpg']);
    expect(l101?.description).toContain('פלורנטין');
    expect(getListing(db, 'dorit:102')?.active).toBe(false); // get_listing said taken_down
  });

  it('refreshes an expired access token by itself', async () => {
    mock.state.tokens.clear(); // every access token is now rejected
    const r = await crawler.runSource('dorit');
    expect(r.status).toBe('ok');
    expect(mock.state.refreshes).toBe(1);
  });

  it('reports a lapsed subscription with the renew link and backs off', async () => {
    mock.state.access = false;
    const r = await crawler.runSource('dorit');
    expect(r.status).toBe('blocked');
    expect(r.message).toMatch(/Dorit subscription needed/);
    expect((await doritInfo())?.config).toMatchObject({ connected: true, renewUrl: 'https://dorit.example/pay' });
    mock.state.access = true;
    expect((await crawler.runSource('dorit')).status).toBe('ok');
    expect((await doritInfo())?.config?.renewUrl).toBeUndefined();
  });

  it('disconnects', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/sources/dorit/disconnect', headers: auth() });
    expect(res.json().config).toMatchObject({ connected: false });
    expect((await crawler.runSource('dorit')).status).toBe('disabled');
  });
});
