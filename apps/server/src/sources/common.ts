import type { Amenity, PropertyType } from '@find-dira/shared';

/** Hebrew property-type labels used across Israeli sites → our property types. */
export function hebrewPropertyType(word: string | undefined): PropertyType | undefined {
  if (!word) return undefined;
  if (/גג|פנטהאוז|פנטהאוס|penthouse/i.test(word)) return 'penthouse';
  if (/דירת גן|garden/i.test(word)) return 'garden_apartment';
  if (/דופלקס|טריפלקס|duplex|triplex/i.test(word)) return 'duplex';
  if (/סטודיו|לופט|studio|loft/i.test(word)) return 'studio';
  if (/יחידת דיור|יח"ד|unit/i.test(word)) return 'unit';
  if (/קוטג|בית פרטי|וילה|משפחתי|house|cottage|villa/i.test(word)) return 'house';
  if (/חדר|room/i.test(word)) return 'room';
  if (/דירה|דירת|apartment|flat/i.test(word)) return 'apartment';
  return 'other';
}

const AMENITY_KEYS: Array<[RegExp, Amenity]> = [
  [/air.?condition|aircondition|mizug/i, 'airConditioning'],
  [/balcon|mirpeset|terrace/i, 'balcony'],
  [/bars|soragim/i, 'bars'],
  [/elevator|lift|maalit/i, 'elevator'],
  [/parking|chanaya|hanaya/i, 'parking'],
  [/security.?room|secureroom|mamad|shelter|saferoom|safe.?room/i, 'mamad'],
  [/warehouse|storage|machsan/i, 'storage'],
  [/furni/i, 'furnished'],
  [/pet/i, 'pets'],
  [/accessib|handicap|disab/i, 'accessible'],
  [/renovat/i, 'renovated'],
  [/boiler|solar/i, 'solarHeater'],
  [/garden|yard/i, 'garden'],
];

/** Map a site's amenity flag name (includeElevator, secureRoom, …) to our amenity key. */
export function amenityFromKey(key: string): Amenity | undefined {
  for (const [re, amenity] of AMENITY_KEYS) if (re.test(key)) return amenity;
  return undefined;
}
