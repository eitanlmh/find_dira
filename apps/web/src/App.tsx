import { useEffect, useState } from 'react';
import { Heart, Layers, Plus, Settings as SettingsIcon, SlidersHorizontal, Users } from 'lucide-react';
import { api, hasToken, setUnauthorizedHandler } from './api';
import { Logo } from './components/Logo';
import { AddListing } from './screens/AddListing';
import { Discover } from './screens/Discover';
import { Likes } from './screens/Likes';
import { Partner } from './screens/Partner';
import { Settings } from './screens/Settings';
import { Sources } from './screens/Sources';
import { Welcome } from './screens/Welcome';
import { useApp, type Route } from './state';

const TABS: Array<{ route: Route; icon: typeof Heart; key: string }> = [
  { route: 'discover', icon: Layers, key: 'nav.discover' },
  { route: 'likes', icon: Heart, key: 'nav.likes' },
  { route: 'partner', icon: Users, key: 'nav.partner' },
  { route: 'settings', icon: SettingsIcon, key: 'nav.settings' },
];

function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={`toast toast-${x.kind}`}>
          {x.text}
        </div>
      ))}
    </div>
  );
}

export function App() {
  const { me, setMe, route, navigate, t } = useApp();
  const [booting, setBooting] = useState(hasToken());

  useEffect(() => {
    setUnauthorizedHandler(() => setMe(null));
    if (!hasToken()) return;
    api
      .me()
      .then(setMe)
      .catch(() => undefined)
      .finally(() => setBooting(false));
  }, [setMe]);

  if (booting) {
    return (
      <div className="splash">
        <Logo size={72} />
      </div>
    );
  }

  if (!me || !me.onboarded) {
    return (
      <>
        <Welcome />
        <Toasts />
      </>
    );
  }

  const screen = {
    discover: <Discover />,
    likes: <Likes />,
    partner: <Partner />,
    settings: <Settings />,
    sources: <Sources />,
    add: <AddListing />,
  }[route];

  const activeTab = route === 'sources' || route === 'add' ? 'settings' : route;
  return (
    <div className={`shell route-${route}`}>
      <header className="topbar">
        <button className="brand" onClick={() => navigate('discover')} aria-label="FindDira">
          <Logo size={30} />
          <span className="brand-name">FindDira</span>
        </button>
        <div className="topbar-actions">
          <button className="icon-btn" onClick={() => navigate('add')} aria-label={t('deck.add')} title={t('deck.add')}>
            <Plus size={20} />
          </button>
          <button className="icon-btn" onClick={() => navigate('settings')} aria-label={t('settings.filters')} title={t('settings.filters')}>
            <SlidersHorizontal size={19} />
          </button>
        </div>
      </header>
      <main className="main">{screen}</main>
      <nav className="tabbar">
        {TABS.map(({ route: r, icon: Icon, key }) => (
          <button key={r} className={`tab${activeTab === r ? ' on' : ''}`} onClick={() => navigate(r)} data-testid={`tab-${r}`}>
            <Icon size={22} strokeWidth={activeTab === r ? 2.6 : 2} fill={r === 'likes' && activeTab === r ? 'currentColor' : 'none'} />
            <span>{t(key)}</span>
          </button>
        ))}
      </nav>
      <Toasts />
    </div>
  );
}
