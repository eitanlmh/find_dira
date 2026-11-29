import { findCityByName, madlanDocId, toPositiveNumber, type AmenityMap, type DealType, type NormalizedListing } from '@find-dira/shared';
import { ParseError } from '../http/errors';
import { amenityFromKey } from './common';
import { extractEmbeddedJson, findObjects, get, isObject, numOrUndef, str, type JsonObject } from './embedded-json';
import type { AdapterContext, CrawlTarget, SourceAdapter } from './types';

/**
 * Madlan (EXPERIMENTAL). Cloudflare blocked our cloud test environment outright, so this could not
 * be verified live. Madlan server-renders search results into the page state; instead of relying on
 * its private GraphQL schema we read the public search page and pick out objects that look like
 * listings ("bulletins": id + price + beds/area + address details). Blocks are reported, never bypassed.
 */
const WEB = 'https://www.madlan.co.il';

function looksLikeBulletin(o: JsonObject): boolean {
  if (typeof o.id !== 'string' || o.price === undefined) return false;
  if (o.beds === undefined && o.rooms === undefined && o.area === undefined) return false;
  if (!isObject(o.addressDetails) && typeof o.address !== 'string') return false;
  const type = str(o.poiType) ?? str(o.__typename) ?? '';
  return !/project/i.test(type);
}

export function parseMadlanBulletin(o: JsonObject, fallbackDeal: DealType): NormalizedListing | null {
  const id = str(o.id);
  if (!id) return null;
  const deal = str(o.dealType) ?? '';
  const dealType: DealType = /rent/i.test(deal) ? 'rent' : /buy|sale/i.test(deal) ? 'sale' : fallbackDeal;
  const ad = o.addressDetails;
  const cityName = str(get(ad, 'city'));
  const city = findCityByName(cityName);
  const amenities: AmenityMap = {};
  if (isObject(o.amenities)) {
    for (const [k, v] of Object.entries(o.amenities)) {
      const a = amenityFromKey(k);
      if (a && typeof v === 'boolean') amenities[a] = v;
    }
  }
  const images = (Array.isArray(o.images) ? o.images : [])
    .map((img) => str(get(img, 'imageUrl')) ?? (typeof img === 'string' ? img : undefined))
    .filter((u): u is string => !!u && /^https?:\/\//.test(u));
  const sellerType = str(get(o, 'poc', 'type')) ?? '';
  return {
    source: 'madlan',
    sourceId: id,
    url: `${WEB}/listings/${encodeURIComponent(id)}`,
    dealType,
    price: toPositiveNumber(o.price),
    rooms: numOrUndef(o.beds) ?? numOrUndef(o.rooms),
    sqm: numOrUndef(o.area),
    floor: numOrUndef(o.floor),
    totalFloors: numOrUndef(o.buildingFloors) ?? numOrUndef(o.floors),
    cityId: city?.id,
    city: city?.he ?? cityName,
    neighborhood: str(get(ad, 'neighbourhood')) ?? str(get(ad, 'neighborhood')),
    street: str(get(ad, 'streetName')),
    houseNumber: str(get(ad, 'streetNumber')),
    lat: numOrUndef(get(o, 'locationPoint', 'lat')),
    lng: numOrUndef(get(o, 'locationPoint', 'lng')),
    amenities,
    images,
    isAgency: /agent|broker/i.test(sellerType) ? true : /private|owner/i.test(sellerType) ? false : undefined,
    postedAt: str(o.firstTimeSeen),
    updatedAt: str(o.lastUpdated),
    description: str(o.description),
  };
}

export function parseMadlanPage(html: string, dealType: DealType): NormalizedListing[] {
  const roots = extractEmbeddedJson(html);
  if (!roots.length) throw new ParseError('Madlan page has no embedded state');
  const byId = new Map<string, NormalizedListing>();
  for (const o of roots.flatMap((r) => findObjects(r, looksLikeBulletin))) {
    const l = parseMadlanBulletin(o, dealType);
    if (l) byId.set(l.sourceId, l);
  }
  return [...byId.values()];
}

export const madlanAdapter: SourceAdapter = {
  id: 'madlan',
  name: 'Madlan',
  homepage: 'https://www.madlan.co.il',
  description: 'Real-estate search with neighborhood data. Experimental: Cloudflare-protected, best from a home connection.',
  experimental: true,
  mode: 'targets',
  supports: () => true,
  async *search(target: CrawlTarget | undefined, ctx: AdapterContext) {
    if (!target) return;
    const path = target.dealType === 'rent' ? 'for-rent' : 'for-sale';
    const html = await ctx.http.text(`${WEB}/${path}/${encodeURIComponent(madlanDocId(target.city))}`, { signal: ctx.signal });
    for (const item of parseMadlanPage(html, target.dealType)) yield item;
  },
};
