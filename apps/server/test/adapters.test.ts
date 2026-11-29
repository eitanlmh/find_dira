import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getCity } from '@find-dira/shared';
import { parseHomelessList } from '../src/sources/homeless';
import { komoListUrl, parseKomoDetails, parseKomoList, parseKomoTitle } from '../src/sources/komo';
import { parseMadlanPage } from '../src/sources/madlan';
import { parseOnmapDetails, parseOnmapSearch } from '../src/sources/onmap';
import { parseChannelSpec, parseTelegramPage, postToListing } from '../src/sources/telegram';
import { parseYad2Feed, parseYad2Marker, yad2FeedUrl } from '../src/sources/yad2';

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const now = new Date('2026-11-29T12:00:00Z');

describe('OnMap (real response structure)', () => {
  it('parses search results', () => {
    const items = parseOnmapSearch(JSON.parse(fixture('onmap-search.json')), 'rent');
    expect(items).toHaveLength(3);
    const first = items[0];
    expect(first).toMatchObject({
      source: 'onmap',
      sourceId: 'HJBgjQw17e',
      dealType: 'rent',
      propertyType: 'apartment',
      price: 8500,
      rooms: 2,
      sqm: 53,
      floor: 0,
      totalFloors: 6,
      cityId: 'tel-aviv',
      street: 'מרים החשמונאית',
      houseNumber: '30',
      neighborhood: 'הצפון החדש החלק הצפוני',
    });
    expect(first?.amenities.parking).toBe(true);
    expect(first?.images[0]).toMatch(/^https:\/\/onmap\.pro\/images\/.+\.gallery\.webp$/);
    expect(first?.url).toBe('https://www.onmap.co.il/en/search/homes/rent/tel-aviv-yafo');
  });

  it('parses property details (amenities, entry date, no-fee realtor)', () => {
    const d = parseOnmapDetails(JSON.parse(fixture('onmap-detail.json')));
    expect(d).not.toBeNull();
    expect(d?.amenities).toMatchObject({ accessible: true, airConditioning: true, mamad: true, elevator: true, renovated: true, parking: true });
    expect(d?.entryDate).toBe('immediate');
    // Realtor listing, but the text says "ללא עמלת תיווך" → renter pays no fee.
    expect(d?.isAgency).toBe(false);
    expect(d?.extra?.buildYear).toBe(2026);
    expect(d?.description).toContain('ממ"ד');
  });
});

describe('Komo (real page structure)', () => {
  it('builds list URLs with paging', () => {
    const city = getCity('tel-aviv');
    if (!city) throw new Error('missing city');
    expect(komoListUrl({ city, dealType: 'rent' }, 1)).toBe(
      'https://www.komo.co.il/code/nadlan/apartments-for-rent.asp?nehes=1&cityName=%D7%AA%D7%9C+%D7%90%D7%91%D7%99%D7%91+%D7%99%D7%A4%D7%95',
    );
    expect(komoListUrl({ city, dealType: 'sale' }, 3)).toContain('apartments-for-sale.asp?nehes=1&cityName=');
    expect(komoListUrl({ city, dealType: 'sale' }, 3)).toContain('&currPage=3');
  });

  it('parses titles', () => {
    expect(parseKomoTitle('תל אביב יפו, נווה אליעזר, הרצל 10')).toEqual({
      city: 'תל אביב יפו',
      neighborhood: 'נווה אליעזר',
      street: 'הרצל',
      houseNumber: '10',
    });
    expect(parseKomoTitle('חיפה, כרמל צרפתי')).toEqual({ city: 'חיפה', neighborhood: 'כרמל צרפתי' });
    expect(parseKomoTitle('חיפה, מוריה 12א')).toEqual({ city: 'חיפה', street: 'מוריה', houseNumber: '12א' });
  });

  it('parses a list page', () => {
    const { items, total } = parseKomoList(fixture('komo-list.html'), 'rent');
    expect(total).toBe(706);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      source: 'komo',
      sourceId: '4970833',
      url: 'https://www.komo.co.il/code/nadlan/details/?modaaNum=4970833',
      dealType: 'rent',
      propertyType: 'apartment',
      price: 6900,
      rooms: 4,
      sqm: 87,
      floor: 2,
      totalFloors: 7,
      cityId: 'tel-aviv',
      neighborhood: 'נווה אליעזר',
      street: 'הרצל',
      houseNumber: '10',
    });
    expect(items[0]?.images[0]).toBe('https://www.komo.co.il/api/modaot/tmunot/showPic/list/?picSize=b&picNum=34084225');
  });

  it('parses a details page', () => {
    const d = parseKomoDetails(fixture('komo-detail.html'), now);
    expect(d).not.toBeNull();
    expect(d).toMatchObject({ rooms: 4, floor: 2, sqm: 87, totalFloors: 7, entryDate: 'immediate', isAgency: false, cityId: 'tel-aviv' });
    expect(d?.amenities).toMatchObject({ elevator: true, parking: true, balcony: true, mamad: true });
    expect(d?.images?.length).toBe(3);
    expect(d?.extra?.condition).toBe('במצב שמור');
    expect(d?.updatedAt).toBe('2026-11-29T11:00:00.000Z');
  });
});

