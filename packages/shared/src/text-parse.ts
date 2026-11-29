/**
 * Free-text listing parser for Hebrew (and English) apartment posts: Facebook groups,
 * WhatsApp, Telegram channels, and descriptions from structured sources.
 *
 * Pure heuristics, no network. Designed to fail soft: unknown fields stay undefined.
 */
import { CITIES, getCity, type City } from './cities';
import { NEIGHBORHOODS } from './neighborhoods';
import { normalizeQuotes, parseEntryDate } from './normalize';
import type { Amenity, AmenityMap, DealType, PropertyType } from './types';

export interface ParsedText {
  dealType?: DealType;
  propertyType?: PropertyType;
  price?: number;
  rooms?: number;
  sqm?: number;
  floor?: number;
  totalFloors?: number;
  cityId?: string;
  city?: string;
  neighborhood?: string;
  street?: string;
  houseNumber?: string;
  amenities: AmenityMap;
  entryDate?: string;
  isAgency?: boolean;
  phone?: string;
  vaadBayit?: number;
  arnona?: number;
  title?: string;
  /** Someone is offering an apartment/room (not searching, not spam). */
  isListing: boolean;
  /** Someone is searching for an apartment ("מחפשת דירת 2 חדרים…"). */
  isSeeker: boolean;
  /** 0..1, how many of the essentials (price, rooms, location, size, deal) were found. */
  confidence: number;
}

export interface ParseOptions {
  defaultDealType?: DealType;
  /** Restrict city/neighborhood detection to this city when the context already tells us. */
  cityId?: string;
  now?: Date;
}

const LETTER = '\\p{L}';
/** Up to two one-letter Hebrew prefixes: ו ב ל ה מ כ ש ("ובתל אביב", "שבמרכז"). */
const PREFIX = '(?:[ובלהמכש]{1,2})?';

function w(src: string, prefix = true): string {
  return `(?<!${LETTER})${prefix ? PREFIX : ''}(?:${src})(?!${LETTER})`;
}

