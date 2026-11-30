import type {
  DeckCard,
  LikedItem,
  LikeStatus,
  Me,
  SearchFilters,
  SourceInfo,
  Stats,
  SwipeAction,
} from '@find-dira/shared';

const TOKEN_KEY = 'fd.token';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode: the session lasts for this tab only */
  }
  memoryToken = token;
}

let memoryToken: string | null = getToken();

export function hasToken(): boolean {
  return !!memoryToken;
}

/** The session key, shown on the Sources page so the browser extension can send posts. */
export function currentToken(): string | null {
  return memoryToken;
}

let onUnauthorized: () => void = () => undefined;
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(memoryToken ? { authorization: `Bearer ${memoryToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'offline');
  }
  if (res.status === 401 && !path.startsWith('/api/session')) {
    setToken(null);
    onUnauthorized();
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error');
  return data;
}

export const api = {
  config: () => request<{ passwordRequired: boolean; version: string }>('GET', '/api/config'),
  createSession: (name: string, password?: string) =>
    request<{ token: string; me: Me }>('POST', '/api/session', { name, password }),
  me: () => request<Me>('GET', '/api/me'),
  updateMe: (patch: { name?: string; filters?: SearchFilters; onboarded?: boolean }) => request<Me>('PATCH', '/api/me', patch),
  stats: () => request<Stats>('GET', '/api/stats'),
  deck: (limit: number, exclude: string[]) =>
    request<{ cards: DeckCard[]; remaining: number; collecting: boolean }>(
      'GET',
      `/api/deck?limit=${limit}${exclude.length ? `&exclude=${encodeURIComponent(exclude.join(','))}` : ''}`,
    ),
  swipe: (groupId: string, action: SwipeAction) =>
    request<{ ok: true; match: { groupId: string; with: string[] } | null }>('POST', '/api/swipes', { groupId, action }),
  undo: () => request<{ card: DeckCard | null; action?: SwipeAction }>('POST', '/api/swipes/undo'),
  listing: (groupId: string) => request<DeckCard>('GET', `/api/listings/${encodeURIComponent(groupId)}`),
  likes: () => request<LikedItem[]>('GET', '/api/likes'),
  matches: () => request<LikedItem[]>('GET', '/api/matches'),
  updateLike: (groupId: string, patch: { status?: LikeStatus; note?: string }) =>
    request<{ ok: true }>('PATCH', `/api/likes/${encodeURIComponent(groupId)}`, patch),
  removeLike: (groupId: string) => request<{ ok: true }>('DELETE', `/api/likes/${encodeURIComponent(groupId)}`),
  createHousehold: (name: string) => request<Me>('POST', '/api/household', { name }),
  joinHousehold: (code: string) => request<Me>('POST', '/api/household/join', { code }),
  leaveHousehold: () => request<Me>('POST', '/api/household/leave'),
  sources: () => request<SourceInfo[]>('GET', '/api/sources'),
  runSource: (id: string) => request<SourceInfo>('POST', `/api/sources/${id}/run`),
  updateSource: (id: string, patch: { enabled?: boolean; config?: { channels?: string[] } }) =>
    request<SourceInfo>('PATCH', `/api/sources/${id}`, patch),
  connectDorit: () => request<{ authorizeUrl?: string; connected?: boolean }>('POST', '/api/sources/dorit/connect'),
  disconnectDorit: () => request<SourceInfo>('POST', '/api/sources/dorit/disconnect'),
  importListing: (text: string, url?: string) =>
    request<{ card: DeckCard; duplicate: boolean }>('POST', '/api/import', { text, url: url || undefined }),
};
