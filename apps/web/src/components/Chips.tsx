import type { Amenity, BadgeKind, DeckCard, Reason } from '@find-dira/shared';
import { AMENITY_ICONS, AMENITY_LABELS, BADGE_KEYS, PROPERTY_LABELS } from '../i18n';
import { useApp } from '../state';

export function Badges({ card }: { card: DeckCard }) {
  const { t } = useApp();
  if (!card.badges.length) return null;
  return (
    <div className="badges">
      {card.badges.map((b: BadgeKind) => (
        <span key={b} className={`badge badge-${b}`}>
          {b === 'priceDrop' && card.priceDropPct ? `↓ ${card.priceDropPct}%` : t(BADGE_KEYS[b])}
        </span>
      ))}
    </div>
  );
}

export function reasonText(r: Reason, t: (k: string, p?: Record<string, string | number>) => string, lang: 'he' | 'en'): string {
  let value = r.value;
  if ((r.key === 'mustHave' || r.key === 'tasteAmenity') && typeof value === 'string') {
    value = AMENITY_LABELS[lang][value as Amenity] ?? value;
  }
  if (r.key === 'tasteType' && typeof value === 'string') {
    value = PROPERTY_LABELS[lang][value as keyof (typeof PROPERTY_LABELS)['he']] ?? value;
  }
  return t(`reason.${r.key}`, { v: value ?? '' });
}

export function Reasons({ reasons, max = 3 }: { reasons: Reason[]; max?: number }) {
  const { t, lang } = useApp();
  if (!reasons.length) return null;
  return (
    <div className="reasons">
      {reasons.slice(0, max).map((r) => (
        <span key={`${r.key}-${r.value ?? ''}`} className="reason">
          ✨ {reasonText(r, t, lang)}
        </span>
      ))}
    </div>
  );
}

export function AmenityChips({ amenities, onlyKnown = true }: { amenities: Partial<Record<Amenity, boolean>>; onlyKnown?: boolean }) {
  const { lang } = useApp();
  const keys = (Object.keys(AMENITY_ICONS) as Amenity[]).filter((a) => !onlyKnown || amenities[a] !== undefined);
  keys.sort((a, b) => Number(amenities[b] === true) - Number(amenities[a] === true));
  return (
    <div className="amenities">
      {keys.map((a) => (
        <span key={a} className={`amenity ${amenities[a] === true ? 'yes' : amenities[a] === false ? 'no' : 'unknown'}`}>
          <span aria-hidden="true">{AMENITY_ICONS[a]}</span> {AMENITY_LABELS[lang][a]}
        </span>
      ))}
    </div>
  );
}