function re(src: string, flags = 'iu'): RegExp {
  return new RegExp(src, flags);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Name → regex source that tolerates space/hyphen variations ("תל אביב-יפו" ~ "תל-אביב יפו"). */
function nameSource(name: string): string {
  return normalizeQuotes(name)
    .trim()
    .split(/[\s-]+/)
    .map(escapeRe)
    .join('[\\s-]+')
    .replace(/(?<!\\)"/g, '["\']{1,2}');
}

const NEGATION_BEFORE = re(`(?<!${LETTER})ו?(?:אין|ללא|בלי|לא|without|no|not)\\s+(?:[^\\s,.;:!?\\n]+\\s+)?$`);

function isNegated(text: string, index: number): boolean {
  const window = text.slice(Math.max(0, index - 24), index);
  return NEGATION_BEFORE.test(window);
}

interface AmenityRule {
  pattern: RegExp;
  /** Explicit phrases that mean "no". */
  negative?: RegExp;
  /** Context right after the match that means "not really this amenity" (e.g. street parking). */
  ignoreAfter?: RegExp;
  ignoreBefore?: RegExp;
}

const AMENITY_RULES: Record<Amenity, AmenityRule> = {
  parking: {
    pattern: re(w('חני?יה|חניות|חניון|parking')),
    ignoreAfter: /^\s*(?:ברחוב|באזור|בסביבה|בשפע|ציבורי|קלה|קל|קשה|בתשלום|כחול)/u,
    ignoreBefore: /(?:קל|קשה|אפשר)\s+(?:למצוא\s+)?$/u,
  },
  elevator: { pattern: re(w('מעלית|מעליות|elevator|lift')) },
  balcony: { pattern: re(w('מרפסת|מרפסות|מרפסת שמש|balcony|balconies|terrace')) },
  mamad: { pattern: re(w('ממ"ד|ממד|מרחב מוגן|חדר בי?טחון|safe ?room|mamad')) },
  airConditioning: { pattern: re(w('מזגן|מזגנים|מיזוג|ממוזגת|ממוזג|air[ -]?condition(?:ing|er|ed)?|a/c')) },
  furnished: {
    pattern: re(w('מרוהטת|מרוהט|ריהוט|רהיטים|furnished')),
    negative: re(w('לא מרוהטת|ללא ריהוט|ריקה מרהיטים|unfurnished')),
  },
  pets: {
    pattern: re(w('חיות מחמד|בעלי חיים|בע"ח|חיות|כלבים|כלב|חתולים|חתול|pets?|dogs?|cats?|pet[ -]friendly')),
  },
  accessible: { pattern: re(w('נגישה|נגיש|נגישות|גישה לנכים|accessible|wheelchair')) },
  storage: { pattern: re(w('מחסן|מחסנים|storage')) },
  renovated: {
    pattern: re(w('משופצת|משופץ|שופצה|שופץ|לאחר שיפוץ|אחרי שיפוץ|שיפוץ קומפלט|renovated')),
    negative: re(w('דורשת שיפוץ|לשיפוץ|טעונה שיפוץ|needs? renovation')),
  },
  garden: { pattern: re(w('גינה|גינה פרטית|חצר|דירת גן|garden|yard')) },
  solarHeater: { pattern: re(w('דוד שמש|solar')) },
  bars: { pattern: re(w('סורגים')) },
  roommates: { pattern: re(w('מתאימה לשותפים|מתאים לשותפים|לשותפים|לשותפות|roommates|flatmates')) },
};

function detectAmenities(text: string): AmenityMap {
  const out: AmenityMap = {};
  for (const [amenity, rule] of Object.entries(AMENITY_RULES) as Array<[Amenity, AmenityRule]>) {
    if (rule.negative?.test(text)) {
      out[amenity] = false;
      continue;
    }
    const g = new RegExp(rule.pattern.source, 'giu');
    let positive = false;
    let negative = false;
    for (const m of text.matchAll(g)) {
      const idx = m.index ?? 0;
      const after = text.slice(idx + m[0].length, idx + m[0].length + 20);
      const before = text.slice(Math.max(0, idx - 20), idx);
      if (rule.ignoreAfter?.test(after) || rule.ignoreBefore?.test(before)) continue;
      if (isNegated(text, idx)) negative = true;
      else positive = true;
    }
    if (positive) out[amenity] = true;
    else if (negative) out[amenity] = false;
  }
  return out;
}

const RENT_RE = re(w('להשכרה|השכרה|לשכירות|שכירות|משכיר|משכירה|משכירים|שכ"ד|for rent|to rent|rental|rent'));
const SALE_RE = re(w('למכירה|מכירה|מוכר|מוכרת|מוכרים|for sale|sale'));
const ROOM_OFFER_RE = re(
  w('חדר להשכרה|חדר בדירת שותפים|דירת שותפים|שותף|שותפה|שותפים|שותפות|מתפנה חדר|roommate|flatmate|room for rent'),
);
const SEEKER_RE = re(`^[\\s\\S]{0,60}?${w('מחפש|מחפשת|מחפשים|looking for|searching for|in search of|iso', false)}`);
/** "מחפשים שותפה…" / "looking for a roommate" = offering a room, not searching for an apartment. */
const SEEKER_OFFER_RE = re(
  `^\\s*(?:[^\\s]+\\s+)?${w('שותף|שותפה|שותפים|שותפות|דייר|דיירת|דיירים|מחליף|מחליפה|מחליפים|roommates?|flatmates?|tenants?|someone', false)}`,
);

function detectSeeker(text: string): boolean {
  const m = text.match(SEEKER_RE);
  if (!m) return false;
  const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 30);
  return !SEEKER_OFFER_RE.test(after);
}

function detectDealType(text: string): DealType | undefined {
  const rent = text.search(RENT_RE);
  const sale = text.search(SALE_RE);
  if (rent >= 0 && (sale < 0 || rent <= sale)) return 'rent';
  if (sale >= 0) return 'sale';
  if (ROOM_OFFER_RE.test(text)) return 'rent';
  return undefined;
}

