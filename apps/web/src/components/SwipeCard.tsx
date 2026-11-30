import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { DeckCard, SwipeAction } from '@find-dira/shared';
import { factsLine, formatPrice, listingPlace, listingTitle, SOURCE_NAMES } from '../format';
import { useApp } from '../state';
import { Badges, Reasons } from './Chips';
import { Photo } from './Photo';

const THRESHOLD_X = 105;
const THRESHOLD_Y = 120;
const FLICK_VELOCITY = 0.55; // px/ms

interface Props {
  card: DeckCard;
  /** 0 = top of the stack. */
  depth: number;
  /** A swipe requested by the buttons/keyboard for the top card. */
  fling: SwipeAction | null;
  onSwiped: (action: SwipeAction) => void;
  onOpen: () => void;
}

interface Drag {
  id: number;
  x0: number;
  y0: number;
  t0: number;
  dx: number;
  dy: number;
  moved: boolean;
}

export function SwipeCard({ card, depth, fling, onSwiped, onOpen }: Props) {
  const { t, lang } = useApp();
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const leaving = useRef(false);
  const [photo, setPhoto] = useState(0);
  const l = card.listing;
  const images = l.images.length ? l.images : [undefined];

  const setPos = (dx: number, dy: number, animate: boolean) => {
    const node = el.current;
    if (!node) return;
    node.style.transition = animate ? 'transform 0.32s cubic-bezier(.2,.8,.25,1)' : 'none';
    node.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${dx * 0.055}deg)`;
    node.style.setProperty('--dx', String(dx));
    node.style.setProperty('--dy', String(dy));
  };

  const flyOut = (action: SwipeAction) => {
    if (leaving.current) return;
    leaving.current = true;
    const w = window.innerWidth;
    const d = drag.current;
    const dx = action === 'like' ? w * 1.3 : action === 'pass' ? -w * 1.3 : (d?.dx ?? 0);
    const dy = action === 'superlike' ? -window.innerHeight * 1.1 : (d?.dy ?? 0) + 60;
    setPos(dx, dy, true); // the exit offset also drives the matching stamp to full opacity
    window.setTimeout(() => onSwiped(action), 260);
  };

  useEffect(() => {
    if (fling && depth === 0) flyOut(fling);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fling, depth]);

  // Preload the rest of the gallery once the card reaches the top.
  useEffect(() => {
    if (depth !== 0) return;
    for (const src of l.images.slice(1, 4)) {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = src;
    }
  }, [depth, l.images]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (depth !== 0 || leaving.current || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), dx: 0, dy: 0, moved: false };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dx = e.clientX - d.x0;
    d.dy = e.clientY - d.y0;
    if (Math.abs(d.dx) > 6 || Math.abs(d.dy) > 6) d.moved = true;
    if (d.moved) setPos(d.dx, d.dy, false);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      drag.current = null;
      const rect = e.currentTarget.getBoundingClientRect();
      if (e.clientY - rect.top > rect.height * 0.6) {
        onOpen();
        return;
      }
      if (images.length > 1) {
        // Photo order follows the reading direction: in Hebrew the bars run right-to-left,
        // so tapping the left side shows the next photo (as in RTL story viewers).
        const right = e.clientX - rect.left > rect.width / 2;
        const next = document.documentElement.dir === 'rtl' ? !right : right;
        setPhoto((p) => (next ? Math.min(images.length - 1, p + 1) : Math.max(0, p - 1)));
      }
      return;
    }
    const dt = Math.max(1, performance.now() - d.t0);
    const vx = d.dx / dt;
    const vy = d.dy / dt;
    if (d.dx > THRESHOLD_X || (vx > FLICK_VELOCITY && d.dx > 30)) flyOut('like');
    else if (d.dx < -THRESHOLD_X || (vx < -FLICK_VELOCITY && d.dx < -30)) flyOut('pass');
    else if (d.dy < -THRESHOLD_Y || (vy < -FLICK_VELOCITY && d.dy < -40)) flyOut('superlike');
    else setPos(0, 0, true);
    drag.current = null;
  };

  const onPointerCancel = () => {
    drag.current = null;
    if (!leaving.current) setPos(0, 0, true);
  };

  const facts = factsLine(l, lang);
  return (
    <div
      className="card-slot"
      style={{ zIndex: 10 - depth, transform: `translateY(${depth * 12}px) scale(${1 - depth * 0.045})`, opacity: depth > 2 ? 0 : 1 }}
      aria-hidden={depth !== 0}
    >
      <div
        ref={el}
        className={`card${depth === 0 ? ' card-top' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        data-testid={depth === 0 ? 'top-card' : undefined}
        data-group={card.groupId}
      >
        <Photo src={images[Math.min(photo, images.length - 1)]} alt={listingTitle(l, lang)} />
        {images.length > 1 && (
          <div className="photo-bars" aria-hidden="true">
            {images.slice(0, 12).map((_, i) => (
              <span key={i} className={i === photo ? 'on' : ''} />
            ))}
          </div>
        )}
        <div className="stamp stamp-like">{t('stamp.like')}</div>
        <div className="stamp stamp-pass">{t('stamp.pass')}</div>
        <div className="stamp stamp-super">{t('stamp.super')}</div>
        <div className="card-info">
          <Badges card={card} />
          <div className="card-price">
            {formatPrice(l.price, lang)}
            {l.dealType === 'rent' && l.price !== undefined && <span className="per">{t('perMonth')}</span>}
          </div>
          <div className="card-title">{listingTitle(l, lang)}</div>
          <div className="card-place">{listingPlace(l, lang)}</div>
          {facts.length > 0 && <div className="card-facts">{facts.join(' · ')}</div>}
          <Reasons reasons={card.reasons} max={2} />
          <div className="card-sources">
            {card.sources.map((s) => SOURCE_NAMES[s.source]).filter((v, i, a) => a.indexOf(v) === i).join(' · ')}
          </div>
          <button className="card-info-btn" onClick={onOpen} aria-label={t('action.details')}>
            i
          </button>
        </div>
      </div>
    </div>
  );
}
