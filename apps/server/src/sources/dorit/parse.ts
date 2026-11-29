import {
  findCityByName,
  getCity,
  parseRooms,
  toPositiveNumber,
  type Amenity,
  type AmenityMap,
  type DealType,
  type NormalizedListing,
  type PropertyType,
} from '@find-dira/shared';
import { findObjects, get, isObject, numOrUndef, str, type Json, type JsonObject } from '../embedded-json';

/**
 * Turning Dorit's MCP tool results into listings.
 *
 * Dorit documents its tools' inputs, not their outputs, and the account used while building this
 * had no active subscription, so the result shape could not be observed. Parsing is therefore
 * tolerant: it finds listing-shaped objects anywhere in the payload (an id plus a dorit.bot link or
 * a price) and accepts several plausible names for each field. The error contract
 * (`{"error":"access_required","message":…,"renew_url":…}`) was observed live.
 */

export interface DoritToolResult {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
  isError?: boolean;
}

export interface DoritError {
  code: string;
  message: string;
  renewUrl?: string;
}

function textOf(result: DoritToolResult): string {
  return (result.content ?? [])
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n');
}

/** The JSON a tool returned (structured content, or JSON in its text). */
export function toolPayload(result: DoritToolResult): Json | undefined {
  if (result.structuredContent !== undefined) return result.structuredContent as Json;
  const text = textOf(result).trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as Json;
  } catch {
    const m = text.match(/[[{][\s\S]*[\]}]/);
    if (m) {
      try {
        return JSON.parse(m[0]) as Json;
      } catch {
        /* not JSON */
      }
    }
    return text;
  }
}

/** Dorit reports problems as `{ error, message, renew_url? }` (as an error result or in the payload). */
export function toolError(result: DoritToolResult): DoritError | undefined {
  const payload = toolPayload(result);
  const obj = isObject(payload) ? payload : undefined;
  const code = str(obj?.error);
  if (code) return { code, message: str(obj?.message) ?? code, renewUrl: str(obj?.renew_url) ?? str(obj?.upgrade_url) };
  if (result.isError) return { code: 'tool_error', message: textOf(result).slice(0, 300) || 'Dorit returned an error' };
  return undefined;
}

