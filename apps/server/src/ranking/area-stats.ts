import { foldText, type DealType } from '@find-dira/shared';
import type { Db } from '../db/database';

/**
 * Median price per m² for comparable listings, from our own corpus. Most specific bucket with
 * enough samples wins: neighborhood → city + rooms → city.
 */
const MIN_SAMPLES = 6;
const TTL_MS = 10 * 60_000;

/**
 * Price per m² only means something between comparable homes: houses (land), rooms in shared
 * flats, and listings whose m² clearly includes a yard (> 55 m² per room) are left out.
 */
export function isPpsqmComparable(l: { propertyType?: string | null; rooms?: number | null; sqm?: number | null }): boolean {
  if (l.propertyType === 'house' || l.propertyType === 'room' || l.propertyType === 'other') return false;
  if (l.rooms && l.sqm && l.sqm / l.rooms > 55) return false;
  return true;
}

interface Stats {
  at: number;
  hood: Map<string, number>;
  cityRooms: Map<string, number>;
  city: Map<string, number>;
}

const cache = new WeakMap<Db, Stats>();

function median(values: number[]): number | undefined {
  if (values.length < MIN_SAMPLES) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

function build(db: Db): Stats {
  const rows = db
    .prepare(
      `SELECT deal_type, city_id, neighborhood, rooms, price, sqm, property_type FROM listings
       WHERE active = 1 AND price > 0 AND sqm >= 12 AND city_id IS NOT NULL`,
    )
    .all() as Array<{
    deal_type: string;
    city_id: string;
    neighborhood: string | null;
    rooms: number | null;
    price: number;
    sqm: number;
    property_type: string | null;
  }>;
  const buckets = { hood: new Map<string, number[]>(), cityRooms: new Map<string, number[]>(), city: new Map<string, number[]>() };
  const push = (m: Map<string, number[]>, k: string, v: number) => {
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  };
  for (const r of rows) {
    if (!isPpsqmComparable({ propertyType: r.property_type, rooms: r.rooms, sqm: r.sqm })) continue;
    const ppsqm = r.price / r.sqm;
    if (!Number.isFinite(ppsqm)) continue;
    if (r.neighborhood) push(buckets.hood, `${r.deal_type}|${r.city_id}|${foldText(r.neighborhood)}`, ppsqm);
    if (r.rooms) push(buckets.cityRooms, `${r.deal_type}|${r.city_id}|${Math.round(r.rooms)}`, ppsqm);
    push(buckets.city, `${r.deal_type}|${r.city_id}`, ppsqm);
  }
  const reduce = (m: Map<string, number[]>) => {
    const out = new Map<string, number>();
    for (const [k, v] of m) {
      const med = median(v);
      if (med !== undefined) out.set(k, med);
    }
    return out;
  };
  return { at: Date.now(), hood: reduce(buckets.hood), cityRooms: reduce(buckets.cityRooms), city: reduce(buckets.city) };
}

export function areaMedianPpsqm(
  db: Db,
  l: { dealType: DealType; cityId?: string; neighborhood?: string; rooms?: number },
): number | undefined {
  if (!l.cityId) return undefined;
  let stats = cache.get(db);
  if (!stats || Date.now() - stats.at > TTL_MS) {
    stats = build(db);
    cache.set(db, stats);
  }
  if (l.neighborhood) {
    const v = stats.hood.get(`${l.dealType}|${l.cityId}|${foldText(l.neighborhood)}`);
    if (v !== undefined) return v;
  }
  if (l.rooms) {
    const v = stats.cityRooms.get(`${l.dealType}|${l.cityId}|${Math.round(l.rooms)}`);
    if (v !== undefined) return v;
  }
  return stats.city.get(`${l.dealType}|${l.cityId}`);
}

export function invalidateAreaStats(db: Db): void {
  cache.delete(db);
}
