import { describe, expect, it } from 'vitest';
import { findCityByName, komoCityName, madlanDocId } from './cities';
import {
  cleanText,
  foldText,
  normalizeStreet,
  parseEntryDate,
  parseFloor,
  parseRelativeTime,
  parseRooms,
  toNumber,
} from './normalize';

const now = new Date('2026-11-29T10:00:00Z');

describe('normalize', () => {
  it('parses numbers in listing formats', () => {
    expect(toNumber('6,900 ₪')).toBe(6900);
    expect(toNumber('₪ 1,250,000')).toBe(1_250_000);
    expect(toNumber('4.0 חדרים')).toBe(4);
    expect(toNumber('ללא')).toBeUndefined();
  });

  it('parses rooms, including half rooms and commas', () => {
    expect(parseRooms('3.5')).toBe(3.5);
    expect(parseRooms('3,5 חדרים')).toBe(3.5);
    expect(parseRooms(4)).toBe(4);
    expect(parseRooms('0')).toBeUndefined();
  });

  it('parses floors', () => {
    expect(parseFloor('2 מתוך 7')).toEqual({ floor: 2, totalFloors: 7 });
    expect(parseFloor('קומה:3/5')).toEqual({ floor: 3, totalFloors: 5 });
    expect(parseFloor('קרקע')).toEqual({ floor: 0 });
    expect(parseFloor('מרתף')).toEqual({ floor: -1 });
  });

  it('folds Hebrew spelling variants', () => {
    expect(foldText('קריית אונו')).toBe(foldText('קרית אונו'));
    expect(foldText('פתח תקווה')).toBe(foldText('פתח-תקוה'));
    expect(normalizeStreet("רח' דיזנגוף")).toBe('דיזנגוף');
    expect(normalizeStreet('Miriam HaHashmonait St.')).toBe('miriam hahashmonait');
  });

  it('parses relative times', () => {
    expect(parseRelativeTime('עודכן לפני: 3 שעות', now)).toBe('2026-11-29T07:00:00.000Z');
    expect(parseRelativeTime('2 ימים', now)).toBe('2026-11-27T10:00:00.000Z');
  });

  it('parses entry dates (day-first, next occurrence)', () => {
    expect(parseEntryDate('מיידית', now)).toBe('immediate');
    expect(parseEntryDate('גמיש', now)).toBe('flexible');
    expect(parseEntryDate('01/02/2027', now)).toBe('2027-02-01');
    expect(parseEntryDate('15.12', now)).toBe('2026-12-15');
    expect(parseEntryDate('1.3', now)).toBe('2027-03-01');
    expect(parseEntryDate('בינואר', now)).toBe('2027-01-01');
    expect(parseEntryDate('אמצע דצמבר', now)).toBe('2026-12-15');
  });

  it('cleans scraped HTML text', () => {
    expect(cleanText('שלום&nbsp;עולם<br>מ&quot;ר')).toBe('שלום עולם\nמ"ר');
  });
});

describe('cities', () => {
  it('finds cities by any spelling', () => {
    expect(findCityByName('תל אביב יפו')?.id).toBe('tel-aviv');
    expect(findCityByName('תל אביב-יפו')?.id).toBe('tel-aviv');
    expect(findCityByName('Tel Aviv-Jaffa')?.id).toBe('tel-aviv');
    expect(findCityByName('קרית אונו')?.id).toBe('kiryat-ono');
    expect(findCityByName('Rishon LeTsiyon')?.id).toBe('rishon-lezion');
    expect(findCityByName("Be'er Sheva")?.id).toBe('beer-sheva');
    expect(findCityByName('נצרת עילית')?.id).toBe('nof-hagalil');
    expect(findCityByName('עיר שלא קיימת')).toBeUndefined();
  });

  it('derives per-source city identifiers', () => {
    const ta = findCityByName('tlv');
    expect(ta && komoCityName(ta)).toBe('תל אביב יפו');
    expect(ta && madlanDocId(ta)).toBe('תל-אביב-יפו-ישראל');
    const pt = findCityByName('פתח תקווה');
    expect(pt && madlanDocId(pt)).toBe('פתח-תקווה-ישראל');
  });
});
