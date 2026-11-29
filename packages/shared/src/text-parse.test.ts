import { describe, expect, it } from 'vitest';
import { parseListingText } from './text-parse';

const now = new Date('2026-11-29T10:00:00Z');
const parse = (t: string, opts = {}) => parseListingText(t, { now, ...opts });

describe('parseListingText: typical Facebook/Telegram rental posts', () => {
  it('parses a classic Tel Aviv rental post', () => {
    const r = parse(`דירה להשכרה בפלורנטין!
דירת 3 חדרים, 75 מ"ר, קומה 2 מתוך 4 ללא מעלית.
מרפסת שמש, מזגנים בכל החדרים, משופצת.
ברחוב פלורנטין 12. כניסה ב-1.1
מחיר: 6,500 ש"ח לחודש. ללא תיווך!
050-1234567`);
    expect(r.dealType).toBe('rent');
    expect(r.price).toBe(6500);
    expect(r.rooms).toBe(3);
    expect(r.sqm).toBe(75);
    expect(r.floor).toBe(2);
    expect(r.totalFloors).toBe(4);
    expect(r.cityId).toBe('tel-aviv');
    expect(r.neighborhood).toBe('פלורנטין');
    expect(r.street).toBe('פלורנטין');
    expect(r.houseNumber).toBe('12');
    expect(r.amenities).toMatchObject({ elevator: false, balcony: true, airConditioning: true, renovated: true });
    expect(r.isAgency).toBe(false);
    expect(r.entryDate).toBe('2027-01-01');
    expect(r.phone).toBe('0501234567');
    expect(r.isListing).toBe(true);
    expect(r.isSeeker).toBe(false);
    expect(r.confidence).toBe(1);
  });

  it('handles prefixes, half rooms, "k" prices and negations', () => {
    const r = parse('להשכרה בגבעתיים 3.5 חד׳ 90 מ״ר בקומה השלישית, יש מעלית ואין חניה. 7.2K כולל ועד בית 250. בלי חיות');
    expect(r.cityId).toBe('givatayim');
    expect(r.rooms).toBe(3.5);
    expect(r.sqm).toBe(90);
    expect(r.floor).toBe(3);
    expect(r.price).toBe(7200);
    expect(r.vaadBayit).toBe(250);
    expect(r.amenities.elevator).toBe(true);
    expect(r.amenities.parking).toBe(false);
    expect(r.amenities.pets).toBe(false);
  });

  it('recognizes a room in a shared apartment', () => {
    const r = parse('מחפשים שותפה לדירת 4 חדרים בנחלאות, החדר מרוהט, 2,900 ₪ כולל חשבונות. כניסה מיידית');
    expect(r.isSeeker).toBe(false);
    expect(r.isListing).toBe(true);
    expect(r.propertyType).toBe('room');
    expect(r.dealType).toBe('rent');
    expect(r.price).toBe(2900);
    expect(r.cityId).toBe('jerusalem');
    expect(r.neighborhood).toBe('נחלאות');
    expect(r.amenities.furnished).toBe(true);
    expect(r.entryDate).toBe('immediate');
  });

  it('flags apartment seekers so they are not shown as listings', () => {
    const r = parse('מחפשת דירת 2 חדרים בתל אביב עד 5500, לי ולשותפה, מתאריך 1.2');
    expect(r.isSeeker).toBe(true);
    expect(r.isListing).toBe(false);
  });

  it('ignores street parking and distances', () => {
    const r = parse('דירת 2 חדרים להשכרה, 100 מטר מהים, חניה בשפע ברחוב, 5200 ש"ח');
    expect(r.sqm).toBeUndefined();
    expect(r.amenities.parking).toBeUndefined();
    expect(r.price).toBe(5200);
  });

  it('does not take the phone number, year or house number as the price', () => {
    const r = parse('דירת 4 חדרים ברחוב הרצל 120 ראשון לציון, כניסה ב-2027, לפרטים 052-7654321, 6200 לחודש');
    expect(r.price).toBe(6200);
    expect(r.street).toBe('הרצל');
    expect(r.houseNumber).toBe('120');
  });

  it('parses ground floor, immediate entry and agency fee', () => {
    const r = parse('קומת קרקע עם גינה, 3 חדרים, ממ"ד, כניסה מיידית. דמי תיווך חודש. 8,000 ₪');
    expect(r.floor).toBe(0);
    expect(r.amenities.garden).toBe(true);
    expect(r.amenities.mamad).toBe(true);
    expect(r.isAgency).toBe(true);
    expect(r.entryDate).toBe('immediate');
    expect(r.price).toBe(8000);
  });

  it('does not read "פנויה 3.5 חדרים" as an entry date', () => {
    const r = parse('פנויה 3.5 חדרים בחולון 5800 ש"ח');
    expect(r.entryDate).toBeUndefined();
    expect(r.rooms).toBe(3.5);
    expect(r.cityId).toBe('holon');
  });

  it('understands Hebrew number words', () => {
    expect(parse('דירת שלושה חדרים להשכרה ב-6000').rooms).toBe(3);
    expect(parse('חדר וחצי להשכרה בבת ים 4000 ש"ח').rooms).toBe(1.5);
    expect(parse('דירת 3 וחצי חדרים').rooms).toBe(3.5);
  });
});

describe('parseListingText: sales and English posts', () => {
  it('parses a sale with million notation', () => {
    const r = parse('למכירה פנטהאוז 5 חדרים ברמת גן, 140 מ"ר + מרפסת 60 מ"ר, 3.95 מיליון ש"ח');
    expect(r.dealType).toBe('sale');
    expect(r.propertyType).toBe('penthouse');
    expect(r.price).toBe(3_950_000);
    expect(r.rooms).toBe(5);
    expect(r.sqm).toBe(140);
    expect(r.cityId).toBe('ramat-gan');
  });

  it('infers sale from a large price', () => {
    const r = parse('4 חדרים בנתניה, 2,350,000');
    expect(r.dealType).toBe('sale');
    expect(r.price).toBe(2_350_000);
  });

  it('parses an English post from an Anglo group', () => {
    const r = parse('For rent in Jerusalem: 3 bedroom apartment, 2nd floor, elevator, no pets, 8500 NIS per month, available Jan 1');
    expect(r.dealType).toBe('rent');
    expect(r.cityId).toBe('jerusalem');
    expect(r.rooms).toBe(4);
    expect(r.floor).toBe(2);
    expect(r.price).toBe(8500);
    expect(r.amenities.elevator).toBe(true);
    expect(r.amenities.pets).toBe(false);
    expect(r.entryDate).toBe('2027-01-01');
  });

  it('returns a non-listing for chit-chat', () => {
    const r = parse('מישהו מכיר אינסטלטור טוב באזור?');
    expect(r.isListing).toBe(false);
    expect(r.price).toBeUndefined();
  });
});

describe('parseListingText: street vs neighborhood', () => {
  it('does not treat a street name as a same-named neighborhood', () => {
    const r = parse('ברחוב שינקין 20 - 3 חדרים, 7,800 ש"ח');
    expect(r.street).toBe('שינקין');
    expect(r.neighborhood).toBeUndefined();
    expect(r.cityId).toBeUndefined();
  });
});
