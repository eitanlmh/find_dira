import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeckCard, SwipeAction } from '@find-dira/shared';
import { api } from '../api';
import { ActionBar } from '../components/ActionBar';
import { DetailsSheet } from '../components/DetailsSheet';
import { MatchModal } from '../components/MatchModal';
import { SwipeCard } from '../components/SwipeCard';
import { useApp } from '../state';

const PAGE = 20;

export function Discover() {
  const { t, toast, navigate, deckVersion } = useApp();
  const [cards, setCards] = useState<DeckCard[]>([]);
  const [remaining, setRemaining] = useState(0);
  const [collecting, setCollecting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fling, setFling] = useState<SwipeAction | null>(null);
  const [details, setDetails] = useState<DeckCard | null>(null);
  const [match, setMatch] = useState<{ card: DeckCard; names: string[] } | null>(null);
  const [swiped, setSwiped] = useState(0);
  const fetching = useRef(false);
  const cardsRef = useRef<DeckCard[]>([]);
  cardsRef.current = cards;

  const load = useCallback(
    async (reset: boolean) => {
      if (fetching.current) return;
      fetching.current = true;
      try {
        const exclude = reset ? [] : cardsRef.current.map((c) => c.groupId);
        const res = await api.deck(PAGE, exclude);
        setCards((prev) => {
          const base = reset ? [] : prev;
          const known = new Set(base.map((c) => c.groupId));
          return [...base, ...res.cards.filter((c) => !known.has(c.groupId))];
        });
        setRemaining(res.remaining);
        setCollecting(res.collecting);
      } catch {
        toast(t('error.offline'), 'error');
      } finally {
        fetching.current = false;
        setLoading(false);
      }
    },
    [t, toast],
  );

  useEffect(() => {
    setLoading(true);
    void load(true);
  }, [deckVersion, load]);

  // First launch / new city: sources are still collecting, so check back by ourselves.
  useEffect(() => {
    if (loading || cards.length || !collecting) return;
    const id = window.setTimeout(() => void load(true), 8000);
    return () => window.clearTimeout(id);
  }, [loading, cards.length, collecting, load]);

  // Keep the queue topped up.
  useEffect(() => {
    if (!loading && cards.length < 5 && remaining > cards.length) void load(false);
  }, [cards.length, remaining, loading, load]);

  const onSwiped = useCallback(
    (action: SwipeAction) => {
      const card = cardsRef.current[0];
      setFling(null);
      if (!card) return;
      setCards((cs) => cs.slice(1));
      setRemaining((r) => Math.max(0, r - 1));
      setSwiped((n) => n + 1);
      api
        .swipe(card.groupId, action)
        .then((res) => {
          if (res.match) setMatch({ card, names: res.match.with });
        })
        .catch(() => {
          toast(t('error.generic'), 'error');
          setCards((cs) => [card, ...cs]);
        });
    },
    [t, toast],
  );

  const undo = useCallback(async () => {
    try {
      const res = await api.undo();
      const card = res.card;
      if (card) {
        setCards((cs) => [card, ...cs.filter((c) => c.groupId !== card.groupId)]);
        setRemaining((r) => r + 1);
        setSwiped((n) => Math.max(0, n - 1));
      }
    } catch {
      toast(t('error.generic'), 'error');
    }
  }, [t, toast]);

  const swipeTop = useCallback((a: SwipeAction) => {
    if (cardsRef.current.length) setFling(a);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (details || match) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') swipeTop('like');
      else if (e.key === 'ArrowLeft') swipeTop('pass');
      else if (e.key === 'ArrowUp') swipeTop('superlike');
      else if (e.key === 'Backspace' || e.key === 'z') void undo();
      else if ((e.key === 'Enter' || e.key === ' ') && cardsRef.current[0]) setDetails(cardsRef.current[0]);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [details, match, swipeTop, undo]);

  const refreshSources = async () => {
    try {
      const sources = await api.sources();
      await Promise.all(sources.filter((s) => s.enabled && s.health !== 'running').map((s) => api.runSource(s.id).catch(() => undefined)));
      navigate('sources');
    } catch {
      toast(t('error.generic'), 'error');
    }
  };

  const top = cards[0];
  return (
    <div className="discover">
      <div className="stack" data-testid="stack">
        {loading && !cards.length ? (
          <div className="card-slot">
            <div className="card skeleton">
              <div className="skeleton-photo" />
              <div className="card-info">
                <div className="sk-line w40" />
                <div className="sk-line w70" />
                <div className="sk-line w55" />
              </div>
              <div className="skeleton-label">{t('deck.loading')}</div>
            </div>
          </div>
        ) : !cards.length && collecting ? (
          <div className="empty" data-testid="collecting">
            <div className="empty-art spin" aria-hidden="true">
              🔎
            </div>
            <h2>{t('deck.collectingTitle')}</h2>
            <p>{t('deck.collectingBody')}</p>
            <button className="btn btn-ghost" onClick={() => navigate('sources')}>
              {t('settings.sources')}
            </button>
          </div>
        ) : !cards.length ? (
          <div className="empty" data-testid="empty-deck">
            <div className="empty-art" aria-hidden="true">
              🏡
            </div>
            <h2>{t('deck.emptyTitle')}</h2>
            <p>{t('deck.emptyBody')}</p>
            <div className="empty-actions">
              <button className="btn btn-primary" onClick={() => navigate('settings')}>
                {t('deck.widen')}
              </button>
              <button className="btn btn-ghost" onClick={refreshSources}>
                {t('deck.refresh')}
              </button>
              <button className="btn btn-ghost" onClick={() => navigate('add')}>
                {t('deck.add')}
              </button>
            </div>
          </div>
        ) : (
          cards
            .slice(0, 3)
            .map((c, i) => (
              <SwipeCard key={c.groupId} card={c} depth={i} fling={i === 0 ? fling : null} onSwiped={onSwiped} onOpen={() => setDetails(c)} />
            ))
        )}
      </div>
      {cards.length > 0 && <div className="deck-count">{t('deck.left', { n: Math.max(remaining - 1, 0) })}</div>}
      <ActionBar
        disabled={!top}
        canUndo={swiped > 0}
        onUndo={undo}
        onPass={() => swipeTop('pass')}
        onSuper={() => swipeTop('superlike')}
        onLike={() => swipeTop('like')}
        onInfo={() => top && setDetails(top)}
      />
      {details && (
        <DetailsSheet
          card={details}
          onClose={() => setDetails(null)}
          onAction={
            details.groupId === top?.groupId
              ? (a) => {
                  setDetails(null);
                  window.setTimeout(() => swipeTop(a), 120);
                }
              : undefined
          }
        />
      )}
      {match && (
        <MatchModal
          card={match.card}
          names={match.names}
          onClose={() => setMatch(null)}
          onView={() => {
            setDetails(match.card);
            setMatch(null);
          }}
        />
      )}
    </div>
  );
}
