import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import type { SourceInfo } from '@find-dira/shared';
import { api, currentToken } from '../api';
import { copyText } from '../clipboard';
import { formatNumber, relativeTime } from '../format';
import { HEALTH_LABELS } from '../i18n';
import { useApp } from '../state';

function Channels({ source, onSaved }: { source: SourceInfo; onSaved: (s: SourceInfo) => void }) {
  const { t, toast } = useApp();
  const channels = (source.config?.channels as string[] | undefined) ?? [];
  const [input, setInput] = useState('');
  const save = async (next: string[]) => {
    try {
      onSaved(await api.updateSource(source.id, { config: { channels: next } }));
    } catch {
      toast(t('error.generic'), 'error');
    }
  };
  const add = () => {
    const v = input.trim().replace(/^@/, '');
    if (v && !channels.includes(v)) void save([...channels, v]);
    setInput('');
  };
  return (
    <div className="channels">
      <div className="muted small">{t('sources.channelsHelp')}</div>
      <div className="inline-form">
        <input
          className="input"
          dir="ltr"
          value={input}
          placeholder="channel_name:tel-aviv"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e: KeyboardEvent) => e.key === 'Enter' && add()}
        />
        <button className="btn btn-ghost" onClick={add}>
          {t('sources.addChannel')}
        </button>
      </div>
      <div className="chips">
        {channels.map((c) => (
          <button key={c} className="chip on" dir="ltr" onClick={() => save(channels.filter((x) => x !== c))}>
            @{c} ✕
          </button>
        ))}
      </div>
    </div>
  );
}

function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const { t, toast } = useApp();
  return (
    <div className="copy-field">
      <span className="muted small">{label}</span>
      <code dir="ltr">{secret ? `${value.slice(0, 6)}…${value.slice(-4)}` : value}</code>
      <button
        className="btn btn-ghost small-btn"
        onClick={() => copyText(value).then(() => toast(t('fb.copied')), () => toast(t('error.generic'), 'error'))}
      >
        {t('fb.copy')}
      </button>
    </div>
  );
}

function FacebookSetup() {
  const { t } = useApp();
  const key = currentToken() ?? '';
  return (
    <div className="channels" data-testid="facebook-setup">
      <ol className="steps">
        <li>{t('fb.step1')}</li>
        <li>
          {t('fb.step2')}
          <CopyField label={t('fb.address')} value={location.origin} />
          <CopyField label={t('fb.key')} value={key} secret />
        </li>
        <li>
          {t('fb.step3')}{' '}
          <a href="https://www.facebook.com/groups/feed/" target="_blank" rel="noreferrer">
            {t('fb.openFeed')} <ExternalLink size={13} />
          </a>
        </li>
      </ol>
      <div className="muted small">{t('fb.note')}</div>
    </div>
  );
}

