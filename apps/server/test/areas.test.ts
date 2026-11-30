import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { areaOfNeighborhood, cityAreas, DEFAULT_FILTERS, NEIGHBORHOODS, type DeckCard, type NormalizedListing, type SearchFilters } from '@find-dira/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { openDb, type Db } from '../src/db/database';
import { ensureSourceState } from '../src/db/sources';
import type { Http } from '../src/http/client';
import { Crawler } from '../src/pipeline/crawler';
import { ingestListing } from '../src/pipeline/ingest';
import { AreaLocator, nearestArea, streetArea } from '../src/ranking/areas';
import { allAdapters, createAdapterMap } from '../src/sources';

const noNetwork = async (): Promise<never> => {
  throw new Error('no network in tests');
};
const fakeHttp: Http = { request: noNetwork, text: noNetwork, json: noNetwork };

describe('Tel Aviv areas from neighborhood names', () => {
  // Names exactly as Yad2, OnMap and Komo returned them in a live crawl.
  const cases: Array<[string, string | undefined]> = [
    ['הצפון הישן - החלק הצפוני', 'old-north'], // Yad2
    ['הצפון הישן החלק הדרום מערבי', 'old-north'], // OnMap
    ['הצפון הישן', 'old-north'], // Komo
    ['הצפון החדש -החלק הצפוני', 'new-north'],
    ['הצפון החדש סביבת כיכר המדינה', 'new-north'],
    ['כיכר המדינה', 'new-north'],
    ['בבלי', 'new-north'],
    ['צמרות איילון, פארק צמרת', 'new-north'],
    ["נאות אפקה ב'", 'north-yarkon'],
    ["רמת אביב ג'", 'north-yarkon'],
    ['הגוש הגדול, רמת אביב החדשה, נופי ים', 'north-yarkon'],
    ["תכנית ל', למד", 'north-yarkon'],
    ['גני צהלה, רמות צהלה', 'north-yarkon'],
    ['שיכון דן, נווה דן', 'north-yarkon'],
    ['אזורי חן, גימל החדשה', 'north-yarkon'],
    ['המשתלה', 'north-yarkon'],
    ['גלילות', 'north-yarkon'],
    ['לב תל אביב, לב העיר צפון', 'center'],
    ['לב תל אביב החלק הצפוני', 'center'],
    ['אזור בית שטראוס וצפונית למגדל שלום', 'center'],
    ['גני שרונה, קרית הממשלה', 'center'],
    ['פלורנטין', 'south'],
    ['התקוה, בית יעקב, נווה צה"ל', 'south'],
    ['קריית שלום', 'south'],
    ['יד אליהו', 'east'],
    ['נווה ברבור, כפר שלם מערב', 'east'],
    ['צפון יפו, המושבה האמריקאית-גרמנית', 'jaffa'], // "north" Jaffa is not north Tel Aviv
    ["עג'מי, גבעת העליה", 'jaffa'],
    ['מכללת תל אביב יפו, דקר', 'jaffa'],
    ['תל אביב-יפו', undefined], // OnMap's city-level value: unknown, placed by other means
    ['שכונה שלא קיימת', undefined],
  ];
  it.each(cases)('%s → %s', (name, area) => {
    expect(areaOfNeighborhood('tel-aviv', name)).toBe(area);
  });

  it('places every Tel Aviv neighborhood the post parser knows', () => {
    const unplaced = NEIGHBORHOODS['tel-aviv']!.filter((n) => !areaOfNeighborhood('tel-aviv', n));
    expect(unplaced).toEqual([]);
  });

  it('only applies inside its city', () => {
    expect(areaOfNeighborhood('herzliya', 'הצפון הישן')).toBeUndefined();
    expect(cityAreas('herzliya')).toEqual([]);
  });
});

