import { findCityByName, toPositiveNumber, type DealType, type NormalizedListing } from '@find-dira/shared';
import { HttpStatusError, ParseError } from '../http/errors';
import { hebrewPropertyType } from './common';
import { get, isObject, numOrUndef, str, type JsonObject } from './embedded-json';
import type { AdapterContext, CrawlTarget, SourceAdapter } from './types';

/**
 * Yad2 (EXPERIMENTAL). Uses the map feed the yad2.co.il web app calls:
 *   GET https://gw.yad2.co.il/realestate-feed/{rent|forsale}/map?region=<id>&city=<CBS code>[&minPrice&maxPrice&minRooms&maxRooms]
 *
 * Checked live on 2026-11-29 (rent): it answers an honest User-Agent with JSON, returns at most ~200
 * markers (100 private + 100 agency, the rest as map clusters), and honours the price/rooms filters.
 * Its Radware bot manager starts redirecting to a captcha after ~9 quick requests, so this adapter
 * makes ONE request per city per run, waits 10 s between requests (see config), never fetches
 * per-listing pages, and reports a captcha as "blocked" so the scheduler backs off.
 */
const GW = 'https://gw.yad2.co.il';
const WEB = 'https://www.yad2.co.il';
const HEADERS = { accept: 'application/json', referer: `${WEB}/`, origin: WEB };

/** Region ids seen in live responses (1 מרכז והשרון, 2 דרום, 3 תל אביב והסביבה, 4 יהודה ושומרון, 7 צפון והעמקים). */
const KNOWN_REGIONS: Record<string, number> = {
  'tel-aviv': 3, 'bat-yam': 3, 'ramat-gan': 3, holon: 3,
  netanya: 1, 'rishon-lezion': 1, herzliya: 1, 'petah-tikva': 1,
  'beer-sheva': 2, eilat: 2, ashdod: 2, ashkelon: 2,
  'givat-zeev': 4, 'maale-adumim': 4, ariel: 4, 'beitar-illit': 4, efrat: 4,
  afula: 7, karmiel: 7, tiberias: 7, 'kiryat-shmona': 7, safed: 7, 'nof-hagalil': 7, harish: 7, 'beit-shean': 7,
  'migdal-haemek': 7, yokneam: 7,
};
/** Best guesses, tried first when discovering a city's region (5/6/8 were not observed: likely Jerusalem/Haifa). */
const GUESSED_REGIONS: Record<string, number> = {
  givatayim: 3, 'bnei-brak': 3, 'kiryat-ono': 3, 'or-yehuda': 3, azor: 3, 'givat-shmuel': 3, yehud: 3,
  'kfar-saba': 1, raanana: 1, 'hod-hasharon': 1, 'ramat-hasharon': 1, 'rosh-haayin': 1, rehovot: 1, 'nes-ziona': 1,
  modiin: 1, lod: 1, ramla: 1, yavne: 1, shoham: 1, elad: 1, 'kfar-yona': 1, 'even-yehuda': 1, 'tel-mond': 1, 'beer-yaakov': 1,
  gedera: 1, 'kiryat-gat': 2, 'kiryat-malakhi': 2, netivot: 2, ofakim: 2, sderot: 2, dimona: 2, arad: 2,
  'modiin-illit': 4, nazareth: 7, jerusalem: 5, 'beit-shemesh': 5, 'mevaseret-zion': 5,
  haifa: 6, 'kiryat-ata': 6, 'kiryat-bialik': 6, 'kiryat-motzkin': 6, 'kiryat-yam': 6, 'tirat-carmel': 6, nesher: 6, akko: 6,
  nahariya: 6, hadera: 8, 'pardes-hanna': 8, 'zichron-yaakov': 8, 'or-akiva': 8, caesarea: 8,
};
const ALL_REGIONS = [1, 2, 3, 4, 5, 6, 7, 8];
const NON_RESIDENTIAL = /חניה|חנייה|מחסן|מגרש|משרד|חנות|מבנה|נחלה/;

export function yad2ItemUrl(token: string): string {
  return `${WEB}/realestate/item/${token}`;
}

export function yad2FeedUrl(target: CrawlTarget, region: number, withFilters = true): string {
  const kind = target.dealType === 'rent' ? 'rent' : 'forsale';
  const params = new URLSearchParams({ region: String(region), city: String(target.city.cbs) });
  if (withFilters) {
    if (target.priceMin) params.set('minPrice', String(target.priceMin));
    if (target.priceMax) params.set('maxPrice', String(target.priceMax));
    if (target.roomsMin) params.set('minRooms', String(target.roomsMin));
    if (target.roomsMax) params.set('maxRooms', String(target.roomsMax));
  }
  return `${GW}/realestate-feed/${kind}/map?${params}`;
}

