import crypto from 'node:crypto';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { Db } from '../../db/database';
import { getSourceState, updateSourceState } from '../../db/sources';

/**
 * OAuth state for the Dorit connection (MCP authorization spec: dynamic client registration,
 * PKCE, refresh tokens). Kept server-side in the source's config, never sent to the browser.
 */
export interface DoritAuthState {
  client?: OAuthClientInformationMixed;
  /** Redirect URI the client was registered with (re-register when the instance's address changes). */
  redirectUrl?: string;
  tokens?: OAuthTokens;
  codeVerifier?: string;
  /** CSRF state of the authorization in progress. */
  state?: string;
  /** Where to send the browser to approve the connection. */
  pendingAuthUrl?: string;
  connectedAt?: string;
}

export interface AuthStore {
  load(): DoritAuthState;
  save(patch: Partial<DoritAuthState>): void;
  clear(keys: Array<keyof DoritAuthState>): void;
}

/** Store backed by the `dorit` row of source_state (used by the API routes). */
export function dbAuthStore(db: Db): AuthStore {
  const read = () => getSourceState(db, 'dorit')?.config ?? {};
  const write = (auth: DoritAuthState) => updateSourceState(db, 'dorit', { config: { ...read(), auth } });
  return {
    load: () => ((read().auth as DoritAuthState | undefined) ?? {}),
    save(patch) {
      write({ ...((read().auth as DoritAuthState | undefined) ?? {}), ...patch });
    },
    clear(keys) {
      const next = { ...((read().auth as DoritAuthState | undefined) ?? {}) };
      for (const k of keys) delete next[k];
      write(next);
    },
  };
}

/** Store backed by an adapter run's config (the crawler persists it through saveConfig). */
export function configAuthStore(config: Record<string, unknown>, saveConfig: (patch: Record<string, unknown>) => void): AuthStore {
  const current = () => ((config.auth as DoritAuthState | undefined) ?? {});
  return {
    load: current,
    save(patch) {
      saveConfig({ auth: { ...current(), ...patch } });
    },
    clear(keys) {
      const next = { ...current() };
      for (const k of keys) delete next[k];
      saveConfig({ auth: next });
    },
  };
}

export function isConnected(auth: DoritAuthState | undefined): boolean {
  return Boolean(auth?.tokens?.access_token);
}

export class DoritOAuthProvider implements OAuthClientProvider {
  constructor(
    private readonly store: AuthStore,
    private readonly redirect: string,
  ) {}

  get redirectUrl(): string {
    return this.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'FindDira',
      client_uri: 'https://github.com/eitanlmh/find_dira',
      redirect_uris: [this.redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: 'read',
    };
  }

  state(): string {
    const state = crypto.randomBytes(18).toString('base64url');
    this.store.save({ state });
    return state;
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    const s = this.store.load();
    return s.client && s.redirectUrl === this.redirect ? s.client : undefined;
  }

  saveClientInformation(client: OAuthClientInformationMixed): void {
    this.store.save({ client, redirectUrl: this.redirect });
  }

  tokens(): OAuthTokens | undefined {
    return this.store.load().tokens;
  }

  saveTokens(tokens: OAuthTokens): void {
    this.store.save({ tokens, connectedAt: this.store.load().connectedAt ?? new Date().toISOString() });
  }

  redirectToAuthorization(url: URL): void {
    this.store.save({ pendingAuthUrl: url.toString() });
  }

  saveCodeVerifier(codeVerifier: string): void {
    this.store.save({ codeVerifier });
  }

  codeVerifier(): string {
    const v = this.store.load().codeVerifier;
    if (!v) throw new Error('No PKCE code verifier saved for the Dorit connection');
    return v;
  }

  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): void {
    if (scope === 'all') this.store.clear(['client', 'redirectUrl', 'tokens', 'codeVerifier', 'state', 'pendingAuthUrl', 'connectedAt']);
    else if (scope === 'client') this.store.clear(['client', 'redirectUrl']);
    else if (scope === 'tokens') this.store.clear(['tokens', 'connectedAt']);
    else if (scope === 'verifier') this.store.clear(['codeVerifier']);
  }
}
