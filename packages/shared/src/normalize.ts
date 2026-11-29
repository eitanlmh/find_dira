/**
 * Hebrew-aware normalization helpers shared by the source adapters, the free-text
 * parser and the dedup logic.
 */

const NIQQUD = /[֑-ׇ]/g;

/** Unify Hebrew geresh/gershayim and typographic quotes to ASCII ' and ". */
export function normalizeQuotes(s: string): string {
  return s
    .replace(/[״“”„«»]/g, '"')
    .replace(/[׳‘’‚`´]/g, "'")
    .replace(/''/g, '"');
}

/**
 * Fold text for fuzzy equality: strip niqqud, punctuation and quotes, collapse the
 * optional doubling of yod/vav (קריית/קרית, תקווה/תקוה), lowercase Latin letters.
 */
export function foldText(s: string): string {
  return normalizeQuotes(s)
    .replace(NIQQUD, '')
    .toLowerCase()
    .replace(/יי/g, 'י')
    .replace(/וו/g, 'ו')
    .replace(/["'`.,:;()[\]{}\-_/\\|!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parse the first number in a string ("₪ 6,900" → 6900, "4.0 חדרים" → 4). */
export function toNumber(input: unknown): number | undefined {
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined;
  if (typeof input !== 'string') return undefined;
  const m = input.replace(/[\s ]/g, '').match(/-?\d[\d,]*(?:\.\d+)?/);
  if (!m) return undefined;
  const n = Number(m[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

export function toPositiveNumber(input: unknown): number | undefined {
  const n = toNumber(input);
  return n !== undefined && n > 0 ? n : undefined;
}

/** Rooms are counted in halves in Israel (2.5, 3.5). Accepts "3,5" too. */
export function parseRooms(input: unknown): number | undefined {
  if (typeof input === 'number') return input > 0 && input < 30 ? Math.round(input * 2) / 2 : undefined;
  if (typeof input !== 'string') return undefined;
  const s = input.replace(/(\d),5/g, '$1.5');
  const n = toNumber(s);
  return n !== undefined && n > 0 && n < 30 ? Math.round(n * 2) / 2 : undefined;
}

const FLOOR_WORDS: Array<[RegExp, number]> = [
  [/קרקע|ground/i, 0],
  [/מרתף|basement/i, -1],
  [/ראשונה|first/i, 1],
  [/שני?יה|second/i, 2],
  [/שלישית|third/i, 3],
  [/רביעית|fourth/i, 4],
  [/חמישית|fifth/i, 5],
  [/שישית|sixth/i, 6],
  [/שביעית/, 7],
  [/שמינית/, 8],
  [/תשיעית/, 9],
  [/עשירית/, 10],
];

/** "2 מתוך 7" / "קומה 3/5" / "קרקע" / "-1" → { floor, totalFloors }. */
export function parseFloor(input: unknown): { floor?: number; totalFloors?: number } {
  if (typeof input === 'number') return Number.isFinite(input) ? { floor: Math.trunc(input) } : {};
  if (typeof input !== 'string' || !input.trim()) return {};
  const s = input.trim();
  const out: { floor?: number; totalFloors?: number } = {};
  const of = s.match(/(-?\d+)\s*(?:מתוך|\/|out of|of)\s*(\d+)/i);
  if (of?.[1] && of[2]) {
    out.floor = Number(of[1]);
    out.totalFloors = Number(of[2]);
    return out;
  }
  const num = s.match(/-?\d+/);
  if (num) {
    out.floor = Number(num[0]);
    return out;
  }
  for (const [re, n] of FLOOR_WORDS) {
    if (re.test(s)) {
      out.floor = n;
      break;
    }
  }
  return out;
}

const STREET_PREFIX = /^(?:רחוב|רח|שדרות|שד|דרך|סמטת|סמ|כיכר|ככר|מעלה|שביל)\s+/;
const STREET_SUFFIX_EN = /\b(?:st|street|ave|avenue|blvd|boulevard|rd|road|ln|lane)\b/g;

/** Normalize a street name so "רח' דיזנגוף" and "Dizengoff St." style variants compare equal per language. */
export function normalizeStreet(s?: string | null): string | undefined {
  if (!s) return undefined;
  const t = foldText(s).replace(STREET_PREFIX, '').replace(STREET_SUFFIX_EN, '').replace(/\s+/g, ' ').trim();
  return t || undefined;
}

export function normalizeHouseNumber(s?: string | number | null): string | undefined {
  if (s === undefined || s === null) return undefined;
  const m = String(s).match(/\d+\s*[א-ת]?/);
  return m ? m[0].replace(/\s+/g, '') : undefined;
}

const MS_MINUTE = 60_000;
const MS_HOUR = 60 * MS_MINUTE;
const MS_DAY = 24 * MS_HOUR;

/** "לפני 3 שעות", "עודכן לפני: 1 ימים", "2 days ago" → ISO timestamp. */
export function parseRelativeTime(input: string, now: Date = new Date()): string | undefined {
  const s = input.replace(/\s+/g, ' ');
  const m = s.match(/(\d+)\s*(דקות|דקה|דק'|שעות|שעה|ימים|יום|שבועות|שבוע|חודשים|חודש|minutes?|mins?|hours?|days?|weeks?|months?)/i);
  if (m?.[1] && m[2]) {
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    let ms = MS_DAY;
    if (/^(דק|min)/.test(unit)) ms = MS_MINUTE;
    else if (/^(שע|hour)/.test(unit)) ms = MS_HOUR;
    else if (/^(שבוע|week)/.test(unit)) ms = 7 * MS_DAY;
    else if (/^(חודש|month)/.test(unit)) ms = 30 * MS_DAY;
    return new Date(now.getTime() - n * ms).toISOString();
  }
  if (/אתמול|yesterday/i.test(s)) return new Date(now.getTime() - MS_DAY).toISOString();
  if (/היום|today|הרגע|just now/i.test(s)) return now.toISOString();
  return undefined;
}

const HEBREW_MONTHS: Array<[RegExp, number]> = [
  [/ינואר|january|jan\b/i, 1],
  [/פברואר|february|feb\b/i, 2],
  [/מרץ|מרס|march|mar\b/i, 3],
  [/אפריל|april|apr\b/i, 4],
  [/מאי|may\b/i, 5],
  [/יוני|june|jun\b/i, 6],
  [/יולי|july|jul\b/i, 7],
  [/אוגוסט|august|aug\b/i, 8],
  [/ספטמבר|september|sept?\b/i, 9],
  [/אוקטובר|october|oct\b/i, 10],
  [/נובמבר|november|nov\b/i, 11],
  [/דצמבר|december|dec\b/i, 12],
];

function isoDate(y: number, m: number, d: number): string | undefined {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return dt.toISOString().slice(0, 10);
}

/** Next occurrence (today or later) of day/month when the year is not given. */
function nextOccurrence(day: number, month: number, now: Date): string | undefined {
  const y = now.getUTCFullYear();
  const candidate = isoDate(y, month, day);
  if (!candidate) return undefined;
  const today = now.toISOString().slice(0, 10);
  // Allow dates up to ~2 weeks in the past to stay in the current year ("entry 15.11" seen on 20.11).
  const twoWeeksAgo = new Date(now.getTime() - 14 * MS_DAY).toISOString().slice(0, 10);
  if (candidate >= twoWeeksAgo || candidate >= today) return candidate;
  return isoDate(y + 1, month, day);
}

/**
 * Entry date: "מיידית" → "immediate", "גמיש" → "flexible", "01/12/2026" | "1.12" | "בדצמבר" → ISO date.
 * Day-first (Israeli) date order.
 */
export function parseEntryDate(input: string, now: Date = new Date()): string | undefined {
  const s = normalizeQuotes(input).trim();
  if (!s) return undefined;
  if (/מיי?די|(?<!\p{L})מיד(?!\p{L})|immediate|asap|כבר עכשיו/iu.test(s)) return 'immediate';
  if (/גמיש|flexible/i.test(s)) return 'flexible';
  const full = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (full?.[1] && full[2] && full[3]) {
    let y = Number(full[3]);
    if (y < 100) y += 2000;
    return isoDate(y, Number(full[2]), Number(full[1]));
  }
  const dm = s.match(/(\d{1,2})[./](\d{1,2})(?![./\d])/);
  if (dm?.[1] && dm[2]) {
    const d = Number(dm[1]);
    const m = Number(dm[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return nextOccurrence(d, m, now);
  }
  for (const [re, month] of HEBREW_MONTHS) {
    if (re.test(s)) {
      const explicitDay = Number(s.match(/(?<!\d)(\d{1,2})(?!\d)/)?.[1] ?? 0);
      const day =
        explicitDay >= 1 && explicitDay <= 31 ? explicitDay : /אמצע|mid/i.test(s) ? 15 : /סוף|end of/i.test(s) ? 28 : 1;
      return nextOccurrence(day, month, now);
    }
  }
  return undefined;
}

/** Strip HTML tags/entities that sometimes leak into scraped text, keep line breaks. */
export function cleanText(s?: string | null): string | undefined {
  if (!s) return undefined;
  const t = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t || undefined;
}