export function parseYad2Marker(o: JsonObject, dealType: DealType): NormalizedListing | null {
  const token = str(o.token);
  if (!token) return null;
  const details = o.additionalDetails;
  const typeText = str(get(details, 'property')) ?? '';
  if (NON_RESIDENTIAL.test(typeText)) return null;
  const address = o.address;
  const cityName = str(get(address, 'city'));
  const city = findCityByName(cityName);
  const meta = o.metaData;
  const images = [get(meta, 'coverImage'), ...(Array.isArray(get(meta, 'images')) ? (get(meta, 'images') as unknown[]) : [])]
    .map((u) => (typeof u === 'string' ? u : undefined))
    .filter((u): u is string => !!u && /^https?:\/\//.test(u));
  const adType = str(o.adType);
  const price = toPositiveNumber(o.price);
  const before = toPositiveNumber(o.priceBeforeTag);
  const extra: NonNullable<NormalizedListing['extra']> = {};
  if (before && price && before > price) extra.priceBefore = before;
  if (/סאבלט/.test(typeText)) extra.sublet = true;
  return {
    source: 'yad2',
    sourceId: token,
    url: yad2ItemUrl(token),
    dealType,
    propertyType: /סאבלט/.test(typeText) ? 'apartment' : hebrewPropertyType(typeText),
    price,
    rooms: numOrUndef(get(details, 'roomsCount')),
    sqm: numOrUndef(get(details, 'squareMeter')),
    floor: numOrUndef(get(address, 'house', 'floor')),
    cityId: city?.id,
    city: city?.he ?? cityName,
    neighborhood: str(get(address, 'neighborhood')),
    street: str(get(address, 'street')),
    houseNumber: str(get(address, 'house', 'number')),
    lat: numOrUndef(get(address, 'coords', 'lat')),
    lng: numOrUndef(get(address, 'coords', 'lon')),
    amenities: {},
    images: [...new Set(images)],
    isAgency: adType === 'private' ? false : adType === 'commercial' || adType === 'agency' ? true : undefined,
    postedAt: str(get(o, 'dates', 'approvedAt')) ?? str(get(o, 'dates', 'createdAt')),
    updatedAt: str(get(o, 'dates', 'updatedAt')),
    extra,
  };
}

export function parseYad2Feed(json: unknown, dealType: DealType): NormalizedListing[] {
  const markers = get(json, 'data', 'markers');
  if (!Array.isArray(markers)) throw new ParseError('Yad2 feed has no markers array');
  return markers
    .filter(isObject)
    .map((o) => parseYad2Marker(o, dealType))
    .filter((l): l is NormalizedListing => l !== null);
}

async function fetchFeed(ctx: AdapterContext, url: string): Promise<unknown> {
  return ctx.http.json(url, { headers: HEADERS, signal: ctx.signal, retries: 0 });
}

export const yad2Adapter: SourceAdapter = {
  id: 'yad2',
  name: 'Yad2',
  homepage: 'https://www.yad2.co.il',
  description: "Israel's largest classifieds site. Experimental: its bot manager allows only a few requests, best from a home connection.",
  experimental: true,
  mode: 'targets',
  supports: (t: CrawlTarget) => t.city.cbs !== undefined,
  defaultConfig: { regions: {} },
  async *search(target: CrawlTarget | undefined, ctx: AdapterContext) {
    if (!target?.city.cbs) return;
    const saved = (isObject(ctx.config.regions) ? ctx.config.regions : {}) as Record<string, number>;
    const cityId = target.city.id;
    let region = saved[cityId] ?? KNOWN_REGIONS[cityId];
    if (region === 0) return; // discovery found no region with listings for this city

    if (region === undefined) {
      // Discover once, without filters, then remember it.
      const order = [...new Set([GUESSED_REGIONS[cityId], ...ALL_REGIONS].filter((r): r is number => r !== undefined))];
      for (const r of order) {
        const items = parseYad2Feed(await fetchFeed(ctx, yad2FeedUrl(target, r, false)), target.dealType);
        if (items.length) {
          region = r;
          break;
        }
      }
      ctx.saveConfig({ regions: { ...saved, [cityId]: region ?? 0 } });
      ctx.log(`region for ${target.city.he}: ${region ?? 'none found'}`);
      if (region === undefined) return;
    }

    let json: unknown;
    try {
      json = await fetchFeed(ctx, yad2FeedUrl(target, region));
    } catch (err) {
      if (err instanceof HttpStatusError && err.status === 400) {
        throw new ParseError(`Yad2 rejected the query (${err.message}); the API parameters may have changed`);
      }
      throw err;
    }
    for (const item of parseYad2Feed(json, target.dealType)) yield item;
  },
};
