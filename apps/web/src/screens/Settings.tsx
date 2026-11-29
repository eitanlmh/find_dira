import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, PlusCircle, Radar } from 'lucide-react';
import type { SearchFilters } from '@find-dira/shared';
import { api } from '../api';
import { FiltersForm } from '../components/FiltersForm';
import { useApp } from '../state';

export function Settings() {
  const { t, me, setMe, lang, setLang, toast, navigate, bumpDeck } = useApp();
  const [filters, setFilters] = useState<SearchFilters | null>(me?.filters ?? null);
  const [name, setName] = useState(me?.name ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (me) setFilters(me.filters);
  }, [me]);

  const dirty = useMemo(
    () => !!me && (JSON.stringify(filters) !== JSON.stringify(me.filters) || name.trim() !== me.name),
    [filters, name, me],
  );

  const save = async () => {
    if (!filters) return;
    setSaving(true);
    try {
      const updated = await api.updateMe({ filters, name: name.trim() || undefined });
      setMe(updated);
      bumpDeck();
      toast(t('settings.saved'));
      navigate('discover');
    } catch {
      toast(t('error.generic'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const bookmarkletRef = useRef<HTMLAnchorElement>(null);
  const bookmarklet = `javascript:(()=>{const s=String(getSelection()).trim()||document.title;window.open('${location.origin}/share?text='+encodeURIComponent(s)+'&url='+encodeURIComponent(location.href),'_blank')})()`;
  const Chevron = lang === 'he' ? ChevronLeft : ChevronRight;
  // React blocks javascript: hrefs, so set it on the DOM node directly (it's our own static code).
  useEffect(() => {
    bookmarkletRef.current?.setAttribute('href', bookmarklet);
  }, [bookmarklet]);

  if (!filters) return null;
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('settings.title')}</h1>
      </div>

      <button className="nav-row" onClick={() => navigate('sources')}>
        <Radar size={20} /> <span>{t('settings.sources')}</span> <Chevron size={18} className="push" />
      </button>
      <button className="nav-row" onClick={() => navigate('add')}>
        <PlusCircle size={20} /> <span>{t('settings.add')}</span> <Chevron size={18} className="push" />
      </button>

      <section className="panel">
        <h3>{t('settings.filters')}</h3>
        <FiltersForm value={filters} onChange={setFilters} />
      </section>

      <section className="panel">
        <label className="field">
          <span>{t('settings.name')}</span>
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="field">
          <span>{t('settings.language')}</span>
          <div className="segmented">
            <button className={lang === 'he' ? 'on' : ''} onClick={() => setLang('he')}>
              עברית
            </button>
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>
              English
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <h3>{t('settings.bookmarklet')}</h3>
        <p className="muted small">{t('settings.bookmarkletHelp')}</p>
        <a className="btn btn-ghost bookmarklet" ref={bookmarkletRef} onClick={(e) => e.preventDefault()}>
          ➕ FindDira
        </a>
      </section>

      <p className="muted small pad">{t('settings.about')}</p>

      <div className={`save-bar${dirty ? ' show' : ''}`}>
        <button className="btn btn-primary wide" disabled={!dirty || saving || !filters.cityIds.length} onClick={save}>
          {t('settings.save')}
        </button>
      </div>
    </div>
  );
}
