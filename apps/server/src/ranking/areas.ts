/**
 * Places listings into city areas (see packages/shared/src/areas.ts) for the area filter.
 *
 * Most listings name their neighborhood, and the name decides. The rest are placed from listings
 * that do name one: nearby ones on the map, or ones on the same street. A listing that still
 * can't be placed doesn't pass the filter, because the person asked for those areas only.
 */
import { areaOfNeighborhood, normalizeStreet, parseAreaKey, type Listing, type SearchFilters } from '@find-dira/shared';
import type { Db } from '../db/database';

/** How far a reference listing may be, in meters, to vouch for an area. */
const NEAR_M = 700;
const K = 5;
/** Share of the (distance-weighted) vote an area needs, so listings on a border stay unplaced. */
const MAJORITY = 0.6;
/** Closest house number on the same street must be within this many numbers. */
const HOUSE_SPAN = 30;

interface Point {
  lat: number;
  lng: number;
  area: string;
}
interface StreetRef {
  house?: number;
  area: string;
}
interface Reference {
  points: Point[];
  streets: Map<string, StreetRef[]>;
}

type Locatable = Pick<Listing, 'cityId' | 'neighborhood' | 'lat' | 'lng' | 'street' | 'houseNumber'>;

export class AreaLocator {
  private refs = new Map<string, Reference>();

  constructor(private readonly db: Db) {}

  areaOf(l: Locatable): string | undefined {
    if (!l.cityId) return undefined;
    const named = areaOfNeighborhood(l.cityId, l.neighborhood);
    if (named) return named;
    const ref = this.reference(l.cityId);
    if (l.lat !== undefined && l.lng !== undefined) {
      const near = nearestArea(ref.points, l.lat, l.lng);
      if (near) return near;
    }
    const street = normalizeStreet(l.street);
    return street ? streetArea(ref.streets.get(street), houseNumber(l.houseNumber)) : undefined;
  }

  private reference(cityId: string): Reference {
    let ref = this.refs.get(cityId);
    if (ref) return ref;
    ref = { points: [], streets: new Map() };
    const rows = this.db
      .prepare(
        `SELECT neighborhood, lat, lng, street, house_number FROM listings
         WHERE city_id = ? AND neighborhood IS NOT NULL ORDER BY last_seen_at DESC LIMIT 8000`,
      )
      .all(cityId) as Array<{ neighborhood: string; lat: number | null; lng: number | null; street: string | null; house_number: string | null }>;
    for (const r of rows) {
      const area = areaOfNeighborhood(cityId, r.neighborhood);
      if (!area) continue;
      if (r.lat !== null && r.lng !== null) ref.points.push({ lat: r.lat, lng: r.lng, area });
      const street = normalizeStreet(r.street);
      if (street) {
        const list = ref.streets.get(street) ?? [];
        list.push({ house: houseNumber(r.house_number), area });
        ref.streets.set(street, list);
      }
    }
    this.refs.set(cityId, ref);
    return ref;
  }
}

function houseNumber(s?: string | null): number | undefined {
  const n = s ? parseInt(s, 10) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** Distance in meters; an equirectangular approximation is plenty inside a city. */
function meters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const x = (lng2 - lng1) * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180)) * 111_320;
  const y = (lat2 - lat1) * 110_540;
  return Math.hypot(x, y);
}

export function nearestArea(points: Point[], lat: number, lng: number): string | undefined {
  const near = points
    .map((p) => ({ area: p.area, d: meters(lat, lng, p.lat, p.lng) }))
    .filter((p) => p.d <= NEAR_M)
    .sort((a, b) => a.d - b.d)
    .slice(0, K);
  if (!near.length) return undefined;
  const votes = new Map<string, number>();
  let total = 0;
  for (const p of near) {
    const w = 1 / (p.d + 30);
    votes.set(p.area, (votes.get(p.area) ?? 0) + w);
    total += w;
  }
  const [area, weight] = [...votes].sort((a, b) => b[1] - a[1])[0]!;
  return weight / total >= MAJORITY ? area : undefined;
}

export function streetArea(refs: StreetRef[] | undefined, house: number | undefined): string | undefined {
  if (!refs?.length) return undefined;
  if (house !== undefined) {
    const numbered = refs.filter((r) => r.house !== undefined);
    if (numbered.length) {
      const closest = numbered.reduce((a, b) => (Math.abs(b.house! - house) < Math.abs(a.house! - house) ? b : a));
      if (Math.abs(closest.house! - house) <= HOUSE_SPAN) return closest.area;
    }
  }
  // Without a usable house number, only a street that lies in one area decides.
  const areas = new Set(refs.map((r) => r.area));
  return areas.size === 1 && refs.length >= 2 ? refs[0]!.area : undefined;
}

/**
 * The area part of the filters as a predicate, or undefined when no areas are selected. A city
 * with selected areas keeps only listings placed in them; other cities pass untouched.
 */
export function areaFilter(db: Db, f: SearchFilters): ((l: Locatable) => boolean) | undefined {
  const wanted = new Map<string, Set<string>>();
  for (const key of f.areas) {
    const k = parseAreaKey(key);
    if (!k || !f.cityIds.includes(k.cityId)) continue;
    const set = wanted.get(k.cityId) ?? new Set<string>();
    set.add(k.areaId);
    wanted.set(k.cityId, set);
  }
  if (!wanted.size) return undefined;
  const locator = new AreaLocator(db);
  return (l) => {
    const set = l.cityId ? wanted.get(l.cityId) : undefined;
    if (!set) return true;
    const area = locator.areaOf(l);
    return area !== undefined && set.has(area);
  };
}