describe('Telegram', () => {
  it('parses channel specs', () => {
    expect(parseChannelSpec('dirot_test')).toEqual({ name: 'dirot_test', cityId: undefined, dealType: undefined });
    expect(parseChannelSpec('@dirot_test:tel-aviv:sale')).toEqual({ name: 'dirot_test', cityId: 'tel-aviv', dealType: 'sale' });
    expect(parseChannelSpec('https://t.me/s/dirot_test')).toMatchObject({ name: 'dirot_test' });
    expect(parseChannelSpec('bad name!')).toBeUndefined();
  });

  it('turns offer posts into listings and skips seekers', () => {
    const posts = parseTelegramPage(fixture('telegram-channel.html'));
    expect(posts.map((p) => p.id)).toEqual([101, 102, 103]);
    const channel = { name: 'dirot_test', cityId: 'tel-aviv' };
    const listings = posts.map((p) => postToListing(p, channel, now));
    expect(listings[1]).toBeNull();
    expect(listings[0]).toMatchObject({
      sourceId: 'dirot_test/101',
      url: 'https://t.me/dirot_test/101',
      price: 5900,
      rooms: 2.5,
      sqm: 60,
      floor: 3,
      cityId: 'tel-aviv',
      neighborhood: 'פלורנטין',
      isAgency: false,
      entryDate: '2027-01-01',
      images: ['https://cdn4.telesco.pe/file/photo-a.jpg'],
      postedAt: '2026-11-28T09:15:00+00:00',
    });
    expect(listings[0]?.amenities).toMatchObject({ elevator: true, balcony: true, renovated: true });
    // No city in the text: falls back to the channel's default city.
    expect(listings[2]).toMatchObject({ cityId: 'tel-aviv', street: 'שינקין', houseNumber: '20', price: 7800, totalFloors: 4 });
    expect(listings[2]?.images).toHaveLength(2);
    expect(listings[2]?.extra?.phone).toBe('0541112233');
  });
});

describe('experimental adapters', () => {
  it('Yad2 map feed (real structure): skips parking/storage, maps agency flag and dates', () => {
    const items = parseYad2Feed(JSON.parse(fixture('yad2-feed.json')), 'rent');
    expect(items.map((i) => i.sourceId)).toEqual(['hfv57w9a', '25bpk71b']);
    expect(items[0]).toMatchObject({
      url: 'https://www.yad2.co.il/realestate/item/hfv57w9a',
      dealType: 'rent',
      propertyType: 'apartment',
      price: 10600,
      floor: 4,
      cityId: 'tel-aviv',
      street: 'אלוף קלמן מגן',
      houseNumber: '3',
      isAgency: false,
      postedAt: '2026-10-23T12:11:10',
    });
    expect(items[0]?.images.length).toBeGreaterThan(0);
    expect(items[1]).toMatchObject({ isAgency: true, price: 19500, floor: 9 });
    const drop = parseYad2Marker(
      { token: 't1', price: 6000, priceBeforeTag: 6500, adType: 'private', address: {}, additionalDetails: { property: { text: 'סאבלט' } } },
      'rent',
    );
    expect(drop?.extra).toEqual({ priceBefore: 6500, sublet: true });
  });

  it('Yad2 feed URL uses region, CBS city code and filter bounds', () => {
    const city = getCity('tel-aviv');
    if (!city) throw new Error('missing city');
    expect(yad2FeedUrl({ city, dealType: 'rent', priceMax: 8000, roomsMin: 2 }, 3)).toBe(
      'https://gw.yad2.co.il/realestate-feed/rent/map?region=3&city=5000&maxPrice=8000&minRooms=2',
    );
    expect(yad2FeedUrl({ city, dealType: 'sale' }, 3, false)).toBe('https://gw.yad2.co.il/realestate-feed/forsale/map?region=3&city=5000');
  });

  it('Madlan embedded state', () => {
    const items = parseMadlanPage(fixture('madlan-page.html'), 'rent');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceId: 'Xa1Bc2Dd3',
      dealType: 'rent',
      price: 6800,
      rooms: 3,
      sqm: 70,
      floor: 2,
      totalFloors: 4,
      cityId: 'tel-aviv',
      street: 'שינקין',
      isAgency: false,
    });
    expect(items[0]?.amenities).toMatchObject({ elevator: false, mamad: true, balcony: true });
  });

  it('Homeless table rows', () => {
    const items = parseHomelessList(fixture('homeless-list.html'), 'rent', now);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ sourceId: '701234', cityId: 'tel-aviv', neighborhood: 'פלורנטין', street: 'ויטל', rooms: 3, floor: 2, price: 6200, entryDate: 'immediate' });
    expect(items[1]).toMatchObject({ cityId: 'ramat-gan', rooms: 4.5, floor: 0, price: 8900, propertyType: 'garden_apartment' });
  });
});