const NUM_WORDS: Record<string, number> = {
  אחד: 1, אחת: 1, שני: 2, שתי: 2, שניים: 2, שתיים: 2, שלוש: 3, שלושה: 3, ארבע: 4, ארבעה: 4,
  חמש: 5, חמישה: 5, שש: 6, שישה: 6, שבע: 7, שבעה: 7, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
};

function detectRooms(text: string): number | undefined {
  const half = (s: string | undefined) => (s ? 0.5 : 0);
  let m = text.match(re(`(?<![\\d.])(\\d{1,2}(?:[.,]5)?)\\s*(וחצי)?\\s*-?\\s*${w("חדרים|חדר|חד'|חד|ח'|rooms?", false)}`));
  if (m?.[1]) return Number(m[1].replace(',', '.')) + half(m[2]);
  m = text.match(re(`${w(Object.keys(NUM_WORDS).join('|'), false)}\\s+(וחצי\\s+)?${w('חדרים|rooms', false)}`));
  if (m) {
    const word = m[0].trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    const n = NUM_WORDS[word];
    if (n) return n + half(m[1]);
  }
  if (re(w('חדר וחצי')).test(text)) return 1.5;
  m = text.match(re(`(?<![\\d.])(\\d{1,2})\\s*${w('חדרי שינה|bedrooms?|bdrm|br|bed', false)}`));
  if (m?.[1]) return Number(m[1]) + 1;
  if (re(w('דירת חדר|דירת חדר אחד|one room')).test(text)) return 1;
  if (re(w('סטודיו|studio')).test(text)) return 1;
  return undefined;
}

function detectSqm(text: string): number | undefined {
  const strong = text.match(
    re(`(?<![\\d.])(\\d{2,4}(?:\\.\\d)?)\\s*(?:${w('מ"ר|מ\'ר|מר|sqm|sq\\.? ?m|m2|square meters?|sq ft', false)}|m²)`),
  );
  if (strong?.[1]) return plausibleSqm(Number(strong[1]));
  const area = text.match(re(`${w('בשטח של|שטח|בגודל|גודל', false)}\\s*:?\\s*(?:כ-?|כ)?\\s*(\\d{2,4})`));
  if (area?.[1]) return plausibleSqm(Number(area[1]));
  for (const m of text.matchAll(re(`(?<![\\d.])(\\d{2,4})\\s*${w('מטר|מטרים|מטר רבוע|מטרים רבועים|meters?', false)}`, 'giu'))) {
    const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 8);
    if (/^\s*(?:מה|מ[א-ת]|מן|from|to|away)/u.test(after)) continue; // "100 מטר מהים" = distance
    if (m[1]) return plausibleSqm(Number(m[1]));
  }
  return undefined;
}

function plausibleSqm(n: number): number | undefined {
  return n >= 12 && n <= 2000 ? n : undefined;
}

const FLOOR_WORD_VALUES: Record<string, number> = {
  קרקע: 0, ראשונה: 1, שנייה: 2, שניה: 2, שלישית: 3, רביעית: 4, חמישית: 5, שישית: 6, שביעית: 7,
  שמינית: 8, תשיעית: 9, עשירית: 10,
};

function detectFloor(text: string): { floor?: number; totalFloors?: number; topFloor?: boolean } {
  const out: { floor?: number; totalFloors?: number; topFloor?: boolean } = {};
  const m = text.match(
    re(`${w('קומה|קומת')}\\s*:?\\s*(-?\\d{1,2}|ה?(?:${Object.keys(FLOOR_WORD_VALUES).join('|')})|ה?אחרונה|מינוס\\s*\\d)(?:\\s*(?:מתוך|\\/)\\s*(\\d{1,2}))?`),
  );
  if (m?.[1]) {
    const v = m[1].replace(/^ה(?=\p{L}{3})/u, '');
    if (/^-?\d+$/.test(v)) out.floor = Number(v);
    else if (v === 'אחרונה') out.topFloor = true;
    else if (v.startsWith('מינוס')) out.floor = -Number(v.replace(/\D/g, ''));
    else out.floor = FLOOR_WORD_VALUES[v];
    if (m[2]) out.totalFloors = Number(m[2]);
  } else {
    const en = text.match(/(?<![\d.])(\d{1,2})(?:st|nd|rd|th)?\s+floor\b|\bfloor\s*:?\s*(\d{1,2})\b/i);
    if (en) out.floor = Number(en[1] ?? en[2]);
    else if (/\bground floor\b/i.test(text)) out.floor = 0;
  }
  if (out.totalFloors === undefined) {
    const tf = text.match(re(`(?:${w('בניין|בבניין', false)}\\s*(?:של\\s*)?)(\\d{1,2})\\s*${w('קומות', false)}`));
    if (tf?.[1]) out.totalFloors = Number(tf[1]);
  }
  if (out.topFloor && out.totalFloors !== undefined) out.floor = out.totalFloors;
  return out;
}

