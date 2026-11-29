import * as cheerio from 'cheerio';
import {
  cleanText,
  findCityByName,
  parseEntryDate,
  parseFloor,
  parseRooms,
  toNumber,
  type DealType,
  type NormalizedListing,
} from '@find-dira/shared';
import { ParseError } from '../http/errors';
import { hebrewPropertyType } from './common';
import type { AdapterContext, CrawlTarget, SourceAdapter } from './types';

/**
 * Homeless (EXPERIMENTAL). homeless.co.il answered our cloud test environment with a Cloudflare
 * challenge, so this could not be verified live. Its results are a table where each row links to
 * `/rent/viewad,<id>.aspx`. Instead of fixed column positions we classify each cell (city, rooms,
 * floor, price, dates), so small layout changes don't break it.
 */
const WEB = 'https://www.homeless.co.il';

export function parseHomelessList(html: string, dealType: DealType, now: Date = new Date()): NormalizedListing[] {
  const $ = cheerio.load(html);
  const kind = dealType === 'rent' ? 'rent' : 'sale';
  const out = new Map<string, NormalizedListing>();
  $('a[href*="viewad,"]').each((_, a) => {
    const href = $(a).attr('href') ?? '';
    const id = href.match(/viewad,(\d+)/)?.[1];
    if (!id || out.has(id)) return;
    const row = $(a).closest('tr');
    if (!row.length) return;
    const cells = row
      .find('td')
      .toArray()
      .map((td) => cleanText($(td).text()) ?? '')
      .filter(Boolean);
    const listing: NormalizedListing = {
      source: 'homeless',
      sourceId: id,
      url: `${WEB}/${kind}/viewad,${id}.aspx`,
      dealType,
      amenities: {},
      images: [],
    };
    const numbers: number[] = [];
    for (const cell of cells) {
      const city = findCityByName(cell);
      if (city && !listing.cityId) {
        listing.cityId = city.id;
        listing.city = city.he;
        continue;
      }
      if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(cell)) continue; // update date
      if (/מיידי|גמיש/.test(cell)) {
        listing.entryDate = parseEntryDate(cell, now);
        continue;
      }
      if (/קרקע|מרתף/.test(cell)) {
        listing.floor = parseFloor(cell).floor;
        continue;
      }
      if (/₪|ש"ח/.test(cell) || (toNumber(cell) ?? 0) >= 900) {
        if (listing.price === undefined) listing.price = toNumber(cell);
        continue;
      }
      if (/^\d+(?:\.\d)?$/.test(cell)) {
        numbers.push(Number(cell));
        continue;
      }
      const type = hebrewPropertyType(cell);
      if (type && type !== 'other' && !listing.propertyType) {
        listing.propertyType = type;
        continue;
      }
      if (listing.cityId && !listing.neighborhood) listing.neighborhood = cell;
      else if (listing.neighborhood && !listing.street) listing.street = cell;
    }
    // Remaining small numbers: rooms (allow .5) then floor.
    const roomsIdx = numbers.findIndex((n) => n > 0 && n <= 12);
    if (roomsIdx >= 0) listing.rooms = parseRooms(numbers.splice(roomsIdx, 1)[0]);
    if (listing.floor === undefined && numbers.length) listing.floor = numbers[0];
    out.set(id, listing);
  });
  if (!out.size && !/viewad|homeless/i.test(html)) throw new ParseError('Homeless page has no results table');
  return [...out.values()];
}

export const homelessAdapter: SourceAdapter = {
  id: 'homeless',
  name: 'Homeless',
  homepage: 'https://www.homeless.co.il',
  description: 'Veteran listings board. Experimental: Cloudflare-protected, best from a home connection.',
  experimental: true,
  mode: 'targets',
  supports: () => true,
  async *search(target: CrawlTarget | undefined, ctx: AdapterContext) {
    if (!target) return;
    const kind = target.dealType === 'rent' ? 'rent' : 'sale';
    for (let page = 1; page <= ctx.maxPages; page++) {
      const html = await ctx.http.text(`${WEB}/${kind}/${page > 1 ? `${page}` : ''}`, { signal: ctx.signal });
      const items = parseHomelessList(html, target.dealType, ctx.now());
      if (!items.length) return;
      for (const item of items) if (!item.cityId || item.cityId === target.city.id) yield item;
      if (items.every((i) => ctx.isKnown(i.sourceId))) return;
    }
  },
};
