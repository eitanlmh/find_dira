import {
  AMENITIES,
  foldText,
  type AmenityMap,
  type BadgeKind,
  type DeckCard,
  type Listing,
  type ListingSourceRef,
  type Reason,
  type SearchFilters,
} from '@find-dira/shared';
import { bind, type Db } from '../db/database';
import { getPriceHistory, rowToListing, type ListingRow } from '../db/listings';
import { userFilters, userSwipes, type UserRow } from '../db/users';
import { areaMedianPpsqm, isPpsqmComparable } from './area-stats';
import { AreaLocator, areaFilter } from './areas';
import { extractFeatures, trainModel, type Example, type PreferenceModel } from './model';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** How trustworthy/complete a source's data tends to be; used to pick the card's main listing. */
const SOURCE_PRIORITY: Record<string, number> = { onmap: 3, yad2: 3, madlan: 3, komo: 2, homeless: 1, telegram: 1, manual: 2, demo: 1 };

function completeness(r: ListingRow): number {
  const images = Math.min(JSON.parse(r.images).length, 8);
  return (
    images * 1.5 +
    (r.description ? 3 : 0) +
    (r.price ? 3 : 0) +
    (r.rooms ? 1 : 0) +
    (r.sqm ? 1 : 0) +
    (r.street ? 1 : 0) +
    (r.lat !== null ? 1 : 0) +
    (SOURCE_PRIORITY[r.source] ?? 1)
  );
}

/** Combine every source's listing of the same apartment into one card-worthy listing. */
export function mergeGroup(rows: ListingRow[]): { listing: Listing; sources: ListingSourceRef[] } {
  const sorted = [...rows].sort((a, b) => completeness(b) - completeness(a));
  const main = sorted[0];
  if (!main) throw new Error('empty group');
  const listing = rowToListing(main);
  const others = sorted.slice(1).map((r) => rowToListing(r));
  const amenities: AmenityMap = {};
  for (const l of [listing, ...others]) {
    for (const a of AMENITIES) {
      const v = l.amenities[a];
      if (v === true) amenities[a] = true;
      else if (v === false && amenities[a] === undefined) amenities[a] = false;
    }
  }
  listing.amenities = amenities;
  const agencyFlags = [listing, ...others].map((l) => l.isAgency).filter((v) => v !== undefined);
  // If any source offers it without a broker, the renter can avoid the fee.
  listing.isAgency = agencyFlags.includes(false) ? false : agencyFlags.length ? true : undefined;
  const images = new Set(listing.images);
  for (const l of others) for (const u of l.images) if (images.size < 12) images.add(u);
  listing.images = [...images];
  for (const l of others) {
    listing.description ??= l.description;
    listing.rooms ??= l.rooms;
    listing.sqm ??= l.sqm;
    listing.floor ??= l.floor;
    listing.totalFloors ??= l.totalFloors;
    listing.street ??= l.street;
    listing.houseNumber ??= l.houseNumber;
    listing.neighborhood ??= l.neighborhood;
    listing.lat ??= l.lat;
    listing.lng ??= l.lng;
    listing.entryDate ??= l.entryDate;
    listing.price ??= l.price;
    if (l.firstSeenAt < listing.firstSeenAt) listing.firstSeenAt = l.firstSeenAt;
  }
  const sources = sorted.map((r) => ({ id: r.id, source: r.source as ListingSourceRef['source'], url: r.url, price: r.price ?? undefined }));
  return { listing, sources };
}

function passesGroupFilters(l: Listing, f: SearchFilters): boolean {
  if (f.mustHave.some((a) => l.amenities[a] === false)) return false;
  if (f.noAgency && l.isAgency === true) return false;
  if (f.requirePhotos && !l.images.length) return false;
  if (f.neighborhoods.length) {
    const hood = l.neighborhood ? foldText(l.neighborhood) : '';
    if (!hood || !f.neighborhoods.some((n) => hood.includes(foldText(n)))) return false;
  }
  if (f.propertyTypes.length && l.propertyType && !f.propertyTypes.includes(l.propertyType)) return false;
  if (f.floorMin !== undefined && l.floor !== undefined && l.floor < f.floorMin) return false;
  if (f.floorMax !== undefined && l.floor !== undefined && l.floor > f.floorMax) return false;
  return true;
}

interface CachedModel {
  key: string;
  model?: PreferenceModel;
}
const modelCache = new Map<string, CachedModel>();

export function modelFor(db: Db, user: UserRow, filters: SearchFilters): PreferenceModel | undefined {
  const swipes = userSwipes(db, user.id);
  const key = `${swipes.length}|${swipes.at(-1)?.created_at ?? ''}|${filters.priceMax ?? ''}`;
  const cached = modelCache.get(user.id);
  if (cached?.key === key) return cached.model;
  const examples: Example[] = [];
  if (swipes.length) {
    const rows = db
      .prepare(`SELECT * FROM listings WHERE id IN (${swipes.map(() => '?').join(',')})`)
      .all(...swipes.map((s) => s.listing_id)) as unknown as ListingRow[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const s of swipes) {
      const row = byId.get(s.listing_id);
      if (!row) continue;
      const l = rowToListing(row);
      examples.push({
        x: extractFeatures(l, { filters, medianPpsqm: areaMedianPpsqm(db, l) }),
        y: s.action === 'pass' ? 0 : 1,
        weight: s.action === 'superlike' ? 2 : 1,
      });
    }
  }
  const model = trainModel(examples);
  modelCache.set(user.id, { key, model });
  return model;
}

