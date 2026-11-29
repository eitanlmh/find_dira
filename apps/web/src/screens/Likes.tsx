import { useEffect, useMemo, useState } from 'react';
import { LIKE_STATUSES, type LikedItem, type LikeStatus } from '@find-dira/shared';
import { api } from '../api';
import { DetailsSheet } from '../components/DetailsSheet';
import { Photo } from '../components/Photo';
import { factsLine, formatPrice, listingPlace, listingTitle } from '../format';
import { STATUS_KEYS } from '../i18n';
import { useApp } from '../state';

type Filter = 'all' | 'super' | LikeStatus;

export function LikedRow({ item, onOpen }: { item: LikedItem; onOpen: () => void }) {
  const { t, lang } = useApp();
  const l = item.card.listing;
  return (
    <button className={`liked-row${l.active ? '' : ' inactive'}`} onClick={onOpen} data-testid="liked-row">
      <Photo src={l.images[0]} className="liked-thumb" />
      <div className="liked-main">
        <div className="liked-top">
          <strong>{formatPrice(l.price, lang)}</strong>
          {item.action === 'superlike' && <span className="mini-badge super">★</span>}
          {item.isMatch && <span className="mini-badge match">♥ {t('likes.match')}</span>}
        </div>
        <div className="liked-title">{listingTitle(l, lang)}</div>
        <div className="muted small">{listingPlace(l, lang)}</div>
        <div className="muted small">{factsLine(l, lang).join(' · ')}</div>
        <div className="liked-meta">
          <span className={`status-pill status-${item.status}`}>{t(STATUS_KEYS[item.status])}</span>
          {!l.active && <span className="muted small">{t('likes.gone')}</span>}
          {!item.isMatch && item.likedBy.length > 0 && <span className="muted small">❤ {t('likes.likedBy', { names: item.likedBy.join(', ') })}</span>}
        </div>
      </div>
    </button>
  );
}

export function Likes() {
  const { t, toast } = useApp();
  const [items, setItems] = useState<LikedItem[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<LikedItem | null>(null);

  useEffect(() => {
    api
      .likes()
      .then(setItems)
      .catch(() => {
        setItems([]);
        toast(t('error.offline'), 'error');
      });
  }, [t, toast]);

  const shown = useMemo(() => {
    if (!items) return [];
    if (filter === 'all') return items;
    if (filter === 'super') return items.filter((i) => i.action === 'superlike');
    return items.filter((i) => i.status === filter);
  }, [items, filter]);

  const patch = (groupId: string, p: Partial<LikedItem>) => {
    setItems((list) => list?.map((i) => (i.groupId === groupId ? { ...i, ...p } : i)) ?? null);
    setOpen((o) => (o && o.groupId === groupId ? { ...o, ...p } : o));
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('likes.title')}</h1>
      </div>
      <div className="chips scroll-x">
        {(['all', 'super', ...LIKE_STATUSES] as Filter[]).map((f) => (
          <button key={f} className={`chip${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>
            {f === 'all' ? t('likes.all') : f === 'super' ? `★ ${t('likes.super')}` : t(STATUS_KEYS[f])}
            {items && f === 'all' ? ` (${items.length})` : ''}
          </button>
        ))}
      </div>
      {items === null ? (
        <div className="muted center pad">{t('deck.loading')}</div>
      ) : shown.length === 0 ? (
        <div className="empty small-empty">
          <div className="empty-art" aria-hidden="true">
            💛
          </div>
          <p>{t('likes.empty')}</p>
        </div>
      ) : (
        <div className="liked-list">
          {shown.map((item) => (
            <LikedRow key={item.groupId} item={item} onOpen={() => setOpen(item)} />
          ))}
        </div>
      )}
      {open && (
        <DetailsSheet
          card={open.card}
          onClose={() => setOpen(null)}
          liked={{
            status: open.status,
            note: open.note,
            likedBy: open.likedBy,
            onStatus: (status) => {
              patch(open.groupId, { status });
              api.updateLike(open.groupId, { status }).catch(() => toast(t('error.generic'), 'error'));
            },
            onNote: (note) => {
              patch(open.groupId, { note });
              api.updateLike(open.groupId, { note }).catch(() => toast(t('error.generic'), 'error'));
            },
            onRemove: () => {
              const id = open.groupId;
              setOpen(null);
              setItems((list) => list?.filter((i) => i.groupId !== id) ?? null);
              api.removeLike(id).catch(() => toast(t('error.generic'), 'error'));
            },
          }}
        />
      )}
    </div>
  );
}
