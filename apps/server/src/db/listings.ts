import type { AmenityMap, Listing, NormalizedListing, PricePoint, SourceId } from '@find-dira/shared';
import { bind, parseJson, type Db } from './database';

export interface ListingRow {
  id: string;
  source: string;
  source_id: string;
  url: string;
  deal_type: string;
  property_type: string | null;
  title: string | null;
  description: string | null;
  price: number | null;
  rooms: number | null;
  sqm: number | null;
  floor: number | null;
  total_floors: number | null;
  city_id: string | null;
  city: string | null;
  neighborhood: string | null;
  street: string | null;
  house_number: string | null;
  lat: number | null;
  lng: number | null;
  amenities: string;
  images: string;
  entry_date: string | null;
  is_agency: number | null;
  contact_name: string | null;
  posted_at: string | null;
  updated_at: string | null;
  extra: string;
  first_seen_at: string;
  last_seen_at: string;
  active: number;
  details_at: string | null;
  group_id: string;
  dedup_key: string | null;
}

const u = <T>(v: T | null): T | undefined => (v === null ? undefined : v);

export function rowToListing(r: ListingRow, history: PricePoint[] = []): Listing {
  return {
    id: r.id,
    source: r.source as SourceId,
    sourceId: r.source_id,
    url: r.url,
    dealType: r.deal_type as Listing['dealType'],
    propertyType: u(r.property_type) as Listing['propertyType'],
    title: u(r.title),
    description: u(r.description),
    price: u(r.price),
    rooms: u(r.rooms),
    sqm: u(r.sqm),
    floor: u(r.floor),
    totalFloors: u(r.total_floors),
    cityId: u(r.city_id),
    city: u(r.city),
    neighborhood: u(r.neighborhood),
    street: u(r.street),
    houseNumber: u(r.house_number),
    lat: u(r.lat),
    lng: u(r.lng),
    amenities: parseJson<AmenityMap>(r.amenities, {}),
    images: parseJson<string[]>(r.images, []),
    entryDate: u(r.entry_date),
    isAgency: r.is_agency === null ? undefined : r.is_agency === 1,
    contactName: u(r.contact_name),
    postedAt: u(r.posted_at),
    updatedAt: u(r.updated_at),
    extra: parseJson<NonNullable<Listing['extra']>>(r.extra, {}),
    groupId: r.group_id,
    firstSeenAt: r.first_seen_at,
    lastSeenAt: r.last_seen_at,
    active: r.active === 1,
    priceHistory: history,
  };
}

export function listingId(source: string, sourceId: string): string {
  return `${source}:${sourceId}`;
}

export function getListingRow(db: Db, id: string): ListingRow | undefined {
  return db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as ListingRow | undefined;
}

export function getPriceHistory(db: Db, ids: string[]): Map<string, PricePoint[]> {
  const out = new Map<string, PricePoint[]>();
  if (!ids.length) return out;
  const rows = db
    .prepare(`SELECT listing_id, price, at FROM price_history WHERE listing_id IN (${ids.map(() => '?').join(',')}) ORDER BY at`)
    .all(...ids) as Array<{ listing_id: string; price: number; at: string }>;
  for (const r of rows) {
    const list = out.get(r.listing_id) ?? [];
    list.push({ price: r.price, at: r.at });
    out.set(r.listing_id, list);
  }
  return out;
}

export function getListing(db: Db, id: string): Listing | undefined {
  const row = getListingRow(db, id);
  if (!row) return undefined;
  return rowToListing(row, getPriceHistory(db, [id]).get(id));
}

export function getGroupRows(db: Db, groupId: string): ListingRow[] {
  return db.prepare('SELECT * FROM listings WHERE group_id = ? ORDER BY first_seen_at').all(groupId) as unknown as ListingRow[];
}

function columns(l: NormalizedListing) {
  return {
    source: l.source,
    source_id: l.sourceId,
    url: l.url,
    deal_type: l.dealType,
    property_type: l.propertyType,
    title: l.title,
    description: l.description,
    price: l.price === undefined ? undefined : Math.round(l.price),
    rooms: l.rooms,
    sqm: l.sqm,
    floor: l.floor,
    total_floors: l.totalFloors,
    city_id: l.cityId,
    city: l.city,
    neighborhood: l.neighborhood,
    street: l.street,
    house_number: l.houseNumber,
    lat: l.lat,
    lng: l.lng,
    amenities: JSON.stringify(l.amenities ?? {}),
    images: JSON.stringify(l.images ?? []),
    entry_date: l.entryDate,
    is_agency: l.isAgency,
    contact_name: l.contactName,
    posted_at: l.postedAt,
    updated_at: l.updatedAt,
    extra: JSON.stringify(l.extra ?? {}),
  };
}

