import crypto from 'node:crypto';
import {
  DEFAULT_FILTERS,
  isKnownAreaKey,
  type LikeStatus,
  type Me,
  type SearchFilters,
  type SwipeAction,
} from '@find-dira/shared';
import { parseJson, tx, type Db } from './database';

export interface UserRow {
  id: string;
  name: string;
  household_id: string | null;
  filters: string;
  onboarded: number;
  created_at: string;
  last_seen_at: string;
}

export interface SwipeRow {
  user_id: string;
  group_id: string;
  listing_id: string;
  action: SwipeAction;
  status: LikeStatus;
  note: string;
  created_at: string;
  updated_at: string;
}

const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

export function createUser(db: Db, name: string, filters: SearchFilters = DEFAULT_FILTERS): { user: UserRow; token: string } {
  const token = crypto.randomBytes(24).toString('base64url');
  const now = new Date().toISOString();
  const id = newId('u');
  db.prepare('INSERT INTO users (id, token_hash, name, filters, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    hash(token),
    name,
    JSON.stringify(filters),
    now,
    now,
  );
  return { user: getUser(db, id) as UserRow, token };
}

export function getUser(db: Db, id: string): UserRow | undefined {
  return db.prepare('SELECT id, name, household_id, filters, onboarded, created_at, last_seen_at FROM users WHERE id = ?').get(id) as
    | UserRow
    | undefined;
}

export function userByToken(db: Db, token: string): UserRow | undefined {
  return db
    .prepare('SELECT id, name, household_id, filters, onboarded, created_at, last_seen_at FROM users WHERE token_hash = ?')
    .get(hash(token)) as UserRow | undefined;
}

export function touchUser(db: Db, id: string): void {
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), id);
}

/**
 * Defaults only fill structural fields. Optional bounds are read as stored, so a bound the user
 * cleared (absent from the JSON) stays cleared instead of falling back to the default.
 */
export function userFilters(u: UserRow): SearchFilters {
  const s = parseJson<Partial<Record<keyof SearchFilters, unknown>> | null>(u.filters, null);
  if (!s) return DEFAULT_FILTERS;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const arr = <T>(v: unknown, fallback: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fallback);
  return {
    dealType: s.dealType === 'sale' ? 'sale' : 'rent',
    cityIds: arr<string>(s.cityIds, DEFAULT_FILTERS.cityIds),
    neighborhoods: arr<string>(s.neighborhoods, []),
    areas: arr<string>(s.areas, []).filter((a) => typeof a === 'string' && isKnownAreaKey(a)),
    priceMin: n(s.priceMin),
    priceMax: n(s.priceMax),
    roomsMin: n(s.roomsMin),
    roomsMax: n(s.roomsMax),
    sqmMin: n(s.sqmMin),
    floorMin: n(s.floorMin),
    floorMax: n(s.floorMax),
    mustHave: arr(s.mustHave, []),
    noAgency: s.noAgency === true,
    requirePhotos: s.requirePhotos === true,
    propertyTypes: arr(s.propertyTypes, []),
    maxAgeDays: n(s.maxAgeDays),
  };
}

export function updateUser(db: Db, id: string, patch: { name?: string; filters?: SearchFilters; onboarded?: boolean }): void {
  if (patch.name !== undefined) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(patch.name, id);
  if (patch.filters !== undefined) db.prepare('UPDATE users SET filters = ? WHERE id = ?').run(JSON.stringify(patch.filters), id);
  if (patch.onboarded !== undefined) db.prepare('UPDATE users SET onboarded = ? WHERE id = ?').run(patch.onboarded ? 1 : 0, id);
}

export function householdMembers(db: Db, householdId: string): Array<{ id: string; name: string }> {
  return db.prepare('SELECT id, name FROM users WHERE household_id = ? ORDER BY created_at').all(householdId) as Array<{
    id: string;
    name: string;
  }>;
}

export function getMe(db: Db, u: UserRow): Me {
  let household: Me['household'];
  if (u.household_id) {
    const h = db.prepare('SELECT id, name, code FROM households WHERE id = ?').get(u.household_id) as
      | { id: string; name: string; code: string }
      | undefined;
    if (h) household = { ...h, members: householdMembers(db, h.id) };
  }
  return { id: u.id, name: u.name, household, filters: userFilters(u), onboarded: u.onboarded === 1 };
}

function newCode(db: Db): string {
  for (;;) {
    const bytes = crypto.randomBytes(6);
    const code = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    if (!db.prepare('SELECT 1 FROM households WHERE code = ?').get(code)) return code;
  }
}

export function createHousehold(db: Db, userId: string, name: string): string {
  return tx(db, () => {
    const id = newId('h');
    db.prepare('INSERT INTO households (id, name, code, created_at) VALUES (?, ?, ?, ?)').run(id, name, newCode(db), new Date().toISOString());
    db.prepare('UPDATE users SET household_id = ? WHERE id = ?').run(id, userId);
    return id;
  });
}

