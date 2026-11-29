import {
  findCityByName,
  onmapCityName,
  parseListingText,
  type Amenity,
  type AmenityMap,
  type DealType,
  type NormalizedListing,
  type PropertyType,
} from '@find-dira/shared';
import { HttpStatusError, ParseError } from '../http/errors';
import { get, isObject, numOrUndef, str } from './embedded-json';
import type { AdapterContext, CrawlTarget, SourceAdapter } from './types';

/**
 * OnMap: public JSON API (phoenix.onmap.co.il) used by onmap.co.il.
 * Verified live on 2026-11-29: `mixed_search` returns every listing of a city in one response
 * (no paging; `$skip`/`page` are ignored or rejected), `properties/:id` returns the full listing.
 */
const API = 'https://phoenix.onmap.co.il/v1';

const PROPERTY_TYPES: Record<string, PropertyType> = {
  apartment: 'apartment',
  garden_apartment: 'garden_apartment',
  penthouse: 'penthouse',
  mini_penthouse: 'penthouse',
  roof_apartment: 'penthouse',
  duplex: 'duplex',
  triplex: 'duplex',
  studio: 'studio',
  loft: 'studio',
  private_house: 'house',
  cottage: 'house',
  villa: 'house',
  two_family_dwelling: 'house',
  semi_detached: 'house',
  unit: 'unit',
  housing_unit: 'unit',
};
const NON_RESIDENTIAL = /plot|land|farm|building|parking|storage|office|shop|store|warehouse|hall|clinic|industrial/;

const COMMODITIES: Record<string, Amenity> = {
  accessible: 'accessible',
  air_conditioner: 'airConditioning',
  air_conditioning: 'airConditioning',
  renovation: 'renovated',
  renovated: 'renovated',
  shelter: 'mamad',
  safe_room: 'mamad',
  mamad: 'mamad',
  elevator: 'elevator',
  storage: 'storage',
  storeroom: 'storage',
  furnished: 'furnished',
  furniture: 'furnished',
  pets: 'pets',
  pets_allowed: 'pets',
  bars: 'bars',
  window_bars: 'bars',
  solar_heater: 'solarHeater',
  sun_heater: 'solarHeater',
  boiler: 'solarHeater',
  balcony: 'balcony',
  sun_balcony: 'balcony',
  parking: 'parking',
  garden: 'garden',
};

function hasParking(parking: unknown): boolean | undefined {
  if (!isObject(parking)) return undefined;
  const vals = [parking.aboveground, parking.underground].map((v) => (v === null || v === undefined ? undefined : String(v)));
  if (vals.every((v) => v === undefined)) return undefined;
  return vals.some((v) => v !== undefined && v !== 'none' && v !== '0');
}

