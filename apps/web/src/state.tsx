import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Me } from '@find-dira/shared';
import { detectLang, translate, type Key, type Lang } from './i18n';

export type Route = 'discover' | 'likes' | 'partner' | 'settings' | 'sources' | 'add';

const PATHS: Record<Route, string> = {
  discover: '/',
  likes: '/likes',
  partner: '/partner',
  settings: '/settings',
  sources: '/sources',
  add: '/add',
};

export function routeFromPath(path: string): Route {
  if (path.startsWith('/share')) return 'add';
  const hit = (Object.entries(PATHS) as Array<[Route, string]>).find(([, p]) => p !== '/' && path.startsWith(p));
  return hit ? hit[0] : 'discover';
}

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

interface AppState {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: Key | string, params?: Record<string, string | number>) => string;
  me: Me | null;
  setMe: (me: Me | null) => void;
  route: Route;
  navigate: (r: Route, search?: string) => void;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  /** Bumped when filters change so the deck reloads. */
  deckVersion: number;
  bumpDeck: () => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectLang);
  const [me, setMe] = useState<Me | null>(null);
  const [route, setRoute] = useState<Route>(() => routeFromPath(location.pathname));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [deckVersion, setDeckVersion] = useState(0);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const onPop = () => setRoute(routeFromPath(location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem('fd.lang', l);
    } catch {
      /* ignore */
    }
  }, []);

  const navigate = useCallback((r: Route, search = '') => {
    const url = PATHS[r] + search;
    if (location.pathname + location.search !== url) history.pushState(null, '', url);
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts, { id, text, kind }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 3200);
  }, []);

  const value = useMemo<AppState>(
    () => ({
      lang,
      setLang,
      t: (key, params) => translate(lang, key, params),
      me,
      setMe,
      route,
      navigate,
      toasts,
      toast,
      deckVersion,
      bumpDeck: () => setDeckVersion((v) => v + 1),
    }),
    [lang, setLang, me, route, navigate, toasts, toast, deckVersion],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}