interface PriceCandidate {
  value: number;
  score: number;
  index: number;
}

const CURRENCY_AFTER = re(`^\\s*(?:₪|ש"ח|שח|${w('שקל|שקלים|nis|ils|shekels?', false)})`);
const CURRENCY_BEFORE = /(?:₪|nis|ils)\s*$/iu;
const PRICE_WORD_BEFORE = re(`${w('מחיר|שכ"ד|שכר דירה|שכירות|price|rent|עלות|במחיר|רק|ב|מבוקש|asking', false)}\\s*:?\\s*-?\\s*$`);
const MONTHLY_AFTER = re(`^\\s*(?:₪|ש"ח|שח|שקלים?|nis|ils)?\\s*(?:ל?חודש|לח'|per month|a month|/month|monthly|p/m)`);
const NOT_PRICE_AFTER = re(
  `^\\s*(?:-?\\s*${w('מ"ר|מר|מטר|מטרים|sqm|m2|חדרים|חדר|חד\'|חד|קומה|קומות|דקות|דק\'|min|mins|minutes|שנים|שנה|years?|ימים|חודשים|ק"מ|km|%', false)}|[./]\\d)`,
);
const NOT_PRICE_BEFORE = re(
  `(?:${w('קומה|ועד|ועד בית|ארנונה|טלפון|טל|נייד|פלאפון|tel|phone|מספר|רחוב|רח\'|מתוך|כניסה|בית|גוש|חלקה', false)}\\s*:?\\s*-?\\s*|[./])$`,
);

function detectExtrasPayment(text: string, word: string): number | undefined {
  const m = text.match(re(`${w(word, false)}\\s*(?:בית)?\\s*:?\\s*(?:כ-?)?\\s*(\\d{2,4})`));
  return m?.[1] ? Number(m[1]) : undefined;
}

const PHONE_RE = /(?<!\d)(?:\+972[-\s]?|0)(5\d|[23489]|7\d)[-\s]?(\d{3})[-\s]?(\d{4})(?!\d)/g;

function detectPrice(input: string, dealType: DealType | undefined): number | undefined {
  const text = input.replace(PHONE_RE, (m) => ' '.repeat(m.length));
  const candidates: PriceCandidate[] = [];
  const numRe = /(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s*(?:k\b|K\b|אלף|אלפים|מיליון|מליון|million|mil\b|m\b))?/gu;
  for (const m of text.matchAll(numRe)) {
    const raw = m[1];
    if (!raw) continue;
    const index = m.index ?? 0;
    const end = index + m[0].length;
    let value = Number(raw.replace(/,/g, ''));
    const mult = m[2]?.trim().toLowerCase();
    if (mult) {
      if (mult === 'k' || mult.startsWith('אלף')) value *= 1000;
      else value *= 1_000_000;
    }
    const before = text.slice(Math.max(0, index - 22), index);
    const after = text.slice(end, end + 22);
    if (/^0\d/.test(raw) && !raw.includes('.')) continue; // phone fragments
    if (NOT_PRICE_AFTER.test(after) || NOT_PRICE_BEFORE.test(before)) continue;
    let score = 0;
    if (CURRENCY_AFTER.test(after) || CURRENCY_BEFORE.test(before)) score += 3;
    if (PRICE_WORD_BEFORE.test(before)) score += 2;
    if (MONTHLY_AFTER.test(after)) score += 2;
    if (mult) score += 1;
    const isYearLike = !mult && value >= 1990 && value <= 2040 && !raw.includes(',');
    if (isYearLike && score < 3) continue;
    const rentRange = value >= 900 && value <= 60_000;
    const saleRange = value >= 150_000 && value <= 80_000_000;
    const inRange = dealType === 'rent' ? rentRange : dealType === 'sale' ? saleRange : rentRange || saleRange;
    if (!inRange) continue;
    if (score === 0) {
      if (raw.replace(/\D/g, '').length < 4) continue; // bare small numbers are house numbers etc.
      score = 0.5;
    }
    candidates.push({ value, score, index });
  }
  if (!candidates.length) return undefined;
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  return candidates[0]?.value;
}

