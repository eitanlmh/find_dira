import type { DeckCard } from '@find-dira/shared';
import { formatPrice, listingTitle } from '../format';
import { useApp } from '../state';
import { Photo } from './Photo';

export function MatchModal({ card, names, onClose, onView }: { card: DeckCard; names: string[]; onClose: () => void; onView: () => void }) {
  const { t, lang } = useApp();
  return (
    <div className="match-backdrop" role="dialog" aria-modal="true" data-testid="match">
      <div className="match">
        <div className="match-hearts" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.25}s` }}>
              ♥
            </span>
          ))}
        </div>
        <h2 className="match-title">{t('match.title')}</h2>
        <p className="match-body">{t('match.body', { names: names.join(lang === 'he' ? ' ו' : ' & ') })}</p>
        <div className="match-photo">
          <Photo src={card.listing.images[0]} />
          <div className="match-caption">
            <strong>{formatPrice(card.listing.price, lang)}</strong> · {listingTitle(card.listing, lang)}
          </div>
        </div>
        <button className="btn btn-primary" onClick={onView}>
          {t('match.view')}
        </button>
        <button className="btn btn-ghost light" onClick={onClose}>
          {t('match.keep')}
        </button>
      </div>
    </div>
  );
}