function DoritConnect({ source, onChanged }: { source: SourceInfo; onChanged: (s: SourceInfo) => void }) {
  const { t, lang, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const cfg = (source.config ?? {}) as { connected?: boolean; connectedAt?: string; renewUrl?: string };
  const connect = async () => {
    setBusy(true);
    try {
      const res = await api.connectDorit();
      if (res.authorizeUrl) {
        toast(t('dorit.connecting'));
        window.location.assign(res.authorizeUrl);
        return;
      }
      toast(t('dorit.connectedToast'));
    } catch {
      toast(t('error.generic'), 'error');
    }
    setBusy(false);
  };
  return (
    <div className="channels" data-testid="dorit-connect">
      {cfg.connected ? (
        <div className="inline-form dorit-row">
          <span className="dorit-ok">
            ✓ {t('dorit.connected')}
            {cfg.connectedAt && <span className="muted small"> · {t('dorit.connectedSince', { v: relativeTime(cfg.connectedAt, lang) })}</span>}
          </span>
          <button
            className="btn btn-ghost small-btn"
            onClick={async () => {
              try {
                onChanged(await api.disconnectDorit());
              } catch {
                toast(t('error.generic'), 'error');
              }
            }}
          >
            {t('dorit.disconnect')}
          </button>
        </div>
      ) : (
        <>
          <div className="muted small">{t('dorit.help')}</div>
          <button className="btn btn-primary" disabled={busy} onClick={connect}>
            {t('dorit.connect')}
          </button>
        </>
      )}
      {cfg.renewUrl && (
        <a className="pill-link" href={cfg.renewUrl} target="_blank" rel="noreferrer">
          {t('dorit.renew')} <ExternalLink size={14} />
        </a>
      )}
    </div>
  );
}

export function Sources() {
  const { t, lang, toast } = useApp();
  const [sources, setSources] = useState<SourceInfo[] | null>(null);

  const load = useCallback(() => {
    api
      .sources()
      .then(setSources)
      .catch(() => toast(t('error.offline'), 'error'));
  }, [t, toast]);

  useEffect(() => {
    load();
  }, [load]);

  // Coming back from Dorit's approval page: /sources?dorit=connected|error&reason=…
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const status = p.get('dorit');
    if (!status) return;
    if (status === 'connected') toast(t('dorit.connectedToast'));
    else toast(t('dorit.errorToast', { v: p.get('reason') ?? '' }), 'error');
    history.replaceState(null, '', '/sources');
  }, [t, toast]);

  // Poll while something is running.
  useEffect(() => {
    if (!sources?.some((s) => s.health === 'running')) return;
    const id = window.setInterval(load, 3000);
    return () => window.clearInterval(id);
  }, [sources, load]);

  const replace = (s: SourceInfo) => setSources((list) => list?.map((x) => (x.id === s.id ? s : x)) ?? null);

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('sources.title')}</h1>
      </div>
      <p className="muted small">{t('settings.about')}</p>
      {!sources ? (
        <div className="muted center pad">{t('deck.loading')}</div>
      ) : (
        sources.map((s) => (
          <section key={s.id} className="panel source" data-testid={`source-${s.id}`}>
            <div className="source-head">
              <div>
                <div className="source-name">
                  <a href={s.homepage} target="_blank" rel="noreferrer">
                    {s.name} <ExternalLink size={13} />
                  </a>
                  {s.experimental && <span className="mini-badge">{t('sources.experimental')}</span>}
                </div>
                <div className="muted small">{t(`source.desc.${s.id}`) === `source.desc.${s.id}` ? s.description : t(`source.desc.${s.id}`)}</div>
              </div>
              <label className="toggle" aria-label={s.name}>
                <input
                  type="checkbox"
                  checked={s.enabled}
                  onChange={async (e) => {
                    try {
                      replace(await api.updateSource(s.id, { enabled: e.target.checked }));
                    } catch {
                      toast(t('error.generic'), 'error');
                    }
                  }}
                />
                <span />
              </label>
            </div>
            <div className="source-status">
              <span className={`health health-${s.health}`}>{HEALTH_LABELS[lang][s.health]}</span>
              <span className="muted small">{t('sources.active', { n: formatNumber(s.activeListings, lang) })}</span>
              <span className="muted small">{s.lastRunAt ? t('sources.lastRun', { v: relativeTime(s.lastRunAt, lang) }) : t('sources.never')}</span>
              {s.lastFound !== undefined && <span className="muted small">{t('sources.found', { f: s.lastFound, n: s.lastNew ?? 0 })}</span>}
              {s.nextRunAt && s.health !== 'running' && <span className="muted small">{t('sources.next', { v: relativeTime(s.nextRunAt, lang) })}</span>}
            </div>
            {s.message && (
              <div className="source-message" dir="auto">
                {s.message}
              </div>
            )}
            {s.id === 'telegram' && <Channels source={s} onSaved={replace} />}
            {s.id === 'dorit' && <DoritConnect source={s} onChanged={replace} />}
            {s.id === 'facebook' && <FacebookSetup />}
            {!s.passive && (
            <button
              className="btn btn-ghost small-btn"
              disabled={!s.enabled || s.health === 'running'}
              onClick={async () => {
                try {
                  replace(await api.runSource(s.id));
                  window.setTimeout(load, 1500);
                } catch {
                  toast(t('error.generic'), 'error');
                }
              }}
            >
              <Play size={14} /> {t('sources.run')}
            </button>
            )}
          </section>
        ))
      )}
    </div>
  );
}
