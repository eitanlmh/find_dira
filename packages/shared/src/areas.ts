/**
 * Areas inside a city, for searches like "only the north of Tel Aviv".
 *
 * Every source spells neighborhoods its own way: Yad2 writes "הצפון הישן - החלק הצפוני", OnMap
 * "הצפון הישן החלק הצפוני", Komo just "הצפון הישן", and Yad2 often lists several at once
 * ("הגוש הגדול, רמת אביב החדשה, נופי ים"). So each area lists the names it covers, and a listing
 * belongs to the area whose name appears, as whole words, in its neighborhood. The lists below
 * were built from what Yad2, OnMap and Komo actually return for Tel Aviv.
 */
import { foldText } from './normalize';

export interface CityArea {
  id: string;
  he: string;
  en: string;
  /** Neighborhood names in this area, in any spelling a source uses. */
  names: string[];
}

/** A shortcut that selects several areas at once. */
export interface AreaPreset {
  id: string;
  he: string;
  en: string;
  areas: string[];
}

interface CityAreaConfig {
  areas: CityArea[];
  presets: AreaPreset[];
  /** Neighborhood values that only repeat the city's own name (OnMap sometimes writes "תל אביב-יפו"). */
  cityNames: string[];
}

const AREAS: Record<string, CityAreaConfig> = {
  'tel-aviv': {
    cityNames: ['תל אביב', 'תל אביב יפו', 'tel aviv', 'tel aviv yafo', 'tel aviv jaffa'],
    presets: [{ id: 'north', he: 'כל הצפון', en: 'All of the north', areas: ['north-yarkon', 'old-north', 'new-north'] }],
    areas: [
      {
        id: 'north-yarkon',
        he: 'מעבר לירקון',
        en: 'North of the Yarkon',
        names: [
          'רמת אביב', 'אפקה', 'נאות אפקה', 'נווה אביבים', 'הגוש הגדול', 'נופי ים', 'תכנית ל', 'למד', 'ל החדשה',
          'אזורי חן', 'גימל החדשה', 'תל ברוך', 'המשתלה', 'צהלה', 'נווה שרת', 'רמת החייל', 'הדר יוסף', 'שיכון דן',
          'נווה דן', 'רביבים', 'כוכב הצפון', 'גלילות', 'קרית שאול', 'מעוז אביב', 'צוקי אביב', 'אוניברסיטת תל אביב',
          'ramat aviv', 'afeka', 'neve avivim', 'tel baruch', 'tzahala', 'neve sharet', 'ramat hahayal', 'hadar yosef',
        ],
      },
      {
        id: 'old-north',
        he: 'הצפון הישן',
        en: 'Old North',
        names: ['הצפון הישן', 'צפון ישן', 'נמל תל אביב', 'old north', 'tel aviv port'],
      },
      {
        id: 'new-north',
        he: 'הצפון החדש ובבלי',
        en: 'New North & Bavli',
        names: ['הצפון החדש', 'צפון חדש', 'כיכר המדינה', 'ככר המדינה', 'בבלי', 'פארק צמרת', 'צמרות איילון', 'גבעת עמל', 'new north', 'bavli', 'kikar hamedina'],
      },
      {
        id: 'center',
        he: 'מרכז העיר',
        en: 'City center',
        names: [
          'לב תל אביב', 'לב העיר', 'מרכז העיר', 'כרם התימנים', 'נווה צדק', 'שבזי', 'מונטיפיורי', 'שרונה', 'קרית הממשלה',
          'הקריה', 'בית שטראוס', 'מגדל שלום', 'lev tel aviv', 'city center', 'neve tzedek', 'kerem hateimanim',
        ],
      },
      {
        id: 'east',
        he: 'מזרח העיר',
        en: 'East',
        names: [
          'יד אליהו', 'נחלת יצחק', 'ביצרון', 'רמת ישראל', 'תל חיים', 'אורות', 'נווה חן', 'ניר אביב', 'כפר שלם', 'נווה ברבור',
          'נווה אליעזר', 'לבנה', 'רמת הטייסים', 'yad eliyahu', 'nahalat yitzhak',
        ],
      },
      {
        id: 'south',
        he: 'דרום העיר',
        en: 'South',
        names: [
          'פלורנטין', 'נווה שאנן', 'שפירא', 'התקווה', 'בית יעקב', 'נווה צה"ל', 'קרית שלום', 'נווה עופר', 'תל כביר', 'גבעת הרצל',
          'עזרא', 'הארגזים', 'florentin', 'neve shaanan', 'shapira', 'hatikva',
        ],
      },
      {
        id: 'jaffa',
        he: 'יפו',
        en: 'Jaffa',
        names: [
          'יפו', "עג'מי", 'עגמי', 'גבעת העלייה', 'גבעת עלייה', 'צהלון', 'שיכוני חיסכון', 'שיכוני חסכון', 'גבעת התמרים', 'נווה גולן',
          'נוגה', 'המושבה האמריקאית', 'דקר', 'jaffa', 'yafo', 'ajami',
        ],
      },
    ],
  },
};

/** Cities that can be narrowed down to areas. */
export const AREA_CITY_IDS = Object.keys(AREAS);

export function cityAreas(cityId: string): CityArea[] {
  return AREAS[cityId]?.areas ?? [];
}

export function areaPresets(cityId: string): AreaPreset[] {
  return AREAS[cityId]?.presets ?? [];
}

/** Areas are stored in the filters as "city/area", e.g. "tel-aviv/old-north". */
export function areaKey(cityId: string, areaId: string): string {
  return `${cityId}/${areaId}`;
}

export function parseAreaKey(key: string): { cityId: string; areaId: string } | undefined {
  const [cityId, areaId, extra] = key.split('/');
  if (!cityId || !areaId || extra !== undefined) return undefined;
  return cityAreas(cityId).some((a) => a.id === areaId) ? { cityId, areaId } : undefined;
}

export function isKnownAreaKey(key: string): boolean {
  return parseAreaKey(key) !== undefined;
}

interface FoldedConfig {
  cityNames: Set<string>;
  names: Array<{ area: string; name: string }>;
}
const folded = new Map<string, FoldedConfig | null>();

function foldedConfig(cityId: string): FoldedConfig | null {
  let cfg = folded.get(cityId);
  if (cfg === undefined) {
    const raw = AREAS[cityId];
    cfg = raw
      ? {
          cityNames: new Set(raw.cityNames.map(foldText)),
          names: raw.areas.flatMap((a) => a.names.map((n) => ({ area: a.id, name: foldText(n) }))).filter((n) => n.name),
        }
      : null;
    folded.set(cityId, cfg);
  }
  return cfg;
}

/**
 * The area a neighborhood belongs to, or undefined when the name is unknown, empty, or only the
 * city's own name. When names from two areas appear, the longer (more specific) one wins.
 */
export function areaOfNeighborhood(cityId: string | undefined, neighborhood: string | undefined | null): string | undefined {
  if (!cityId || !neighborhood) return undefined;
  const cfg = foldedConfig(cityId);
  if (!cfg) return undefined;
  const hood = foldText(neighborhood);
  if (!hood || cfg.cityNames.has(hood)) return undefined;
  const padded = ` ${hood} `;
  let best: { area: string; len: number } | undefined;
  for (const { area, name } of cfg.names) {
    if (name.length > (best?.len ?? 0) && padded.includes(` ${name} `)) best = { area, len: name.length };
  }
  return best?.area;
}
