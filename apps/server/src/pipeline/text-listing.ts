import { getCity, parseListingText, type DealType, type NormalizedListing, type SourceId } from '@find-dira/shared';

export interface TextListingInput {
  source: SourceId;
  sourceId: string;
  text: string;
  url?: string;
  images?: string[];
  defaultDealType: DealType;
  /** Text that may name the city when the post doesn't (e.g. the Facebook group's name). */
  cityHint?: string;
  /** Last resort when nothing names a city (e.g. the user only searches one city). */
  fallbackCityId?: string;
  extra?: NonNullable<NormalizedListing['extra']>;
}

/**
 * A free-text post (Facebook, WhatsApp, Telegram…) → listing, using the Hebrew/English parser.
 * Returns the parse too, so callers can decide what to do with posts that aren't offers.
 */
export function listingFromText(input: TextListingInput): { listing: NormalizedListing; isListing: boolean; isSeeker: boolean } {
  let parsed = parseListingText(input.text, { defaultDealType: input.defaultDealType });
  let cityId = parsed.cityId;
  if (!cityId && input.cityHint) cityId = parseListingText(input.cityHint).cityId;
  cityId ??= input.fallbackCityId;
  if (cityId && !parsed.cityId) {
    // Re-parse knowing the city, so its neighborhoods can be recognised.
    parsed = parseListingText(input.text, { defaultDealType: input.defaultDealType, cityId });
  }
  const extra: NonNullable<NormalizedListing['extra']> = { ...(input.extra ?? {}) };
  if (parsed.phone) extra.phone = parsed.phone;
  if (parsed.vaadBayit) extra.vaadBayit = parsed.vaadBayit;
  if (parsed.arnona) extra.arnona = parsed.arnona;
  const listing: NormalizedListing = {
    source: input.source,
    sourceId: input.sourceId,
    url: input.url ?? '',
    dealType: parsed.dealType ?? input.defaultDealType,
    propertyType: parsed.propertyType,
    title: parsed.title,
    description: input.text,
    price: parsed.price,
    rooms: parsed.rooms,
    sqm: parsed.sqm,
    floor: parsed.floor,
    totalFloors: parsed.totalFloors,
    cityId,
    city: parsed.city ?? getCity(cityId)?.he,
    neighborhood: parsed.neighborhood,
    street: parsed.street,
    houseNumber: parsed.houseNumber,
    amenities: parsed.amenities,
    images: input.images ?? [],
    entryDate: parsed.entryDate,
    isAgency: parsed.isAgency,
    extra,
  };
  return { listing, isListing: parsed.isListing, isSeeker: parsed.isSeeker };
}
