import { useEffect, useState } from 'react';
import { Copy, LogOut, Share2, Users } from 'lucide-react';
import type { LikedItem } from '@find-dira/shared';
import { api, ApiError } from '../api';
import { copyText } from '../clipboard';
import { DetailsSheet } from '../components/DetailsSheet';
import { useApp } from '../state';
import { LikedRow } from './Likes';

export function Partner() {
  const { t, me, setMe, toast } = useApp();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [matches, setMatches] = useState<LikedItem[]>([]);
  const [open, setOpen] = useState<LikedItem | null>(null);
  const household = me?.household;

  useEffect(() => {
    if (household) api.matches().then(setMatches).catch(() => undefined);
  }, [household]);

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      toast(err instanceof ApiError && err.code === 'unknown_code' ? t('partner.badCode') : t('error.generic'), 'error');
    }
  };

  const share = async () => {
    if (!household) return;
    const text = t('partner.inviteText', { code: household.code });
    const url = `${location.origin}/partner?code=${household.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'FindDira', text, url });
      else {
        await copyText(`${text}\n${url}`);
        toast(t('partner.copied'));
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') toast(t('error.generic'), 'error'); // AbortError = share sheet closed
    }
  };

  useEffect(() => {
    const fromLink = new URLSearchParams(location.search).get('code');
    if (fromLink && !household) setCode(fromLink);
  }, [household]);

  if (!household) {
    return (
      <div className="page">
        <div className="page-head">
          <h1>{t('partner.title')}</h1>
        </div>
        <div className="hero-card">
          <Users size={36} />
          <p>{t('partner.intro')}</p>
        </div>
        <section className="panel">
          <h3>{t('partner.create')}</h3>
          <div className="inline-form">
            <input className="input" value={name} placeholder={t('partner.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-primary" onClick={() => run(async () => setMe(await api.createHousehold(name.trim() || 'הבית שלנו')))}>
              {t('partner.create')}
            </button>
          </div>
        </section>
        <section className="panel">
          <h3>{t('partner.join')}</h3>
          <div className="inline-form">
            <input
              className="input code-input"
              value={code}
              placeholder={t('partner.codePlaceholder')}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              dir="ltr"
            />
            <button className="btn btn-primary" disabled={code.trim().length < 4} onClick={() => run(async () => setMe(await api.joinHousehold(code)))}>
              {t('partner.join')}
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{household.name}</h1>
      </div>
      <section className="panel">
        <div className="code-box">
          <div>
            <div className="muted small">{t('partner.code')}</div>
            <div className="code" dir="ltr" data-testid="household-code">
              {household.code}
            </div>
          </div>
          <div className="code-actions">
            <button
              className="icon-btn"
              onClick={() => copyText(household.code).then(() => toast(t('partner.copied')), () => toast(t('error.generic'), 'error'))}
              aria-label="copy"
            >
              <Copy size={18} />
            </button>
            <button className="btn btn-primary" onClick={share}>
              <Share2 size={16} /> {t('partner.share')}
            </button>
          </div>
        </div>
        <div className="members">
          <span className="muted small">{t('partner.members')}:</span>
          {household.members.map((m) => (
            <span key={m.id} className="member">
              {m.name}
            </span>
          ))}
        </div>
      </section>
      <h3 className="section-title">
        {t('partner.matches')} ({matches.length})
      </h3>
      {matches.length === 0 ? (
        <p className="muted pad">{t('partner.noMatches')}</p>
      ) : (
        <div className="liked-list">
          {matches.map((m) => (
            <LikedRow key={m.groupId} item={m} onOpen={() => setOpen(m)} />
          ))}
        </div>
      )}
      <button className="btn btn-ghost danger" onClick={() => run(async () => setMe(await api.leaveHousehold()))}>
        <LogOut size={16} /> {t('partner.leave')}
      </button>
      {open && <DetailsSheet card={open.card} onClose={() => setOpen(null)} />}
    </div>
  );
}
