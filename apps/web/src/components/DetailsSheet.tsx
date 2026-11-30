import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Heart, MapPin, Navigation, Phone, Trash2, X } from 'lucide-react';
import { LIKE_STATUSES, type DeckCard, type LikeStatus, type SwipeAction } from '@find-dira/shared';
import {
  cityName,
  entryLabel,
  factsLine,
  formatNumber,
  formatPrice,
  isHttpUrl,
  listingPlace,
  listingTitle,
  relativeTime,
  SOURCE_NAMES,
} from '../format';
import { PROPERTY_LABELS, STATUS_KEYS } from '../i18n';
import { useApp } from '../state';
import { AmenityChips, Badges, Reasons } from './Chips';
import { MiniMap } from './MiniMap';
import { Photo } from './Photo';

interface LikedProps {
  status: LikeStatus;
  note: string;
  likedBy: string[];
  onStatus: (s: LikeStatus) => void;
  onNote: (n: string) => void;
  onRemove: () => void;
}

interface Props {
  card: DeckCard;
  onClose: () => void;
  /** Deck mode: swipe from the sheet. */
  onAction?: (a: SwipeAction) => void;
  /** Likes mode: manage status and notes. */
  liked?: LikedProps;
}

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const w = 240;
  const h = 48;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const d = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - 6 - ((p - min) / span) * (h - 12)}`).join(' ');
  return (
    <svg className="sparkline" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function DetailsSheet({ card, onClose, onAction, liked }: Props) {
  const { t, lang } = useApp();
  const l = card.listing;
  const [note, setNote] = useState(liked?.note ?? '');
  const [expanded, setExpanded] = useState(false);
  const [photo, setPhoto] = useState(0);
  const gallery = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('sheet-open');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('sheet-open');
    };
  }, [onClose]);

  const address = [l.street && `${l.street} ${l.houseNumber ?? ''}`.trim(), l.neighborhood, cityName(l, lang)].filter(Boolean).join(', ');
  const mapsUrl =
    l.lat !== undefined && l.lng !== undefined
      ? `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  const wazeUrl =
    l.lat !== undefined && l.lng !== undefined
      ? `https://waze.com/ul?ll=${l.lat},${l.lng}&navigate=yes`
      : `https://waze.com/ul?q=${encodeURIComponent(address)}&navigate=yes`;
  const history = l.priceHistory.map((p) => p.price);
  const priceBefore = typeof l.extra?.priceBefore === 'number' ? l.extra.priceBefore : undefined;
  const sparkPoints = history.length > 1 ? history : priceBefore && l.price ? [priceBefore, l.price] : [];
  const phone = typeof l.extra?.phone === 'string' ? l.extra.phone : undefined;
  const vaad = typeof l.extra?.vaadBayit === 'number' ? l.extra.vaadBayit : undefined;
  const arnona = typeof l.extra?.arnona === 'number' ? l.extra.arnona : undefined;
  const yesNo = (v: boolean | undefined) => (v === undefined ? t('details.unknown') : v ? t('details.yes') : t('details.no'));
  const facts: Array<[string, string]> = [];
  for (const f of factsLine(l, lang)) facts.push(['', f]);
  const entry = entryLabel(l.entryDate, lang);
  if (entry) facts.push([t('details.entry'), entry]);
  if (l.propertyType) facts.push([t('details.type'), PROPERTY_LABELS[lang][l.propertyType]]);
  facts.push([t('details.broker'), yesNo(l.isAgency)]);
  if (vaad) facts.push([t('details.vaad'), formatPrice(vaad, lang)]);
  if (arnona) facts.push([t('details.arnona'), formatPrice(arnona, lang)]);

  const onScroll = () => {
    const g = gallery.current;
    if (!g) return;
    setPhoto(Math.round(Math.abs(g.scrollLeft) / g.clientWidth));
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" role="dialog" aria-modal="true" aria-label={listingTitle(l, lang)} onClick={(e) => e.stopPropagation()} data-testid="details">
        <button className="sheet-close" onClick={onClose} aria-label={t('details.close')}>
          <X size={22} />
        </button>
        <div className="gallery" ref={gallery} onScroll={onScroll} dir="ltr">
          {(l.images.length ? l.images : [undefined]).map((src, i) => (
            <Photo key={`${src}-${i}`} src={src} className="gallery-photo" />
          ))}
        </div>
        {l.images.length > 1 && (
          <div className="gallery-dots" dir="ltr">
            {l.images.slice(0, 12).map((_, i) => (
              <span key={i} className={i === photo ? 'on' : ''} />
            ))}
          </div>
        )}
        {card.location && (
          <div className="sheet-map">
            <MiniMap location={card.location} href={mapsUrl} label={t('details.openMap')} approximateLabel={t('details.approxLocation')} />
          </div>
        )}

        <div className="sheet-body">
          <Badges card={card} />
          <div className="sheet-price">
            {formatPrice(l.price, lang)}
            {l.dealType === 'rent' && l.price !== undefined && <span className="per">{t('perMonth')}</span>}
          </div>
          {card.pricePerSqm && (
            <div className="sheet-ppsqm">
              {t('details.priceSqm', { v: formatNumber(card.pricePerSqm, lang) })}
              {card.areaMedianPpsqm && <span className="muted"> · {t('details.vsArea', { v: formatNumber(card.areaMedianPpsqm, lang) })}</span>}
            </div>
          )}
          <h2 className="sheet-title">{listingTitle(l, lang)}</h2>
          <div className="sheet-place">
            <MapPin size={15} /> {listingPlace(l, lang)}
          </div>
          {liked?.likedBy.length ? <div className="liked-by">❤ {t('likes.likedBy', { names: liked.likedBy.join(', ') })}</div> : null}
          <Reasons reasons={card.reasons} max={4} />

          <section>
            <h3>{t('details.facts')}</h3>
            <div className="facts-grid">
              {facts.map(([k, v], i) => (
                <div key={i} className="fact">
                  {k && <span className="fact-k">{k}</span>}
                  <span className="fact-v">{v}</span>
                </div>
              ))}
            </div>
          </section>

          {Object.keys(l.amenities).length > 0 && (
            <section>
              <h3>{t('details.amenities')}</h3>
              <AmenityChips amenities={l.amenities} />
            </section>
          )}

          {l.description && (
            <section>
              <h3>{t('details.description')}</h3>
              <p className={`description${expanded ? ' expanded' : ''}`} onClick={() => setExpanded(true)} dir="auto">
                {l.description}
              </p>
            </section>
          )}

          {sparkPoints.length > 1 && (
            <section>
              <h3>{t('details.history')}</h3>
              <div className="history">
                <Sparkline points={sparkPoints} />
                <span className="muted">
                  {formatPrice(sparkPoints[0], lang)} → {formatPrice(sparkPoints[sparkPoints.length - 1], lang)}
                </span>
              </div>
            </section>
          )}

          <section>
            <h3>{t('details.location')}</h3>
            <div className="link-row">
              <a className="pill-link" href={mapsUrl} target="_blank" rel="noreferrer">
                <MapPin size={16} /> {t('details.maps')}
              </a>
              <a className="pill-link" href={wazeUrl} target="_blank" rel="noreferrer">
                <Navigation size={16} /> {t('details.waze')}
              </a>
              {phone && (
                <a className="pill-link" href={`tel:${phone}`}>
                  <Phone size={16} /> {phone}
                </a>
              )}
            </div>
          </section>

          <section>
            <h3>{t('details.sources')}</h3>
            <div className="source-list">
              {card.sources.map((s) =>
                isHttpUrl(s.url) ? (
                  <a key={s.id} className="source-link" href={s.url} target="_blank" rel="noreferrer">
                    <span>{t('details.open', { s: SOURCE_NAMES[s.source] })}</span>
                    {s.price !== undefined && <span className="muted">{formatPrice(s.price, lang)}</span>}
                    <ExternalLink size={15} />
                  </a>
                ) : (
                  <span key={s.id} className="source-link">
                    {SOURCE_NAMES[s.source]}
                    {s.price !== undefined && <span className="muted">{formatPrice(s.price, lang)}</span>}
                  </span>
                ),
              )}
            </div>
            <div className="muted small">{t('details.firstSeen', { v: relativeTime(l.firstSeenAt, lang) })}</div>
          </section>

          {liked && (
            <section>
              <h3>{t('details.status')}</h3>
              <div className="status-row">
                {LIKE_STATUSES.map((s) => (
                  <button key={s} className={`chip${liked.status === s ? ' on' : ''}`} onClick={() => liked.onStatus(s)}>
                    {t(STATUS_KEYS[s])}
                  </button>
                ))}
              </div>
              <label className="field">
                <span>{t('details.note')}</span>
                <textarea
                  value={note}
                  rows={3}
                  placeholder={t('details.notePlaceholder')}
                  onChange={(e) => setNote(e.target.value)}
                  onBlur={() => note !== liked.note && liked.onNote(note)}
                />
              </label>
              <button className="btn btn-ghost danger" onClick={liked.onRemove}>
                <Trash2 size={16} /> {t('details.remove')}
              </button>
            </section>
          )}
        </div>

        {onAction && (
          <div className="sheet-actions" dir="ltr">
            <button className="act act-lg act-pass" onClick={() => onAction('pass')} aria-label={t('action.pass')}>
              <X size={30} strokeWidth={3} />
            </button>
            <button className="act act-lg act-like" onClick={() => onAction('like')} aria-label={t('action.like')}>
              <Heart size={28} strokeWidth={2.6} fill="currentColor" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