export interface Scored {
  score: number;
  reasons: Reason[];
  badges: BadgeKind[];
  pricePerSqm?: number;
  areaMedianPpsqm?: number;
  priceDropPct?: number;
}

export function scoreListing(
  db: Db,
  l: Listing,
  sources: ListingSourceRef[],
  filters: SearchFilters,
  model: PreferenceModel | undefined,
  now = Date.now(),
): Scored {
  const comparable = isPpsqmComparable(l);
  const median = comparable ? areaMedianPpsqm(db, l) : undefined;
  const ppsqm = l.price !== undefined && l.sqm ? l.price / l.sqm : undefined;
  const ageHours = (now - Date.parse(l.firstSeenAt)) / HOUR;
  const reasons: Reason[] = [];
  const badges: BadgeKind[] = [];
  let score = 0;

  score += 1.2 * Math.exp(-ageHours / 72);
  score += l.images.length >= 3 ? 0.4 : l.images.length ? 0.1 : -0.8;
  if (l.price === undefined) score -= 0.6;
  if (l.rooms === undefined) score -= 0.3;
  if (l.price !== undefined && filters.priceMax) score += Math.max(-0.5, 0.6 * (1 - l.price / filters.priceMax));
  if (ppsqm && median) {
    const below = (median - ppsqm) / median;
    // More than 45% below the area is usually bad data (m² includes a yard, a typo), not a deal.
    const plausible = below <= 0.45;
    if (plausible) score += 1.5 * Math.max(-0.5, Math.min(0.5, below));
    if (plausible && below >= 0.12) {
      badges.push('goodDeal');
      reasons.push({ key: 'belowMedian', value: Math.round(below * 100) });
    }
  }
  for (const a of filters.mustHave) {
    if (l.amenities[a] === true) {
      score += 0.3;
      if (reasons.length < 4) reasons.push({ key: 'mustHave', value: a });
    } else if (l.amenities[a] === undefined) score -= 0.25;
  }
  if (sources.length > 1) {
    score += 0.15;
    badges.push('multiSource');
  }

  // Price drop: from our own history, or the "before" price a site shows.
  const history = l.priceHistory.map((p) => p.price);
  const peak = Math.max(...history, typeof l.extra?.priceBefore === 'number' ? l.extra.priceBefore : 0);
  let priceDropPct: number | undefined;
  if (l.price !== undefined && peak > l.price) {
    priceDropPct = Math.round(((peak - l.price) / peak) * 100);
    if (priceDropPct >= 1) {
      badges.push('priceDrop');
      reasons.unshift({ key: 'priceDrop', value: priceDropPct });
      score += Math.min(0.5, priceDropPct / 20);
    }
  }
  if (ageHours < 24) {
    badges.unshift('new');
    reasons.push({ key: 'fresh' });
  }
  if (l.isAgency === false) badges.push('noBroker');

  if (model) {
    const x = extractFeatures(l, { filters, medianPpsqm: median });
    score += 2 * model.affinity(x);
    for (const c of model.topContributions(x, 2)) {
      if (c.key.startsWith('hood:') && l.neighborhood) reasons.push({ key: 'tasteHood', value: l.neighborhood });
      else if (c.key.startsWith('amenity:')) reasons.push({ key: 'tasteAmenity', value: c.key.slice(8) });
      else if (c.key.startsWith('type:')) reasons.push({ key: 'tasteType', value: c.key.slice(5) });
      else if (!c.key.startsWith('city:')) reasons.push({ key: `taste.${c.key}` });
    }
  }
  const seen = new Set<string>();
  const uniqueReasons = reasons.filter((r) => {
    const k = `${r.key}|${r.value ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return {
    score: Math.round(score * 1000) / 1000,
    reasons: uniqueReasons.slice(0, 4),
    badges,
    pricePerSqm: ppsqm ? Math.round(ppsqm) : undefined,
    areaMedianPpsqm: median ? Math.round(median) : undefined,
    priceDropPct,
  };
}

function candidateGroups(db: Db, user: UserRow, f: SearchFilters, exclude: string[]): Map<string, ListingRow[]> {
  if (!f.cityIds.length) return new Map();
  const params: Record<string, unknown> = { deal: f.dealType, uid: user.id };
  const where = ['active = 1', 'deal_type = :deal', `city_id IN (${f.cityIds.map((_, i) => `:c${i}`).join(',')})`];
  f.cityIds.forEach((c, i) => (params[`c${i}`] = c));
  if (f.priceMin !== undefined) (where.push('(price IS NULL OR price >= :pmin)'), (params.pmin = f.priceMin));
  if (f.priceMax !== undefined) (where.push('(price IS NULL OR price <= :pmax)'), (params.pmax = f.priceMax));
  if (f.roomsMin !== undefined) (where.push('(rooms IS NULL OR rooms >= :rmin)'), (params.rmin = f.roomsMin));
  if (f.roomsMax !== undefined) (where.push('(rooms IS NULL OR rooms <= :rmax)'), (params.rmax = f.roomsMax));
  if (f.sqmMin !== undefined) (where.push('(sqm IS NULL OR sqm >= :smin)'), (params.smin = f.sqmMin));
  if (f.maxAgeDays) (where.push('first_seen_at >= :since'), (params.since = new Date(Date.now() - f.maxAgeDays * DAY).toISOString()));
  const rows = db
    .prepare(
      `SELECT * FROM listings WHERE active = 1 AND group_id IN (SELECT DISTINCT group_id FROM listings WHERE ${where.join(' AND ')})
       AND group_id NOT IN (SELECT group_id FROM swipes WHERE user_id = :uid)`,
    )
    .all(bind(params)) as unknown as ListingRow[];
  const skip = new Set(exclude);
  const groups = new Map<string, ListingRow[]>();
  for (const r of rows) {
    if (skip.has(r.group_id)) continue;
    const list = groups.get(r.group_id);
    if (list) list.push(r);
    else groups.set(r.group_id, [r]);
  }
  return groups;
}

function toCard(groupId: string, listing: Listing, sources: ListingSourceRef[], scored: Scored, locator: AreaLocator): DeckCard {
  return {
    groupId,
    listing,
    sources,
    location: locator.locate(listing),
    score: scored.score,
    reasons: scored.reasons,
    badges: scored.badges,
    pricePerSqm: scored.pricePerSqm,
    areaMedianPpsqm: scored.areaMedianPpsqm,
    priceDropPct: scored.priceDropPct,
  };
}

/** Deterministic PRNG so the deck order is stable for a given state (refreshing doesn't reshuffle). */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DeckOptions {
  limit?: number;
  /** Groups already in the client's queue. */
  exclude?: string[];
  /** Fraction of slots filled with random picks so the deck doesn't collapse into a filter bubble. */
  explore?: number;
  random?: () => number;
}

export function buildDeck(db: Db, user: UserRow, opts: DeckOptions = {}): { cards: DeckCard[]; remaining: number } {
  const limit = opts.limit ?? 20;
  const filters = userFilters(user);
  const model = modelFor(db, user, filters);
  const groups = candidateGroups(db, user, filters, opts.exclude ?? []);
  const ids = [...groups.values()].flat().map((r) => r.id);
  const history = getPriceHistory(db, ids);
  const locator = new AreaLocator(db);
  const inAreas = areaFilter(db, filters, locator);
  const scored: Array<{ groupId: string; listing: Listing; sources: ListingSourceRef[]; s: Scored }> = [];
  for (const [groupId, rows] of groups) {
    const { listing, sources } = mergeGroup(rows);
    listing.priceHistory = history.get(listing.id) ?? [];
    if (!passesGroupFilters(listing, filters) || (inAreas && !inAreas(listing))) continue;
    scored.push({ groupId, listing, sources, s: scoreListing(db, listing, sources, filters, model) });
  }
  scored.sort((a, b) => b.s.score - a.s.score);

  const swipeCount = (db.prepare('SELECT COUNT(*) AS n FROM swipes WHERE user_id = ?').get(user.id) as { n: number }).n;
  const random = opts.random ?? seededRandom(`${user.id}:${swipeCount}`);
  const explore = opts.explore ?? 0.15;
  const top = scored.slice(0, limit);
  const rest = scored.slice(limit);
  // Swap a few slots (never the first card) for random picks from further down.
  for (let i = 1; i < top.length && rest.length; i++) {
    if (random() < explore) {
      const j = Math.floor(random() * rest.length);
      const pick = rest.splice(j, 1)[0];
      const current = top[i];
      if (pick && current) {
        rest.push(current);
        top[i] = pick;
      }
    }
  }
  return {
    cards: top.map((c) => toCard(c.groupId, c.listing, c.sources, c.s, locator)),
    remaining: scored.length,
  };
}

/** A single apartment as a card, for the details view and the likes board. */
export function cardForGroup(db: Db, user: UserRow, groupId: string, locator = new AreaLocator(db)): DeckCard | undefined {
  const rows = db.prepare('SELECT * FROM listings WHERE group_id = ? ORDER BY active DESC').all(groupId) as unknown as ListingRow[];
  if (!rows.length) return undefined;
  const { listing, sources } = mergeGroup(rows);
  listing.priceHistory = getPriceHistory(db, [listing.id]).get(listing.id) ?? [];
  const filters = userFilters(user);
  return toCard(groupId, listing, sources, scoreListing(db, listing, sources, filters, modelFor(db, user, filters)), locator);
}
