import { foldText, normalizeHouseNumber, normalizeStreet, type NormalizedListing } from '@find-dira/shared';
import type { Db } from '../db/database';

/**
 * Cross-source duplicate detection. The same apartment is often posted on several
 * sites (and re-posted on the same site). A new listing joins an existing group when:
 *  1. same deal, city, normalized street + house number and rooms; floor equal when both known;
 *     price within 7% and m² within 12% when both known; or
 *  2. within 40 m with the same rooms (and floor), price within 5%; or
 *  3. near-identical description (Jaccard ≥ 0.7) with the same rooms and price within 3%.
 * Fallbacks 2 and 3 also require that nothing known contradicts it (street, house number, floor,
 * neighborhood, size), because agencies post many different apartments with the same template text.
 */

export function dedupKey(l: Pick<NormalizedListing, 'dealType' | 'cityId' | 'street' | 'houseNumber' | 'rooms'>): string | undefined {
  const street = normalizeStreet(l.street);
  const house = normalizeHouseNumber(l.houseNumber);
  if (!l.cityId || !street || !house || l.rooms === undefined) return undefined;
  return [l.dealType, l.cityId, street, house, l.rooms].join('|');
}

interface Candidate {
  id: string;
  group_id: string;
  price: number | null;
  sqm: number | null;
  floor: number | null;
  rooms: number | null;
  lat: number | null;
  lng: number | null;
  description: string | null;
  street: string | null;
  house_number: string | null;
  neighborhood: string | null;
}

const COLS = 'id, group_id, price, sqm, floor, rooms, lat, lng, description, street, house_number, neighborhood';

const within = (a: number | null | undefined, b: number | null | undefined, pct: number): boolean => {
  if (a == null || b == null) return true;
  const hi = Math.max(a, b);
  return hi === 0 || Math.abs(a - b) / hi <= pct;
};

const sameFloor = (a: number | null | undefined, b: number | null | undefined) => a == null || b == null || a === b;

export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** True when a field both listings know disagrees: then they are different apartments. */
function contradicts(c: Candidate, l: NormalizedListing): boolean {
  const differ = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a !== b;
  if (differ(normalizeStreet(c.street), normalizeStreet(l.street))) return true;
  if (differ(normalizeHouseNumber(c.house_number), normalizeHouseNumber(l.houseNumber))) return true;
  if (!sameFloor(c.floor, l.floor)) return true;
  if (differ(c.neighborhood ? foldText(c.neighborhood) : null, l.neighborhood ? foldText(l.neighborhood) : null)) return true;
  return !within(c.sqm, l.sqm, 0.08);
}

function tokens(s: string): Set<string> {
  return new Set(foldText(s).split(' ').filter((t) => t.length > 1));
}

export function jaccard(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export function findDuplicateGroup(db: Db, l: NormalizedListing, selfId: string): string | undefined {
  const key = dedupKey(l);
  if (key) {
    const rows = db
      .prepare(`SELECT ${COLS} FROM listings WHERE dedup_key = ? AND id != ?`)
      .all(key, selfId) as unknown as Candidate[];
    const hit = rows.find((c) => sameFloor(c.floor, l.floor) && within(c.price, l.price, 0.07) && within(c.sqm, l.sqm, 0.12));
    if (hit) return hit.group_id;
  }

  if (l.lat !== undefined && l.lng !== undefined && l.rooms !== undefined && l.price !== undefined) {
    const dLat = 0.0005; // ~55 m
    const dLng = 0.0006;
    const rows = db
      .prepare(
        `SELECT ${COLS} FROM listings
         WHERE deal_type = ? AND rooms = ? AND id != ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`,
      )
      .all(l.dealType, l.rooms, selfId, l.lat - dLat, l.lat + dLat, l.lng - dLng, l.lng + dLng) as unknown as Candidate[];
    const hit = rows.find(
      (c) =>
        c.lat !== null &&
        c.lng !== null &&
        c.price !== null &&
        distanceMeters(l.lat as number, l.lng as number, c.lat, c.lng) <= 40 &&
        within(c.price, l.price, 0.05) &&
        !contradicts(c, l),
    );
    if (hit) return hit.group_id;
  }

  if (l.description && l.description.length >= 60 && l.cityId && l.rooms !== undefined && l.price !== undefined) {
    const rows = db
      .prepare(
        `SELECT ${COLS} FROM listings
         WHERE deal_type = ? AND city_id = ? AND rooms = ? AND id != ? AND price BETWEEN ? AND ? AND description IS NOT NULL`,
      )
      .all(l.dealType, l.cityId, l.rooms, selfId, Math.floor(l.price * 0.97), Math.ceil(l.price * 1.03)) as unknown as Candidate[];
    const hit = rows.find((c) => c.description && !contradicts(c, l) && jaccard(c.description, l.description as string) >= 0.7);
    if (hit) return hit.group_id;
  }
  return undefined;
}
