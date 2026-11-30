export type DealType = 'rent' | 'sale';

export const SOURCE_IDS = ['yad2', 'madlan', 'onmap', 'komo', 'homeless', 'telegram', 'dorit', 'facebook', 'manual', 'demo'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const PROPERTY_TYPES = [
  'apartment',
  'garden_apartment',
  'penthouse',
  'duplex',
  'studio',
  'house',
  'unit',
  'room',
  'other',
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const AMENITIES = [
  'parking',
  'elevator',
  'balcony',
  'mamad',
  'airConditioning',
  'furnished',
  'pets',
  'accessible',
  'storage',
  'renovated',
  'garden',
  'solarHeater',
  'bars',
  'roommates',
] as const;
export type Amenity = (typeof AMENITIES)[number];

/** true = has it, false = explicitly doesn't, missing key = unknown. */
export type AmenityMap = Partial<Record<Amenity, boolean>>;

/** 'immediate' | 'flexible' | ISO date (YYYY-MM-DD). */
export type EntryDate = string;

/** What a source adapter (or the free-text parser) produces. */
export interface NormalizedListing {
  source: SourceId;
  sourceId: string;
  url: string;
  dealType: DealType;
  propertyType?: PropertyType;
  title?: string;
  description?: string;
  /** ILS. Monthly for rent. */
  price?: number;
  rooms?: number;
  sqm?: number;
  /** 0 = ground floor, negative = basement. */
  floor?: number;
  totalFloors?: number;
  /** Gazetteer id (e.g. "tel-aviv") when the city is known. */
  cityId?: string;
  /** Display name of the city (Hebrew). */
  city?: string;
  neighborhood?: string;
  street?: string;
  houseNumber?: string;
  lat?: number;
  lng?: number;
  amenities: AmenityMap;
  images: string[];
  entryDate?: EntryDate;
  /** true = a broker/agency listing (renter likely pays a fee). */
  isAgency?: boolean;
  contactName?: string;
  postedAt?: string;
  updatedAt?: string;
  /** Source-specific extras: vaad bayit, arnona, condition, phone (manual imports), ... */
  extra?: Record<string, string | number | boolean | null>;
}

export interface PricePoint {
  price: number;
  at: string;
}

export interface Listing extends NormalizedListing {
  /** `${source}:${sourceId}` */
  id: string;
  /** Dedup cluster id (id of the first listing seen for this apartment). */
  groupId: string;
  firstSeenAt: string;
  lastSeenAt: string;
  active: boolean;
  priceHistory: PricePoint[];
}

export interface ListingSourceRef {
  id: string;
  source: SourceId;
  url: string;
  price?: number;
}

export type BadgeKind = 'new' | 'priceDrop' | 'noBroker' | 'multiSource' | 'goodDeal';

export interface Reason {
  /** i18n key, e.g. "amenity.balcony", "belowMedian", "neighborhood", "fresh". */
  key: string;
  /** Optional value for interpolation (percent, neighborhood name, ...). */
  value?: string | number;
}

/** Where to put the pin on the map. */
export interface CardLocation {
  lat: number;
  lng: number;
  /** The ad has no map point; this was estimated from other listings on the same street. */
  approximate?: boolean;
}

export interface DeckCard {
  groupId: string;
  listing: Listing;
  sources: ListingSourceRef[];
  score: number;
  reasons: Reason[];
  badges: BadgeKind[];
  pricePerSqm?: number;
  /** Median price per m² for comparable listings in the same area, if we have enough data. */
  areaMedianPpsqm?: number;
  priceDropPct?: number;
  /** The listing's own coordinates, or an estimate from its street. Absent when unknown. */
  location?: CardLocation;
}

export interface SearchFilters {
  dealType: DealType;
  cityIds: string[];
  /** Free-text neighborhood names; a listing matches if its neighborhood contains any of them. */
  neighborhoods: string[];
  /**
   * Areas inside cities, as "city/area" (see areas.ts). A city with areas selected only shows
   * listings in those areas; the other cities are shown in full.
   */
  areas: string[];
  priceMin?: number;
  priceMax?: number;
  roomsMin?: number;
  roomsMax?: number;
  sqmMin?: number;
  floorMin?: number;
  floorMax?: number;
  mustHave: Amenity[];
  noAgency: boolean;
  requirePhotos: boolean;
  /** Empty = any. */
  propertyTypes: PropertyType[];
  /** Hide listings first seen more than N days ago. */
  maxAgeDays?: number;
}

export const DEFAULT_FILTERS: SearchFilters = {
  dealType: 'rent',
  cityIds: ['tel-aviv'],
  neighborhoods: [],
  areas: [],
  priceMax: 9000,
  roomsMin: 2,
  mustHave: [],
  noAgency: false,
  requirePhotos: false,
  propertyTypes: [],
  maxAgeDays: 45,
};

export type SwipeAction = 'like' | 'pass' | 'superlike';
export const LIKE_STATUSES = ['new', 'contacted', 'visit', 'applied', 'rejected'] as const;
export type LikeStatus = (typeof LIKE_STATUSES)[number];

export interface LikedItem {
  groupId: string;
  action: Exclude<SwipeAction, 'pass'>;
  status: LikeStatus;
  note: string;
  likedAt: string;
  card: DeckCard;
  /** Names of other household members who also liked it. */
  likedBy: string[];
  isMatch: boolean;
}

export type SourceHealth = 'ok' | 'blocked' | 'error' | 'disabled' | 'never' | 'running';

export interface SourceInfo {
  id: SourceId;
  name: string;
  homepage: string;
  experimental: boolean;
  /** Filled from outside (the browser extension), not crawled on a schedule. */
  passive?: boolean;
  enabled: boolean;
  health: SourceHealth;
  /** Human-readable explanation of the current health (e.g. "Captcha from Radware bot manager"). */
  message?: string;
  lastRunAt?: string;
  nextRunAt?: string;
  lastFound?: number;
  lastNew?: number;
  activeListings: number;
  description: string;
  /** Extra settings the source supports (e.g. Telegram channels). */
  config?: Record<string, unknown>;
}

export interface Me {
  id: string;
  name: string;
  household?: { id: string; name: string; code: string; members: { id: string; name: string }[] };
  filters: SearchFilters;
  onboarded: boolean;
}

export interface Stats {
  listings: number;
  groups: number;
  liked: number;
  passed: number;
  matches: number;
  remaining: number;
}