interface CityMatcher {
  regex: RegExp;
  byName: Map<string, City>;
}

const TEXT_ALIAS_STOPLIST = new Set(['ראשון', 'זכרון', 'יהוד']);

let cityMatcher: CityMatcher | undefined;
function getCityMatcher(): CityMatcher {
  if (cityMatcher) return cityMatcher;
  const byName = new Map<string, City>();
  const names: string[] = [];
  for (const c of CITIES) {
    if (c.ambiguous) continue;
    for (const n of [c.he, c.en, ...c.aliases]) {
      if (TEXT_ALIAS_STOPLIST.has(n)) continue;
      const key = normalizeQuotes(n).toLowerCase().replace(/[\s-]+/g, ' ');
      if (!byName.has(key)) {
        byName.set(key, c);
        names.push(n);
      }
    }
  }
  names.sort((a, b) => b.length - a.length);
  const regex = new RegExp(w(names.map(nameSource).join('|')), 'giu');
  cityMatcher = { regex, byName };
  return cityMatcher;
}

function detectCity(text: string): City | undefined {
  const { regex, byName } = getCityMatcher();
  regex.lastIndex = 0;
  for (const m of text.matchAll(regex)) {
    let hit = m[0].toLowerCase().replace(/[\s-]+/g, ' ');
    // Strip the optional Hebrew prefix letters we allowed in front of the name.
    for (let i = 0; i <= 2; i++) {
      const c = byName.get(hit);
      if (c) return c;
      hit = hit.slice(1);
    }
  }
  return undefined;
}

/** "ברחוב שינקין" is a street, not the Shenkin neighborhood of Givatayim. */
const STREET_GUARD = re(`${w("רחוב|רח'|שדרות|שד'")}\\s*$`);

interface HoodEntry {
  cityId: string;
  name: string;
  regex: RegExp;
}
let hoodEntries: HoodEntry[] | undefined;
function getHoodEntries(): HoodEntry[] {
  if (hoodEntries) return hoodEntries;
  hoodEntries = Object.entries(NEIGHBORHOODS)
    .flatMap(([cid, list]) => list.map((name) => ({ cityId: cid, name, regex: re(w(`(?:שכונת\\s+)?${nameSource(name)}`), 'giu') })))
    .sort((a, b) => b.name.length - a.name.length);
  return hoodEntries;
}

function detectNeighborhood(text: string, cityId: string | undefined): { neighborhood: string; cityId: string } | undefined {
  const found = new Map<string, Set<string>>();
  let first: { neighborhood: string; index: number } | undefined;
  for (const { cityId: cid, name: n, regex } of getHoodEntries()) {
    if (cityId && cid !== cityId) continue;
    regex.lastIndex = 0;
    for (const m of text.matchAll(regex)) {
      const idx = m.index ?? 0;
      if (STREET_GUARD.test(text.slice(Math.max(0, idx - 10), idx))) continue;
      if (!found.has(n)) found.set(n, new Set());
      found.get(n)?.add(cid);
      if (!first || idx < first.index) first = { neighborhood: n, index: idx };
      break;
    }
  }
  if (!first) return undefined;
  const cities = found.get(first.neighborhood);
  if (!cities) return undefined;
  if (cityId) return { neighborhood: first.neighborhood, cityId };
  if (cities.size === 1) {
    const only = [...cities][0];
    if (only && first.neighborhood !== 'מרכז העיר') return { neighborhood: first.neighborhood, cityId: only };
  }
  return undefined;
}

