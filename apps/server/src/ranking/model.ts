import { AMENITIES, foldText, type Listing, type SearchFilters } from '@find-dira/shared';

/**
 * A tiny per-user preference model: logistic regression over sparse, interpretable features,
 * retrained from the user's swipes (likes = 1, super-likes = 1 with double weight, passes = 0).
 * Retraining from scratch keeps "undo" trivially consistent and costs milliseconds.
 */

export type Features = Record<string, number>;

export interface FeatureContext {
  filters: SearchFilters;
  medianPpsqm?: number;
}

export function extractFeatures(l: Listing, ctx: FeatureContext): Features {
  const f: Features = { bias: 1 };
  if (l.price !== undefined && ctx.filters.priceMax) f.price_vs_budget = l.price / ctx.filters.priceMax - 0.85;
  if (l.price !== undefined && l.sqm && ctx.medianPpsqm) {
    f.ppsqm_vs_area = Math.max(-1, Math.min(1, (l.price / l.sqm - ctx.medianPpsqm) / ctx.medianPpsqm));
  }
  if (l.rooms !== undefined) f.rooms = (l.rooms - 3) / 2;
  if (l.sqm !== undefined) f.size = Math.max(-1.5, Math.min(2, (l.sqm - 75) / 50));
  if (l.floor !== undefined) {
    if (l.floor <= 0) f.floor_ground = 1;
    else if (l.floor >= 4) f.floor_high = 1;
    if (l.totalFloors && l.floor === l.totalFloors && l.floor > 0) f.floor_top = 1;
  }
  for (const a of AMENITIES) {
    const v = l.amenities[a];
    if (v !== undefined) f[`amenity:${a}`] = v ? 1 : -1;
  }
  if (l.isAgency !== undefined) f.agency = l.isAgency ? 1 : -1;
  f.photos = l.images.length >= 3 ? 1 : l.images.length ? 0.4 : -1;
  if (l.neighborhood) f[`hood:${foldText(l.neighborhood)}`] = 1;
  if (l.propertyType) f[`type:${l.propertyType}`] = 1;
  if (l.cityId) f[`city:${l.cityId}`] = 1;
  const buildYear = typeof l.extra?.buildYear === 'number' ? l.extra.buildYear : undefined;
  if (buildYear && buildYear >= 2012) f.new_building = 1;
  return f;
}

export interface Example {
  x: Features;
  y: 0 | 1;
  weight: number;
}

export class PreferenceModel {
  readonly weights = new Map<string, number>();
  constructor(readonly trainedOn: number) {}

  logit(x: Features): number {
    let z = 0;
    for (const [k, v] of Object.entries(x)) z += (this.weights.get(k) ?? 0) * v;
    return z;
  }

  /** −1..1: how much the user's taste agrees with this listing. */
  affinity(x: Features): number {
    return 2 / (1 + Math.exp(-this.logit(x))) - 1;
  }

  /** Features that push this listing up the most (for "why you're seeing this"). */
  topContributions(x: Features, n = 3): Array<{ key: string; value: number }> {
    return Object.entries(x)
      .filter(([k]) => k !== 'bias')
      .map(([key, v]) => ({ key, value: (this.weights.get(key) ?? 0) * v }))
      .filter((c) => c.value > 0.15)
      .sort((a, b) => b.value - a.value)
      .slice(0, n);
  }
}

export function trainModel(examples: Example[], epochs = 30, lr = 0.15, l2 = 0.01): PreferenceModel | undefined {
  const likes = examples.filter((e) => e.y === 1).length;
  const passes = examples.length - likes;
  if (likes < 3 || passes < 3) return undefined; // not enough signal yet
  const model = new PreferenceModel(examples.length);
  const w = model.weights;
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const e of examples) {
      const p = 1 / (1 + Math.exp(-model.logit(e.x)));
      const g = (e.y - p) * e.weight;
      for (const [k, v] of Object.entries(e.x)) {
        const cur = w.get(k) ?? 0;
        w.set(k, cur + lr * (g * v - l2 * cur));
      }
    }
  }
  return model;
}