describe('placing listings without a known neighborhood', () => {
  const pts = [
    { lat: 32.1081, lng: 34.7968, area: 'north-yarkon' },
    { lat: 32.1084, lng: 34.7881, area: 'north-yarkon' },
    { lat: 32.0575, lng: 34.77, area: 'south' },
  ];
  it('uses nearby listings on the map', () => {
    expect(nearestArea(pts, 32.109, 34.797)).toBe('north-yarkon');
    expect(nearestArea(pts, 32.0569, 34.7696)).toBe('south');
    expect(nearestArea(pts, 32.0853, 34.7818)).toBeUndefined(); // nothing within 700 m
  });
  it('needs a clear majority near a border', () => {
    const border = [
      { lat: 32.08, lng: 34.78, area: 'old-north' },
      { lat: 32.0801, lng: 34.7801, area: 'center' },
    ];
    expect(nearestArea(border, 32.08005, 34.78005)).toBeUndefined();
  });
  it('uses the closest house number on the same street', () => {
    const refs = [
      { house: 190, area: 'new-north' },
      { house: 40, area: 'center' },
    ];
    expect(streetArea(refs, 176)).toBe('new-north');
    expect(streetArea(refs, 52)).toBe('center');
    expect(streetArea(refs, 110)).toBeUndefined(); // too far from both
    expect(streetArea([{ area: 'south' }, { area: 'south' }], undefined)).toBe('south');
    expect(streetArea([{ area: 'south' }, { area: 'east' }], undefined)).toBeUndefined();
  });
});

describe('deck with areas: north Tel Aviv, Ramat HaSharon and Herzliya', () => {
  let db: Db;
  let app: FastifyInstance;
  afterEach(async () => {
    await app.close();
    db.close();
  });

  const listing = (key: string, over: Partial<NormalizedListing>): NormalizedListing => ({
    source: 'yad2',
    sourceId: key,
    url: `https://example.com/${key}`,
    dealType: 'rent',
    cityId: 'tel-aviv',
    city: 'תל אביב-יפו',
    price: 7000,
    rooms: 3,
    amenities: {},
    images: [],
    description: `דירה ${key}`,
    ...over,
  });

  async function deckFor(filters: SearchFilters): Promise<string[]> {
    const session = (await app.inject({ method: 'POST', url: '/api/session', payload: { name: 'Eitan' } })).json() as { token: string };
    const headers = { authorization: `Bearer ${session.token}` };
    const patch = await app.inject({ method: 'PATCH', url: '/api/me', headers, payload: { filters, onboarded: true } });
    expect(patch.statusCode).toBe(200);
    const res = await app.inject({ method: 'GET', url: '/api/deck?limit=50', headers });
    expect(res.statusCode).toBe(200);
    const deck = res.json() as { cards: DeckCard[] };
    return deck.cards.flatMap((c) => c.sources.map((s) => s.url.split('/').pop()!)).sort();
  }

  async function setup() {
    db = openDb(':memory:');
    const cfg = loadConfig({ webDist: '/nonexistent' });
    const adapters = createAdapterMap(allAdapters(cfg));
    for (const a of adapters.values()) ensureSourceState(db, a.id, true, a.defaultConfig ?? {});
    app = await buildApp({ db, cfg, crawler: new Crawler(db, fakeHttp, cfg, adapters) });
    const all: NormalizedListing[] = [
      listing('old-north', { neighborhood: 'הצפון הישן - החלק הצפוני', street: 'בן יהודה', houseNumber: '210' }),
      listing('afeka', { source: 'onmap', neighborhood: "נאות אפקה ב'", street: 'מבצע קדש', houseNumber: '10' }),
      listing('kikar', { source: 'komo', neighborhood: 'כיכר המדינה', street: 'ויצמן', houseNumber: '60' }),
      listing('ramat-aviv-ref', { neighborhood: 'רמת אביב', street: 'איינשטיין', houseNumber: '40', lat: 32.1081, lng: 34.7968 }),
      listing('arlozorov-ref', { neighborhood: 'הצפון החדש - החלק הדרומי', street: 'ארלוזורוב', houseNumber: '190' }),
      listing('florentin-ref', { neighborhood: 'פלורנטין', street: 'ויטל', houseNumber: '5', lat: 32.0575, lng: 34.77 }),
      listing('center', { neighborhood: 'לב תל אביב, לב העיר צפון', street: 'שינקין', houseNumber: '20' }),
      listing('north-jaffa', { neighborhood: 'צפון יפו, המושבה האמריקאית-גרמנית', street: 'אילת', houseNumber: '12' }),
      // No usable neighborhood: placed from the map or the street, or not at all.
      listing('map-north', { source: 'onmap', neighborhood: 'תל אביב-יפו', street: 'חיים לבנון', houseNumber: '30', lat: 32.109, lng: 34.797 }),
      listing('map-south', { source: 'onmap', street: 'הרצל', houseNumber: '100', lat: 32.0569, lng: 34.7696 }),
      listing('street-north', { source: 'telegram', street: 'ארלוזורוב', houseNumber: '176' }),
      listing('unknown', { source: 'telegram' }),
      listing('ramat-hasharon', { cityId: 'ramat-hasharon', city: 'רמת השרון', neighborhood: 'מורשה', street: 'סוקולוב', houseNumber: '3' }),
      listing('herzliya', { cityId: 'herzliya', city: 'הרצליה', neighborhood: 'הרצליה פיתוח', street: 'בזל', houseNumber: '8' }),
      listing('haifa', { cityId: 'haifa', city: 'חיפה', neighborhood: 'כרמל', street: 'מוריה', houseNumber: '1' }),
    ];
    for (const l of all) ingestListing(db, l);
  }

  const base: SearchFilters = { ...DEFAULT_FILTERS, priceMax: undefined, roomsMin: undefined, maxAgeDays: undefined };

  it('keeps only the chosen Tel Aviv areas and the whole of the other cities', async () => {
    await setup();
    const got = await deckFor({
      ...base,
      cityIds: ['tel-aviv', 'ramat-hasharon', 'herzliya'],
      areas: ['tel-aviv/north-yarkon', 'tel-aviv/old-north', 'tel-aviv/new-north'],
    });
    expect(got).toEqual(
      ['afeka', 'arlozorov-ref', 'herzliya', 'kikar', 'map-north', 'old-north', 'ramat-aviv-ref', 'ramat-hasharon', 'street-north'].sort(),
    );
  });

  it('shows all of Tel Aviv without areas', async () => {
    await setup();
    const got = await deckFor({ ...base, cityIds: ['tel-aviv'] });
    expect(got).toHaveLength(12);
  });

  it('rejects areas that do not exist', async () => {
    await setup();
    const session = (await app.inject({ method: 'POST', url: '/api/session', payload: { name: 'X' } })).json() as { token: string };
    const headers = { authorization: `Bearer ${session.token}` };
    for (const areas of [['tel-aviv/nowhere'], ['haifa/north'], ['tel-aviv']]) {
      const res = await app.inject({ method: 'PATCH', url: '/api/me', headers, payload: { filters: { ...base, areas } } });
      expect(res.statusCode).toBe(400);
    }
  });
});

