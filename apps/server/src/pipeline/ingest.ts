import type { NormalizedListing } from '@find-dira/shared';
import { tx, type Db } from '../db/database';
import {
  addPricePoint,
  getListingRow,
  getPriceHistory,
  insertListing,
  listingId,
  mergeListing,
  rowToListing,
  updateListing,
} from '../db/listings';
import { dedupKey, findDuplicateGroup } from './dedup';

export interface IngestResult {
  id: string;
  groupId: string;
  status: 'new' | 'updated' | 'unchanged';
  priceChanged: boolean;
  needsDetails: boolean;
}

const COMPARED: Array<keyof NormalizedListing> = [
  'price', 'rooms', 'sqm', 'floor', 'totalFloors', 'street', 'houseNumber', 'neighborhood', 'description', 'entryDate', 'isAgency',
];

function sanitize(n: NormalizedListing): NormalizedListing {
  const out = { ...n, amenities: n.amenities ?? {}, images: [...new Set((n.images ?? []).filter(Boolean))] };
  if (out.price !== undefined && (!Number.isFinite(out.price) || out.price <= 0)) out.price = undefined;
  if (out.sqm !== undefined && (!Number.isFinite(out.sqm) || out.sqm <= 0)) out.sqm = undefined;
  if (out.rooms !== undefined && (!Number.isFinite(out.rooms) || out.rooms <= 0)) out.rooms = undefined;
  return out;
}

export function ingestListing(db: Db, input: NormalizedListing, now: string = new Date().toISOString()): IngestResult {
  const n = sanitize(input);
  return tx(db, () => {
    const id = listingId(n.source, n.sourceId);
    const row = getListingRow(db, id);
    if (!row) {
      const groupId = findDuplicateGroup(db, n, id) ?? id;
      insertListing(db, n, groupId, dedupKey(n), now);
      return { id, groupId, status: 'new', priceChanged: false, needsDetails: true };
    }
    const existing = rowToListing(row, getPriceHistory(db, [id]).get(id));
    const merged = mergeListing(existing, n);
    const changed = COMPARED.some((k) => JSON.stringify(existing[k]) !== JSON.stringify(merged[k]));
    const priceChanged = n.price !== undefined && existing.price !== undefined && Math.round(n.price) !== existing.price;
    updateListing(db, id, merged, dedupKey(merged), now);
    if (priceChanged && n.price !== undefined) addPricePoint(db, id, n.price, now);

    let groupId = existing.groupId;
    // A listing that was alone may now be matchable (details added a street/number). Regroup only if
    // nobody swiped on it yet, so users never see the same apartment twice.
    if (changed && groupId === id) {
      const others = db.prepare('SELECT COUNT(*) AS n FROM listings WHERE group_id = ? AND id != ?').get(id, id) as { n: number };
      const swiped = db.prepare('SELECT COUNT(*) AS n FROM swipes WHERE group_id = ?').get(id) as { n: number };
      if (Number(others.n) === 0 && Number(swiped.n) === 0) {
        const target = findDuplicateGroup(db, merged, id);
        if (target && target !== id) {
          db.prepare('UPDATE listings SET group_id = ? WHERE id = ?').run(target, id);
          groupId = target;
        }
      }
    }
    return { id, groupId, status: changed ? 'updated' : 'unchanged', priceChanged, needsDetails: !row.details_at };
  });
}