const STREET_KEYWORDS = re(`${w("ברחוב|רחוב|ברח'|רח'|בשד'|שד'|בשדרות|שדרות", false)}\\s+`, 'giu');
const STREET_STOPWORDS = new Set([
  'ליד', 'קרוב', 'פינת', 'באזור', 'בשכונת', 'שכונת', 'קומה', 'דירת', 'דירה', 'חדרים', 'עם', 'בקומה', 'במרכז',
  'בתל', 'מול', 'בין', 'סמוך', 'להשכרה', 'למכירה', 'מתפנה', 'שקט', 'שקטה', 'ראשי', 'מרכזי', 'צדדי', 'הכי', 'בעיר',
]);

function detectStreet(text: string): { street?: string; houseNumber?: string } {
  for (const m of text.matchAll(STREET_KEYWORDS)) {
    const rest = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 60);
    const segment = rest.split(/[,.;!?\n()]/)[0] ?? '';
    const tokens = segment.trim().split(/\s+/);
    const words: string[] = [];
    let houseNumber: string | undefined;
    for (const t of tokens) {
      if (/^\d{1,3}[א-ת]?$/.test(t)) {
        houseNumber = t;
        break;
      }
      if (!/^[\p{Script=Hebrew}"'-]+$/u.test(t) || STREET_STOPWORDS.has(t) || words.length >= 3) break;
      words.push(t);
    }
    if (words.length) return { street: words.join(' '), houseNumber };
  }
  return {};
}

function detectAgency(text: string): boolean | undefined {
  if (re(w('(?:ללא|בלי|לא|אין|without|no)\\s+(?:דמי\\s+|עמלת\\s+)?(?:תיווך|מתווכים|brokers?|agents?|realtors?|fees?)')).test(text)) {
    return false;
  }
  if (re(w('מפרטי|מבעלים|ישירות מהבעלים|ישירות מבעל הדירה|from owner|by owner|direct from owner')).test(text)) return false;
  if (re(w('תיווך|מתווך|מתווכת|משרד תיווך|דמי תיווך|עמלת תיווך|broker|realtor|agency|רימקס|re/max|אנגלו סכסון|century 21')).test(text)) {
    return true;
  }
  return undefined;
}

const MONTH_WORDS =
  'ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';
const ENTRY_KEYWORD = re(`${w('כניסה|לכניסה|פנויה|פנוי|להיכנס|זמינה|available|entry|move[- ]in')}([^\\n]{0,40})`, 'giu');
const ENTRY_IMMEDIATE = /^\s*:?\s*(?:ב?מיי?דית|מיד(?!\p{L})|immediate(?:ly)?|asap|now)/iu;
const ENTRY_FLEX = /^\s*:?\s*(?:גמיש(?:ה)?|flexible)/iu;
const ENTRY_DATE = re(
  `^\\s*:?\\s*(?:החל\\s*)?(?:ב|מ|ל|from|on|by)?\\s*-?\\s*(\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?)(?![\\d.])(?!\\s*(?:חד|חדרים|מ"ר|מטר|rooms?))`,
);
const ENTRY_MONTH = re(
  `^\\s*:?\\s*(?:החל\\s*)?(?:ב|מ|ל|from|in|on)?\\s*-?\\s*((?:אמצע|סוף|תחילת|mid|end of|early)?\\s*-?\\s*ה?(?:${MONTH_WORDS})(?![a-z])(?:\\s+\\d{1,2}(?!\\d))?)`,
);

function detectEntryDate(text: string, now: Date): string | undefined {
  for (const m of text.matchAll(ENTRY_KEYWORD)) {
    const win = m[1] ?? '';
    if (ENTRY_IMMEDIATE.test(win)) return 'immediate';
    if (ENTRY_FLEX.test(win)) return 'flexible';
    const d = win.match(ENTRY_DATE) ?? win.match(ENTRY_MONTH);
    if (d?.[1]) {
      const parsed = parseEntryDate(d[1], now);
      if (parsed) return parsed;
    }
  }
  if (re(w('מיידית|מידית|immediately|immediate')).test(text)) return 'immediate';
  return undefined;
}

function detectPhone(text: string): string | undefined {
  const m = new RegExp(PHONE_RE.source).exec(text);
  if (!m) return undefined;
  return `0${m[1]}${m[2]}${m[3]}`;
}

function detectPropertyType(text: string, rooms: number | undefined): PropertyType | undefined {
  if (re(w('פנטהאוז|פנטהאוס|penthouse')).test(text)) return 'penthouse';
  if (re(w('דופלקס|duplex|טריפלקס')).test(text)) return 'duplex';
  if (re(w('דירת גן|garden apartment')).test(text)) return 'garden_apartment';
  if (re(w('יחידת דיור|יח"ד|יחידה|granny flat')).test(text)) return 'unit';
  if (re(w('קוטג\'|קוטג|בית פרטי|וילה|דו משפחתי|דו-משפחתי|house|villa|cottage')).test(text)) return 'house';
  if (re(w('חדר להשכרה|חדר בדירת שותפים|room for rent|room in')).test(text)) return 'room';
  if (re(w('סטודיו|studio')).test(text)) return 'studio';
  if (rooms !== undefined) return 'apartment';
  if (re(w('דירה|דירת|apartment|flat')).test(text)) return 'apartment';
  return undefined;
}

function titleOf(original: string): string | undefined {
  const line = original
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.replace(/[^\p{L}\p{N}]/gu, '').length >= 3);
  if (!line) return undefined;
  return line.length > 90 ? `${line.slice(0, 87).trimEnd()}…` : line;
}

