import * as cheerio from 'cheerio';
import {
  cleanText,
  findCityByName,
  komoCityName,
  parseEntryDate,
  parseFloor,
  parseListingText,
  parseRelativeTime,
  parseRooms,
  toNumber,
  toPositiveNumber,
  type AmenityMap,
  type DealType,
  type NormalizedListing,
  type PropertyType,
} from '@find-dira/shared';
import { HttpStatusError, ParseError } from '../http/errors';
import type { AdapterContext, CrawlTarget, SourceAdapter } from './types';

/**
 * Komo (komo.co.il): server-rendered HTML, 20 listings per page, newest first.
 * robots.txt allows `*` on the list and detail pages (only /api/ is disallowed, images excepted).
 * Verified live on 2026-11-29.
 */
const BASE = 'https://www.komo.co.il';

export function komoListUrl(target: CrawlTarget, page: number): string {
  const kind = target.dealType === 'rent' ? 'apartments-for-rent' : 'apartments-for-sale';
  const params = new URLSearchParams({ nehes: '1', cityName: komoCityName(target.city) });
  if (page > 1) params.set('currPage', String(page));
  return `${BASE}/code/nadlan/${kind}.asp?${params}`;
}

export function komoDetailsUrl(id: string): string {
  return `${BASE}/code/nadlan/details/?modaaNum=${encodeURIComponent(id)}`;
}

export function komoImage(src: string | undefined): string | undefined {
  const picNum = src?.match(/picNum=(\d+)/)?.[1];
  return picNum ? `${BASE}/api/modaot/tmunot/showPic/list/?picSize=b&picNum=${picNum}` : undefined;
}

