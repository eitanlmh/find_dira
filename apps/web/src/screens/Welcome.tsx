import { useEffect, useState } from 'react';
import { DEFAULT_FILTERS, type SearchFilters } from '@find-dira/shared';
import { api, ApiError, setToken } from '../api';
import { FiltersForm } from '../components/FiltersForm';
import { Logo } from '../components/Logo';
import { useApp } from '../state';

export function Welcome() {
  const { t, me, setMe, lang, setLang, toast } = useApp();
  const [name, setName] = useState(me?.name && me.name !== 'אני' ? me.name : '');
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [filters, setFilters] = useState<SearchFilters>(me?.filters ?? DEFAULT_FILTERS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me) api.config().then((c) => setNeedsPassword(c.passwordRequired)).catch(() => undefined);
  }, [me]);

  const start = async () => {
    if (!filters.cityIds.length) return;
    setBusy(true);
    try {
      if (!me) {
        const s = await api.createSession(name.trim() || (lang === 'he' ? 'אני' : 'Me'), password || undefined);
        setToken(s.token);
      }
      setMe(await api.updateMe({ filters, onboarded: true, ...(name.trim() ? { name: name.trim() } : {}) }));
    } catch (err) {
      toast(err instanceof ApiError && err.code === 'wrong_password' ? t('error.password') : t('error.generic'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="welcome">
      <div className="welcome-lang">
        <button className={lang === 'he' ? 'on' : ''} onClick={() => setLang('he')}>
          עב
        </button>
        <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>
          EN
        </button>
      </div>
      <div className="welcome-hero">
        <Logo size={64} />
        <h1>{t('welcome.title')}</h1>
        <p>{t('welcome.body')}</p>
      </div>
      <section className="panel">
        <label className="field">
          <span>{t('welcome.name')}</span>
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} data-testid="welcome-name" />
        </label>
        {needsPassword && !me && (
          <label className="field">
            <span>{t('welcome.password')}</span>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
          </label>
        )}
        <FiltersForm value={filters} onChange={setFilters} compact />
      </section>
      <div className="save-bar show">
        <button className="btn btn-primary wide" onClick={start} disabled={busy || !filters.cityIds.length} data-testid="welcome-start">
          {t('welcome.start')} →
        </button>
      </div>
    </div>
  );
}
