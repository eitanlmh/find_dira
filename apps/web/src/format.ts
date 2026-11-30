import { getCity, type Listing, type SourceId } from '@find-dira/shared';
import { PROPERTY_LABELS, translate, type Lang } from './i18n';

export const SOURCE_NAMES: Record<SourceId, string> = {
  yad2: 'Yad2',
  madlan: 'Madlan',
  onmap: 'OnMap',
  komo: 'Komo',
  homeless: 'Homeless',
  telegram: 'Telegram',
  dorit: 'Dorit',
  facebook: 'Facebook',
  manual: 'Manual',
  demo: 'Demo',
};

export function formatPrice(n: number | undefined, lang: Lang): string {
  if (n === undefined) return '—';
  return new Intl.NumberFormat(lang === 'he' ? 'he-IL' : 'en-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(n);
}

export function formatNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === 'he' ? 'he-IL' : 'en-US').format(n);
}

export function cityName(l: Pick<Listing, 'cityId' | 'city'>, lang: Lang): string | undefined {
  const c = getCity(l.cityId);
  if (c) return lang === 'he' ? c.he : c.en;
  return l.city;
}

/** Card title: "Dizengoff 100" or the neighborhood/city when there is no street. */
export function listingTitle(l: Listing, lang: Lang): string {
  if (l.street) return [l.street, l.houseNumber].filter(Boolean).join(' ');
  if (l.neighborhood) return l.neighborhood;
  if (l.propertyType) return PROPERTY_LABELS[lang][l.propertyType];
  return cityName(l, lang) ?? '';
}

export function listingPlace(l: Listing, lang: Lang): string {
  const parts = l.street ? [l.neighborhood, cityName(l, lang)] : [cityName(l, lang)];
  return parts.filter(Boolean).join(', ');
}

export function factsLine(l: Listing, lang: Lang): string[] {
  const out: string[] = [];
  if (l.rooms !== undefined) out.push(translate(lang, 'rooms', { n: l.rooms }));
  if (l.sqm !== undefined) out.push(translate(lang, 'sqm', { n: Math.round(l.sqm) }));
  if (l.floor !== undefined) {
    // Negative numbers render as "1-" in RTL text, and "basement" reads better anyway.
    if (l.floor < 0) out.push(translate(lang, 'basementFloor'));
    else {
      const n = l.floor === 0 ? translate(lang, 'groundFloor') : l.floor;
      out.push(l.totalFloors ? translate(lang, 'floorOf', { n, t: l.totalFloors }) : translate(lang, 'floor', { n }));
    }
  }
  return out;
}

export function relativeTime(iso: string | undefined, lang: Lang): string {
  if (!iso) return '';
  const diff = Date.parse(iso) - Date.now();
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(lang === 'he' ? 'he' : 'en', { numeric: 'auto' });
  if (abs < 60_000) return translate(lang, 'time.justNow');
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute');
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour');
  return rtf.format(Math.round(diff / 86_400_000), 'day');
}

export function entryLabel(entry: string | undefined, lang: Lang): string | undefined {
  if (!entry) return undefined;
  if (entry === 'immediate') return translate(lang, 'entry.immediate');
  if (entry === 'flexible') return translate(lang, 'entry.flexible');
  const d = new Date(entry);
  return Number.isNaN(d.getTime()) ? entry : d.toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short' });
}

export function isHttpUrl(u: string | undefined): u is string {
  return !!u && /^https?:\/\//.test(u);
}