const pick = (o: JsonObject, ...keys: string[]): unknown => {
  for (const k of keys) {
    const v = k.includes('.') ? get(o, ...k.split('.')) : o[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};

const PROPERTY: Record<string, PropertyType> = {
  apartment: 'apartment',
  unit: 'unit',
  garden: 'garden_apartment',
  garden_apartment: 'garden_apartment',
  house: 'house',
  twofamily: 'house',
  penthouse: 'penthouse',
  duplex: 'duplex',
  studio: 'studio',
  room: 'room',
};

const FEATURES: Record<string, Amenity> = {
  balcony: 'balcony',
  elevator: 'elevator',
  furnished: 'furnished',
  garden: 'garden',
  parking: 'parking',
  pets_allowed: 'pets',
  pets: 'pets',
  renovated: 'renovated',
  security_room: 'mamad',
  mamad: 'mamad',
  air_conditioning: 'airConditioning',
  storage: 'storage',
  accessible: 'accessible',
};

function amenitiesFrom(raw: unknown): { amenities: AmenityMap; noBrokerage?: boolean } {
  const amenities: AmenityMap = {};
  let noBrokerage: boolean | undefined;
  const set = (key: string, value: boolean) => {
    const k = key.toLowerCase();
    if (k === 'no_brokerage') noBrokerage = value;
    const a = FEATURES[k];
    if (a) amenities[a] = value;
  };
  if (Array.isArray(raw)) for (const v of raw) typeof v === 'string' && set(v, true);
  else if (isObject(raw)) for (const [k, v] of Object.entries(raw)) typeof v === 'boolean' && set(k, v);
  return { amenities, noBrokerage };
}

function imagesFrom(o: JsonObject): string[] {
  const urls: string[] = [];
  const add = (v: unknown) => {
    const u = typeof v === 'string' ? v : str(get(v, 'url')) ?? str(get(v, 'src')) ?? str(get(v, 'full'));
    if (u && /^https?:\/\//.test(u)) urls.push(u);
  };
  for (const key of ['photos', 'images', 'photo_urls', 'pictures']) {
    const list = o[key];
    if (Array.isArray(list)) list.forEach(add);
  }
  for (const key of ['cover_photo', 'photo', 'image', 'thumbnail', 'cover']) add(o[key]);
  return [...new Set(urls)];
}

function placeName(v: unknown): string | undefined {
  return typeof v === 'string' ? v : str(get(v, 'name')) ?? str(get(v, 'name_he')) ?? str(get(v, 'slug'));
}

function entryFrom(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  if (/immediate|מיידי|now/i.test(s)) return 'immediate';
  const ym = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  return ym ? `${ym[1]}-${ym[2]}-${ym[3] ?? '01'}` : undefined;
}

function looksLikeListing(o: JsonObject): boolean {
  const id = o.id ?? o.listing_id;
  if (typeof id !== 'number' && !(typeof id === 'string' && /^\d+$/.test(id))) return false;
  const url = str(o.url) ?? '';
  return url.includes('dorit.bot') || o.price !== undefined || o.rooms !== undefined;
}

export function parseDoritListing(o: JsonObject, fallbackDeal: DealType): NormalizedListing | null {
  const id = str(o.id ?? o.listing_id);
  if (!id) return null;
  const deal = str(pick(o, 'transaction_type', 'deal_type')) ?? '';
  const dealType: DealType = /sale|buy/i.test(deal) ? 'sale' : /rent/i.test(deal) ? 'rent' : fallbackDeal;
  const cityRaw = pick(o, 'city', 'address.city', 'location.city');
  const cityName = placeName(cityRaw);
  const city = getCity(str(get(cityRaw, 'slug'))) ?? findCityByName(cityName) ?? findCityByName(str(get(cityRaw, 'name_en')));
  const { amenities, noBrokerage } = amenitiesFrom(pick(o, 'features', 'amenities'));
  const type = str(pick(o, 'property_type', 'asset_type', 'type'))?.toLowerCase();
  const roommates = pick(o, 'roommates', 'is_roommates') === true;
  const brokerage = pick(o, 'brokerage', 'is_broker', 'agency');
  const extra: NonNullable<NormalizedListing['extra']> = {};
  const via = str(pick(o, 'source', 'origin', 'source_site'));
  if (via) extra.via = via;
  return {
    source: 'dorit',
    sourceId: id,
    url: str(o.url)?.startsWith('http') ? (str(o.url) as string) : `https://dorit.bot/apartment/${id}`,
    dealType,
    propertyType: roommates ? 'room' : type ? PROPERTY[type] ?? 'other' : undefined,
    title: str(pick(o, 'title', 'headline')),
    description: str(pick(o, 'description', 'text', 'summary')),
    price: toPositiveNumber(pick(o, 'price', 'monthly_price', 'price_ils', 'asking_price')),
    rooms: parseRooms(pick(o, 'rooms', 'room_count', 'rooms_count')),
    sqm: numOrUndef(pick(o, 'sqm', 'square_meters', 'size_sqm', 'size', 'area')),
    floor: numOrUndef(pick(o, 'floor', 'address.floor')),
    totalFloors: numOrUndef(pick(o, 'total_floors', 'building_floors', 'floors')),
    cityId: city?.id,
    city: city?.he ?? cityName,
    neighborhood: placeName(pick(o, 'neighborhood', 'address.neighborhood', 'location.neighborhood')),
    street: str(pick(o, 'street', 'address.street', 'street_name')),
    houseNumber: str(pick(o, 'house_number', 'address.house_number', 'address.number', 'street_number')),
    lat: numOrUndef(pick(o, 'lat', 'latitude', 'location.lat', 'coordinates.lat')),
    lng: numOrUndef(pick(o, 'lng', 'lon', 'longitude', 'location.lng', 'location.lon', 'coordinates.lng')),
    amenities,
    images: imagesFrom(o),
    entryDate: entryFrom(pick(o, 'entrance', 'entrance_month', 'move_in', 'move_in_month', 'entry_date')),
    isAgency: noBrokerage === true ? false : typeof brokerage === 'boolean' ? brokerage : undefined,
    postedAt: str(pick(o, 'posted_at', 'first_posted_at', 'created_at', 'first_seen_at')),
    updatedAt: str(pick(o, 'reoffered_at', 'updated_at', 'last_seen_at', 'last_checked_at')),
    extra,
  };
}

export function parseDoritListings(payload: unknown, dealType: DealType): NormalizedListing[] {
  if (payload === undefined || payload === null || typeof payload !== 'object') return [];
  const byId = new Map<string, NormalizedListing>();
  for (const o of findObjects(payload as Json, looksLikeListing)) {
    const l = parseDoritListing(o, dealType);
    if (l) byId.set(l.sourceId, l);
  }
  return [...byId.values()];
}
