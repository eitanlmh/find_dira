import { useEffect, useRef, useState } from 'react';
import type { DeckCard } from '@find-dira/shared';
import { api, ApiError } from '../api';
import { AmenityChips } from '../components/Chips';
import { Photo } from '../components/Photo';
import { factsLine, formatPrice, listingPlace, listingTitle } from '../format';
import { useApp } from '../state';

export function AddListing() {
  const { t, lang, toast } = useApp();
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ card: DeckCard; duplicate: boolean } | null>(null);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [result]);

  // PWA share target (/share?title=&text=&url=) and the bookmarklet land here.
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const shared = [p.get('title'), p.get('text')].filter(Boolean).join('\n').trim();
    if (shared) setText(shared);
    const u = p.get('url');
    if (u) setUrl(u);
  }, []);

  const submit = async () => {
    if (text.trim().length < 10) {
      toast(t('add.needText'), 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api.importListing(text, url);
      setResult(res);
      toast(t('add.added'));
      setText('');
      setUrl('');
    } catch (err) {
      toast(err instanceof ApiError && err.code === 'text_required' ? t('add.needText') : t('error.generic'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const l = result?.card.listing;
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('add.title')}</h1>
      </div>
      <p className="muted">{t('add.help')}</p>
      <label className="field">
        <span>{t('add.text')}</span>
        <textarea
          className="input"
          rows={8}
          dir="auto"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="להשכרה בפלורנטין! דירת 3 חדרים, 70 מ״ר, קומה 2, מרפסת, 6,800 ₪…"
          data-testid="import-text"
        />
      </label>
      <label className="field">
        <span>{t('add.url')}</span>
        <input className="input" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.facebook.com/groups/…" />
      </label>
      <button className="btn btn-primary wide" disabled={busy} onClick={submit}>
        {t('add.submit')}
      </button>

      {l && (
        <section className="panel preview" data-testid="import-result" ref={resultRef}>
          <h3>{t('add.preview')}</h3>
          {result?.duplicate && <div className="muted small">{t('add.duplicate')}</div>}
          <div className="preview-row">
            <Photo src={l.images[0]} className="liked-thumb" />
            <div>
              <strong>{formatPrice(l.price, lang)}</strong>
              <div>{listingTitle(l, lang)}</div>
              <div className="muted small">{listingPlace(l, lang)}</div>
              <div className="muted small">{factsLine(l, lang).join(' · ')}</div>
            </div>
          </div>
          <AmenityChips amenities={l.amenities} />
        </section>
      )}
    </div>
  );
}
