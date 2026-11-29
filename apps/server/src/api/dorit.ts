import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { updateSourceState } from '../db/sources';
import { proxyAwareFetch } from '../http/proxy-fetch';
import { describeError } from '../pipeline/crawler';
import { dbAuthStore, DoritOAuthProvider } from '../sources/dorit/auth';
import type { ApiDeps } from './routes';

export const DORIT_CALLBACK_PATH = '/api/dorit/callback';

/**
 * Connecting a Dorit account (MCP authorization spec). The browser is sent to Dorit, the user
 * approves on WhatsApp, Dorit redirects back to the callback, and the server keeps the tokens.
 */
export function registerDoritRoutes(app: FastifyInstance, deps: ApiDeps, afterChange: () => unknown): void {
  const { db, cfg, crawler, scheduler } = deps;
  const baseUrl = (req: FastifyRequest) => cfg.publicUrl ?? `${req.protocol}://${req.headers.host ?? `localhost:${cfg.port}`}`;
  const back = (query: string) => `/sources?${query}`;

  app.post('/api/sources/dorit/connect', async (req, reply) => {
    const store = dbAuthStore(db);
    store.clear(['pendingAuthUrl', 'state']);
    const provider = new DoritOAuthProvider(store, `${baseUrl(req)}${DORIT_CALLBACK_PATH}`);
    try {
      const result = await auth(provider, { serverUrl: cfg.doritMcpUrl, scope: 'read', fetchFn: proxyAwareFetch });
      if (result === 'AUTHORIZED') return { connected: true, source: afterChange() };
      const authorizeUrl = store.load().pendingAuthUrl;
      if (!authorizeUrl) throw new Error('Dorit did not return an approval link');
      return { authorizeUrl };
    } catch (err) {
      return reply.code(502).send({ error: 'dorit_unreachable', message: describeError(err) });
    }
  });

  app.get(DORIT_CALLBACK_PATH, async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string; error_description?: string };
    const store = dbAuthStore(db);
    const saved = store.load();
    if (q.error || !q.code) {
      return reply.redirect(back(`dorit=error&reason=${encodeURIComponent(q.error_description ?? q.error ?? 'missing_code')}`));
    }
    if (!saved.state || q.state !== saved.state) return reply.redirect(back('dorit=error&reason=state_mismatch'));
    const provider = new DoritOAuthProvider(store, saved.redirectUrl ?? `${baseUrl(req)}${DORIT_CALLBACK_PATH}`);
    try {
      await auth(provider, { serverUrl: cfg.doritMcpUrl, authorizationCode: q.code, fetchFn: proxyAwareFetch });
    } catch (err) {
      return reply.redirect(back(`dorit=error&reason=${encodeURIComponent(describeError(err))}`));
    }
    store.clear(['state', 'pendingAuthUrl', 'codeVerifier']);
    updateSourceState(db, 'dorit', { enabled: true, health: 'never', message: undefined, nextRunAt: new Date().toISOString() });
    if (!crawler.isRunning('dorit')) {
      const run = scheduler ? scheduler.run('dorit') : crawler.runSource('dorit').then(() => undefined);
      run.catch(() => undefined);
    }
    return reply.redirect(back('dorit=connected'));
  });

  app.post('/api/sources/dorit/disconnect', async () => {
    dbAuthStore(db).clear(['client', 'redirectUrl', 'tokens', 'codeVerifier', 'state', 'pendingAuthUrl', 'connectedAt']);
    updateSourceState(db, 'dorit', { health: 'disabled', message: 'Not connected' });
    return afterChange();
  });
}