export function parseListingText(input: string, opts: ParseOptions = {}): ParsedText {
  const now = opts.now ?? new Date();
  const text = normalizeQuotes(input).replace(/ /g, ' ').replace(/[‎‏‪-‮]/g, '');

  const isSeeker = detectSeeker(text);
  const roomOffer = ROOM_OFFER_RE.test(text);
  let dealType = detectDealType(text);

  let price = detectPrice(text, dealType ?? opts.defaultDealType);
  if (!dealType && price !== undefined) dealType = price < 100_000 ? 'rent' : 'sale';
  dealType ??= opts.defaultDealType;
  if (price !== undefined && dealType === 'rent' && price > 60_000) price = undefined;

  const rooms = detectRooms(text);
  const sqm = detectSqm(text);
  const floorInfo = detectFloor(text);

  let city = opts.cityId ? getCity(opts.cityId) : detectCity(text);
  const hood = detectNeighborhood(text, city?.id);
  if (!city && hood) city = getCity(hood.cityId);

  const { street, houseNumber } = detectStreet(text);
  const amenities = detectAmenities(text);
  let propertyType = detectPropertyType(text, rooms);
  if (roomOffer && propertyType !== 'unit' && /שותפ|roommate|flatmate/iu.test(text)) propertyType = 'room';

  const essentials = [price, rooms, city ?? hood ?? street, sqm, dealType].filter((v) => v !== undefined).length;
  const isListing =
    !isSeeker && (price !== undefined || rooms !== undefined) && (dealType !== undefined || city !== undefined || sqm !== undefined || street !== undefined);

  return {
    dealType,
    propertyType,
    price,
    rooms,
    sqm,
    floor: floorInfo.floor,
    totalFloors: floorInfo.totalFloors,
    cityId: city?.id,
    city: city?.he,
    neighborhood: hood?.neighborhood,
    street,
    houseNumber,
    amenities,
    entryDate: detectEntryDate(text, now),
    isAgency: detectAgency(text),
    phone: detectPhone(text),
    vaadBayit: detectExtrasPayment(text, 'ועד בית|ועד'),
    arnona: detectExtrasPayment(text, 'ארנונה'),
    title: titleOf(input),
    isListing,
    isSeeker,
    confidence: Math.round((essentials / 5) * 100) / 100,
  };
}