export function joinHousehold(db: Db, userId: string, code: string): string | undefined {
  const h = db.prepare('SELECT id FROM households WHERE code = ?').get(code.trim().toUpperCase()) as { id: string } | undefined;
  if (!h) return undefined;
  db.prepare('UPDATE users SET household_id = ? WHERE id = ?').run(h.id, userId);
  return h.id;
}

export function leaveHousehold(db: Db, userId: string): void {
  tx(db, () => {
    const u = getUser(db, userId);
    db.prepare('UPDATE users SET household_id = NULL WHERE id = ?').run(userId);
    if (u?.household_id && householdMembers(db, u.household_id).length === 0) {
      db.prepare('DELETE FROM households WHERE id = ?').run(u.household_id);
    }
  });
}

export function recordSwipe(db: Db, userId: string, groupId: string, listingId: string, action: SwipeAction): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO swipes (user_id, group_id, listing_id, action, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, group_id) DO UPDATE SET action = excluded.action, listing_id = excluded.listing_id,
       created_at = excluded.created_at, updated_at = excluded.updated_at`,
  ).run(userId, groupId, listingId, action, now, now);
}

/** Remove the user's most recent swipe and return it (for "undo"). */
export function undoLastSwipe(db: Db, userId: string): SwipeRow | undefined {
  return tx(db, () => {
    const last = db
      .prepare('SELECT * FROM swipes WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .get(userId) as SwipeRow | undefined;
    if (last) db.prepare('DELETE FROM swipes WHERE user_id = ? AND group_id = ?').run(userId, last.group_id);
    return last;
  });
}

export function userSwipes(db: Db, userId: string): SwipeRow[] {
  return db.prepare('SELECT * FROM swipes WHERE user_id = ? ORDER BY created_at').all(userId) as unknown as SwipeRow[];
}

export function likedSwipes(db: Db, userId: string): SwipeRow[] {
  return db
    .prepare("SELECT * FROM swipes WHERE user_id = ? AND action IN ('like', 'superlike') ORDER BY action = 'superlike' DESC, created_at DESC")
    .all(userId) as unknown as SwipeRow[];
}

export function updateLike(db: Db, userId: string, groupId: string, patch: { status?: LikeStatus; note?: string }): boolean {
  const now = new Date().toISOString();
  const row = db.prepare("SELECT 1 FROM swipes WHERE user_id = ? AND group_id = ? AND action != 'pass'").get(userId, groupId);
  if (!row) return false;
  if (patch.status !== undefined) db.prepare('UPDATE swipes SET status = ?, updated_at = ? WHERE user_id = ? AND group_id = ?').run(patch.status, now, userId, groupId);
  if (patch.note !== undefined) db.prepare('UPDATE swipes SET note = ?, updated_at = ? WHERE user_id = ? AND group_id = ?').run(patch.note, now, userId, groupId);
  return true;
}

/** Other household members (names) who liked this group. */
export function likedByOthers(db: Db, user: UserRow, groupId: string): string[] {
  if (!user.household_id) return [];
  const rows = db
    .prepare(
      `SELECT u.name FROM swipes s JOIN users u ON u.id = s.user_id
       WHERE s.group_id = ? AND s.action IN ('like', 'superlike') AND u.household_id = ? AND u.id != ?`,
    )
    .all(groupId, user.household_id, user.id) as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

/** A match = every member of a 2+ person household liked the apartment. */
export function isMatch(db: Db, user: UserRow, groupId: string): boolean {
  if (!user.household_id) return false;
  const members = householdMembers(db, user.household_id);
  if (members.length < 2) return false;
  const likers = db
    .prepare(
      `SELECT COUNT(DISTINCT s.user_id) AS n FROM swipes s JOIN users u ON u.id = s.user_id
       WHERE s.group_id = ? AND s.action IN ('like', 'superlike') AND u.household_id = ?`,
    )
    .get(groupId, user.household_id) as { n: number };
  return Number(likers.n) >= members.length;
}

export function householdMatches(db: Db, user: UserRow): string[] {
  if (!user.household_id) return [];
  const members = householdMembers(db, user.household_id);
  if (members.length < 2) return [];
  const rows = db
    .prepare(
      `SELECT s.group_id, COUNT(DISTINCT s.user_id) AS n, MAX(s.created_at) AS last FROM swipes s JOIN users u ON u.id = s.user_id
       WHERE s.action IN ('like', 'superlike') AND u.household_id = ? GROUP BY s.group_id HAVING n >= ? ORDER BY last DESC`,
    )
    .all(user.household_id, members.length) as Array<{ group_id: string }>;
  return rows.map((r) => r.group_id);
}