function citySlug(item: unknown): string | undefined {
  const tags = get(item, 'address', 'tags');
  if (Array.isArray(tags) && typeof tags[0] === 'string') return tags[0];
  const en = str(get(item, 'address', 'en', 'city_name'));
  return en?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function onmapUrl(item: unknown, dealType: DealType): string {
  // The per-listing page URL could not be verified (www.onmap.co.il is behind a Cloudflare challenge
  // from our test environment), so we link to the city's search page, whose format is confirmed.
  const slug = citySlug(item);
  return `https://www.onmap.co.il/en/search/homes/${dealType === 'rent' ? 'rent' : 'buy'}${slug ? `/${slug}` : ''}`;
}

export function parseOnmapItem(item: unknown, fallbackDeal: DealType): NormalizedListing | null {
  if (!isObject(item)) return null;
  const id = str(item.id);
  if (!id) return null;
  const type = str(item.property_type) ?? 'apartment';
  if (NON_RESIDENTIAL.test(type)) return null;
  if (str(item.section) && str(item.section) !== 'residence') return null;
  const dealType: DealType = str(item.search_option) === 'buy' ? 'sale' : str(item.search_option) === 'rent' ? 'rent' : fallbackDeal;
  const he = get(item, 'address', 'he');
  const en = get(item, 'address', 'en');
  const city = findCityByName(str(get(he, 'city_name'))) ?? findCityByName(str(get(en, 'city_name')));
  const info = get(item, 'additional_info');
  const images = Array.isArray(item.images)
    ? item.images.map((img) => str(get(img, 'gallery')) ?? str(get(img, 'full')) ?? str(get(img, 'thumbnail'))).filter((u): u is string => !!u)
    : [];
  const amenities: AmenityMap = {};
  const parking = hasParking(get(info, 'parking'));
  if (parking !== undefined) amenities.parking = parking;
  const currency = str(item.currency);
  return {
    source: 'onmap',
    sourceId: id,
    url: onmapUrl(item, dealType),
    dealType,
    propertyType: PROPERTY_TYPES[type] ?? 'other',
    price: currency && currency !== 'ILS' ? undefined : numOrUndef(item.price),
    rooms: numOrUndef(get(info, 'rooms')),
    sqm: numOrUndef(get(info, 'area', 'base')),
    floor: numOrUndef(get(info, 'floor', 'on_the')),
    totalFloors: numOrUndef(get(info, 'floor', 'out_of')),
    cityId: city?.id,
    city: city?.he ?? str(get(he, 'city_name')),
    neighborhood: str(get(he, 'neighborhood')) ?? str(get(en, 'neighborhood')),
    street: str(get(he, 'street_name')) ?? str(get(en, 'street_name')),
    houseNumber: str(get(he, 'house_number')) ?? str(get(en, 'house_number')),
    lat: numOrUndef(get(item, 'address', 'location', 'lat')),
    lng: numOrUndef(get(item, 'address', 'location', 'lon')),
    amenities,
    images,
    postedAt: str(item.created_at),
    updatedAt: str(item.search_date) ?? str(item.updated_at),
  };
}

export function parseOnmapSearch(json: unknown, dealType: DealType): NormalizedListing[] {
  const data = get(json, 'data');
  if (!Array.isArray(data)) throw new ParseError('OnMap search response has no data array');
  return data.map((it) => parseOnmapItem(it, dealType)).filter((l): l is NormalizedListing => l !== null);
}

export function parseOnmapDetails(json: unknown): Partial<NormalizedListing> | null {
  if (!isObject(json) || !str(json.id)) throw new ParseError('OnMap property response has no id');
  if (json.is_deleted === true || json.is_active === false) return null;
  const base = parseOnmapItem(json, 'rent');
  const info = get(json, 'additional_info');
  const description = str(json.description);
  const parsed = description ? parseListingText(description) : undefined;
  const amenities: AmenityMap = { ...(parsed?.amenities ?? {}), ...(base?.amenities ?? {}) };
  const commodities = Array.isArray(json.commodities) ? json.commodities : [];
  for (const c of commodities) {
    const key = typeof c === 'string' ? COMMODITIES[c] : undefined;
    if (key) amenities[key] = true;
  }
  const elevators = numOrUndef(get(info, 'elevators'));
  if (elevators !== undefined) amenities.elevator = elevators > 0;
  const balconies = numOrUndef(get(info, 'balconies'));
  if (balconies !== undefined && balconies > 0) amenities.balcony = true;
  const garden = numOrUndef(get(info, 'area', 'garden'));
  if (garden !== undefined && garden > 0) amenities.garden = true;

  const entry = get(info, 'entry_date');
  let entryDate: string | undefined;
  if (get(entry, 'immediate') === true) entryDate = 'immediate';
  else if (str(get(entry, 'date'))) entryDate = str(get(entry, 'date'))?.slice(0, 10);
  else if (get(entry, 'flexible') === true) entryDate = 'flexible';

  // "Agency" here means the renter pays a fee. A realtor listing that says "ללא עמלת תיווך" counts as no-fee.
  const realtor = json.realtor_property === true || get(json, 'contacts', 'primary', 'from_user_himself') === false;
  const isAgency = parsed?.isAgency === false ? false : json.realtor_property === undefined ? undefined : realtor;

  const extra: NonNullable<NormalizedListing['extra']> = {};
  const year = numOrUndef(get(info, 'construction_year'));
  if (year) extra.buildYear = year;
  const vaad = numOrUndef(get(info, 'payments', 'maintenance')) ?? parsed?.vaadBayit;
  if (vaad) extra.vaadBayit = vaad;
  const arnona = numOrUndef(get(info, 'payments', 'tax')) ?? parsed?.arnona;
  if (arnona) extra.arnona = arnona;
  const company = str(get(json, 'contacts', 'primary', 'company_name'));
  if (company) extra.agency = company;

  return {
    ...(base ?? {}),
    description,
    amenities,
    entryDate,
    isAgency,
    extra,
  };
}

async function searchCity(ctx: AdapterContext, option: 'rent' | 'buy', city: string): Promise<unknown> {
  const params = new URLSearchParams({ option, section: 'residence', city });
  return ctx.http.json(`${API}/properties/mixed_search?${params}`, { signal: ctx.signal });
}

export const onmapAdapter: SourceAdapter = {
  id: 'onmap',
  name: 'OnMap',
  homepage: 'https://www.onmap.co.il',
  description: 'Map-based listings site (owners and agents). Public JSON API, rent and sale.',
  experimental: false,
  mode: 'targets',
  supports: () => true,
  async *search(target: CrawlTarget | undefined, ctx: AdapterContext) {
    if (!target) return;
    const option = target.dealType === 'rent' ? 'rent' : 'buy';
    let json = await searchCity(ctx, option, onmapCityName(target.city));
    let items = parseOnmapSearch(json, target.dealType);
    if (!items.length && !get(json, 'meta', 'cityPolygon')) {
      // OnMap didn't geocode the English name: fall back to its Hebrew text match.
      json = await searchCity(ctx, option, target.city.he);
      items = parseOnmapSearch(json, target.dealType);
    }
    for (const item of items) yield item;
  },
  async details(listing: NormalizedListing, ctx: AdapterContext) {
    try {
      const json = await ctx.http.json(`${API}/properties/${encodeURIComponent(listing.sourceId)}`, { signal: ctx.signal });
      const patch = parseOnmapDetails(json);
      if (patch) patch.url = listing.url;
      return patch;
    } catch (err) {
      if (err instanceof HttpStatusError && err.status === 404) return null;
      throw err;
    }
  },
};