export function insertListing(db: Db, l: NormalizedListing, groupId: string, dedupKey: string | undefined, now: string): string {
  const id = listingId(l.source, l.sourceId);
  const cols = { id, ...columns(l), first_seen_at: now, last_seen_at: now, active: 1, group_id: groupId, dedup_key: dedupKey };
  const keys = Object.keys(cols);
  db.prepare(`INSERT INTO listings (${keys.join(',')}) VALUES (${keys.map((k) => `:${k}`).join(',')})`).run(bind(cols));
  if (l.price !== undefined) addPricePoint(db, id, l.price, now);
  return id;
}

/**
 * List pages often carry one thumbnail while the detail page has the gallery: never shrink the set
 * because a list page shows less. New photos (not seen before) replace the old set.
 */
export function mergeImages(existing: string[], incoming: string[]): string[] {
  if (!incoming.length) return existing;
  const known = new Set(existing);
  if (incoming.every((u) => known.has(u))) return existing;
  if (incoming.length >= existing.length) return incoming;
  return [...new Set([...incoming, ...existing])];
}

/** Merge new data into an existing listing without erasing fields the new data doesn't know. */
export function mergeListing(existing: Listing, incoming: Partial<NormalizedListing>): NormalizedListing {
  const merged: NormalizedListing = { ...existing };
  for (const [k, v] of Object.entries(incoming) as Array<[keyof NormalizedListing, unknown]>) {
    if (v === undefined || v === null) continue;
    if (k === 'amenities') merged.amenities = { ...existing.amenities, ...(v as AmenityMap) };
    else if (k === 'images') merged.images = mergeImages(existing.images, v as string[]);
    else if (k === 'extra') merged.extra = { ...(existing.extra ?? {}), ...(v as NonNullable<Listing['extra']>) };
    else if (typeof v === 'string' && v.trim() === '') continue;
    else (merged as unknown as Record<string, unknown>)[k] = v;
  }
  return merged;
}

export function updateListing(db: Db, id: string, l: NormalizedListing, dedupKey: string | undefined, now: string): void {
  const cols = { ...columns(l), last_seen_at: now, active: 1, dedup_key: dedupKey };
  const sets = Object.keys(cols).map((k) => `${k} = :${k}`);
  db.prepare(`UPDATE listings SET ${sets.join(', ')} WHERE id = :id`).run(bind({ ...cols, id }));
}

export function touchListing(db: Db, id: string, now: string): void {
  db.prepare('UPDATE listings SET last_seen_at = ?, active = 1 WHERE id = ?').run(now, id);
}

export function markDetailsFetched(db: Db, id: string, now: string): void {
  db.prepare('UPDATE listings SET details_at = ? WHERE id = ?').run(now, id);
}

export function setActive(db: Db, id: string, active: boolean): void {
  db.prepare('UPDATE listings SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
}

export function addPricePoint(db: Db, id: string, price: number, at: string): void {
  db.prepare('INSERT INTO price_history (listing_id, price, at) VALUES (?, ?, ?)').run(id, Math.round(price), at);
}

/** Listings of a source not seen for a while are considered gone. */
export function deactivateStale(db: Db, source: SourceId, cutoffIso: string): number {
  const res = db.prepare('UPDATE listings SET active = 0 WHERE source = ? AND active = 1 AND last_seen_at < ?').run(source, cutoffIso);
  return Number(res.changes);
}

export function knownSourceIds(db: Db, source: SourceId): Set<string> {
  const rows = db.prepare('SELECT source_id FROM listings WHERE source = ?').all(source) as Array<{ source_id: string }>;
  return new Set(rows.map((r) => r.source_id));
}

export function countActive(db: Db, source?: SourceId): number {
  const row = source
    ? db.prepare('SELECT COUNT(*) AS n FROM listings WHERE active = 1 AND source = ?').get(source)
    : db.prepare('SELECT COUNT(*) AS n FROM listings WHERE active = 1').get();
  return Number((row as { n: number } | undefined)?.n ?? 0);
}