export function komoPropertyType(word: string | undefined): PropertyType | undefined {
  if (!word) return undefined;
  if (/גג|פנטהאוז|פנטהאוס/.test(word)) return 'penthouse';
  if (/דירת גן|גן/.test(word)) return 'garden_apartment';
  if (/דופלקס|טריפלקס/.test(word)) return 'duplex';
  if (/סטודיו|לופט/.test(word)) return 'studio';
  if (/יחידת דיור|יח"ד/.test(word)) return 'unit';
  if (/קוטג|בית|וילה|משפחתי/.test(word)) return 'house';
  if (/חדר/.test(word)) return 'room';
  if (/דירה|דירת/.test(word)) return 'apartment';
  return 'other';
}

/** "תל אביב יפו, נווה אליעזר, אלוף דן לנר 2" → city, neighborhood, street, house number. */
export function parseKomoTitle(title: string): { city?: string; neighborhood?: string; street?: string; houseNumber?: string } {
  const parts = title.split(',').map((p) => p.trim()).filter(Boolean);
  const out: { city?: string; neighborhood?: string; street?: string; houseNumber?: string } = { city: parts[0] };
  const rest = parts.slice(1);
  let streetPart: string | undefined;
  if (rest.length >= 2) {
    out.neighborhood = rest[0];
    streetPart = rest[rest.length - 1];
  } else if (rest.length === 1) {
    if (/\d/.test(rest[0] ?? '')) streetPart = rest[0];
    else out.neighborhood = rest[0];
  }
  if (streetPart) {
    const m = streetPart.match(/^(.*?)\s+(\d+\s*[א-ת]?)$/);
    if (m) {
      out.street = m[1]?.trim();
      out.houseNumber = m[2]?.replace(/\s+/g, '');
    } else out.street = streetPart;
  }
  return out;
}

export function parseKomoList(html: string, dealType: DealType): { items: NormalizedListing[]; total?: number } {
  const $ = cheerio.load(html);
  const totalText = $('#showKamut').text() || html.match(/נמצאו\s+[\d,]+\s+מודעות/)?.[0] || '';
  const total = toNumber(totalText);
  const items: NormalizedListing[] = [];
  $('.modaa__box').each((_, el) => {
    const box = $(el);
    const id = box.attr('key') ?? box.attr('id')?.replace(/\D/g, '');
    if (!id) return;
    const title = cleanText(box.find('.title').first().text()) ?? '';
    const loc = parseKomoTitle(title);
    const city = findCityByName(loc.city);
    const desc = cleanText(box.find('.description').first().html() ?? '')?.replace(/\s+/g, ' ') ?? '';
    const typeWord = desc.match(/^\s*([^\d]+?)\s*\d/)?.[1]?.trim();
    const floorText = desc.match(/קומה:?\s*([^\s]+(?:\s*מתוך\s*\d+)?)/)?.[1];
    const floor = floorText ? parseFloor(floorText) : {};
    const image = komoImage(box.find('.image__wrapper img').attr('src'));
    items.push({
      source: 'komo',
      sourceId: id,
      url: komoDetailsUrl(id),
      dealType,
      propertyType: komoPropertyType(typeWord),
      title: title || undefined,
      price: toPositiveNumber(box.find('.price').first().text()),
      rooms: parseRooms(desc.match(/([\d.]+)\s*חדרים/)?.[1]),
      sqm: toPositiveNumber(desc.match(/\(([\d.,]+)\s*מ"ר\)/)?.[1]),
      floor: floor.floor,
      totalFloors: floor.totalFloors,
      cityId: city?.id,
      city: city?.he ?? loc.city,
      neighborhood: loc.neighborhood,
      street: loc.street,
      houseNumber: loc.houseNumber,
      amenities: {},
      images: image ? [image] : [],
    });
  });
  if (!items.length && !/נמצאו|לא נמצאו|modaotPageContainer/.test(html)) {
    throw new ParseError('Komo list page has no listings container');
  }
  return { items, total };
}

export function parseKomoDetails(html: string, now: Date = new Date()): Partial<NormalizedListing> | null {
  const $ = cheerio.load(html);
  const hasContent = $('.frt_info').length > 0 || $('#teurWrap').length > 0;
  if (!hasContent) {
    if (/המודעה (?:אינה|לא) (?:קיימת|פעילה)|הוסרה/.test(html)) return null;
    throw new ParseError('Komo details page has no listing content');
  }
  const out: Partial<NormalizedListing> = {};
  const amenities: AmenityMap = {};
  const extra: NonNullable<NormalizedListing['extra']> = {};

  $('.frt_info > div').each((_, el) => {
    const value = $(el).find('.firstInfo').text().trim();
    const title = $(el).find('.firstInfoTitle').text().trim();
    if (!value) return;
    if (/חד/.test(title)) out.rooms = parseRooms(value);
    else if (/קומה/.test(title)) out.floor = parseFloor(value).floor;
    else if (/מ'?'?ר|מ"ר/.test(title)) out.sqm = toPositiveNumber(value);
    else if (/כניסה/.test(title)) out.entryDate = parseEntryDate(value, now);
  });

  $('.secondInfoElement').each((_, el) => {
    const title = $(el).find('.secondInfoElementTitle').text().trim();
    const value = $(el).find('.secondInfoElementContent').text().trim();
    if (!value) return;
    if (/קומות בבניין/.test(title)) out.totalFloors = toPositiveNumber(value);
    else if (/ו?ועד/.test(title)) extra.vaadBayit = toPositiveNumber(value) ?? null;
    else if (/ארנונה/.test(title)) extra.arnona = toPositiveNumber(value) ?? null;
    else if (/מצב/.test(title)) {
      extra.condition = value;
      if (/משופצ|חדש/.test(value)) amenities.renovated = true;
      else if (/דרוש|לשיפוץ/.test(value)) amenities.renovated = false;
    } else if (/חניות/.test(title)) {
      const n = toNumber(value);
      if (n !== undefined) amenities.parking = n > 0;
    } else if (/מרפסות/.test(title)) {
      const n = toNumber(value);
      if (n !== undefined) amenities.balcony = n > 0;
    }
  });

  const description = cleanText($('#teurWrap').html() ?? '');
  if (description) {
    out.description = description;
    const parsed = parseListingText(description, { now });
    for (const [k, v] of Object.entries(parsed.amenities)) {
      if (!(k in amenities)) amenities[k as keyof AmenityMap] = v;
    }
    if (parsed.isAgency === false) out.isAgency = false;
  }

  const advertiser = $('.mefarsemNew').first().text().trim();
  if (/פרטי/.test(advertiser)) out.isAgency = false;
  else if (/תיווך|מתווך|משרד/.test(advertiser) && out.isAgency !== false) out.isAgency = true;

  const updated = $('.m_updateDate').first().text();
  if (updated) out.updatedAt = parseRelativeTime(updated, now);

  const images = new Set<string>();
  $('.gallery-grid-wrapper img').each((_, el) => {
    const u = komoImage($(el).attr('src'));
    if (u) images.add(u);
  });
  if (images.size) out.images = [...images];

  const area = cleanText($('.addresBottom h2').text());
  if (area) {
    const [neighborhood, cityName] = area.split(',').map((s) => s.trim());
    const city = findCityByName(cityName);
    if (neighborhood && cityName) out.neighborhood = neighborhood;
    if (city) {
      out.cityId = city.id;
      out.city = city.he;
    }
  }
  out.amenities = amenities;
  out.extra = extra;
  return out;
}

export const komoAdapter: SourceAdapter = {
  id: 'komo',
  name: 'Komo',
  homepage: 'https://www.komo.co.il',
  description: 'Classifieds board with rentals and sales (private and agency). HTML pages.',
  experimental: false,
  mode: 'targets',
  supports: () => true,
  async *search(target: CrawlTarget | undefined, ctx: AdapterContext) {
    if (!target) return;
    for (let page = 1; page <= ctx.maxPages; page++) {
      const res = await ctx.http.request(komoListUrl(target, page), { signal: ctx.signal, redirect: 'manual' });
      // Anonymous visitors only get the first page: later pages redirect to account.komo.co.il (login).
      if (res.status >= 300 && res.status < 400) return;
      if (res.status >= 400) throw new HttpStatusError(res.status, res.url);
      const { items, total } = parseKomoList(res.text, target.dealType);
      if (!items.length) return;
      const allKnown = items.every((i) => ctx.isKnown(i.sourceId));
      for (const item of items) yield item;
      if (allKnown && page > 1) return; // newest first: the rest was seen in earlier runs
      if (total !== undefined && page * 20 >= total) return;
    }
  },
  async details(listing: NormalizedListing, ctx: AdapterContext) {
    try {
      const html = await ctx.http.text(komoDetailsUrl(listing.sourceId), { signal: ctx.signal });
      return parseKomoDetails(html, ctx.now());
    } catch (err) {
      if (err instanceof HttpStatusError && err.status === 404) return null;
      throw err;
    }
  },
};