describe('where the map pin goes', () => {
  const listing = (key: string, over: Partial<NormalizedListing>): NormalizedListing => ({
    source: 'yad2',
    sourceId: key,
    url: `https://example.com/${key}`,
    dealType: 'rent',
    cityId: 'tel-aviv',
    city: 'תל אביב-יפו',
    price: 7000,
    rooms: 3,
    amenities: {},
    images: [],
    description: `דירה ${key}`,
    ...over,
  });

  it("uses the ad's own point, else estimates from the same street", () => {
    const db = openDb(':memory:');
    for (const l of [
      listing('a', { street: 'ארלוזורוב', houseNumber: '20', lat: 32.0866, lng: 34.7747 }),
      listing('b', { street: 'ארלוזורוב', houseNumber: '190', lat: 32.0886, lng: 34.7952 }),
      listing('c', { street: 'שביל המרץ', houseNumber: '2', lat: 32.0612, lng: 34.7801 }),
      listing('d', { street: 'שביל המרץ', houseNumber: '9', lat: 32.0618, lng: 34.7806 }),
    ])
      ingestListing(db, l);
    const at = new AreaLocator(db);
    const base = { cityId: 'tel-aviv' };
    expect(at.locate({ ...base, lat: 32.1, lng: 34.8 })).toEqual({ lat: 32.1, lng: 34.8 });
    // Komo-style ad: street and number, no point. Number 186 is nearest to 190.
    expect(at.locate({ ...base, street: 'רחוב ארלוזורוב', houseNumber: '186' })).toEqual({ lat: 32.0886, lng: 34.7952, approximate: true });
    // No number on a long street: no honest guess.
    expect(at.locate({ ...base, street: 'ארלוזורוב' })).toBeUndefined();
    // No number on a short street: its middle.
    const mid = at.locate({ ...base, street: 'שביל המרץ' });
    expect(mid?.approximate).toBe(true);
    expect(mid?.lat).toBeCloseTo(32.0615, 4);
    // Unknown street, or nothing at all.
    expect(at.locate({ ...base, street: 'רחוב שלא קיים', houseNumber: '3' })).toBeUndefined();
    expect(at.locate({ ...base })).toBeUndefined();
    db.close();
  });
});
