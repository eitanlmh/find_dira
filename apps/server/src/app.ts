import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { DORIT_CALLBACK_PATH } from './api/dorit';
import { registerRoutes, type ApiDeps } from './api/routes';
import { touchUser, userByToken } from './db/users';
import { demoImage } from './demo/demo-image';

/** Reachable without a session: health/config, sign-in, and the browser redirect back from Dorit. */
const PUBLIC_API = new Set(['/api/health', '/api/config', '/api/session', DORIT_CALLBACK_PATH]);

export async function buildApp(deps: ApiDeps & { logger?: FastifyServerOptions['logger'] }): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? false,
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: true,
    bodyLimit: 512 * 1024,
  });
  app.decorateRequest('user', null);

  const lastTouch = new Map<string, number>();
  app.addHook('onRequest', async (req, reply) => {
    const url = req.url.split('?')[0] ?? '';
    if (!url.startsWith('/api/') || PUBLIC_API.has(url)) return;
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : undefined;
    const user = token ? userByToken(deps.db, token) : undefined;
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    req.user = user;
    if (Date.now() - (lastTouch.get(user.id) ?? 0) > 60_000) {
      lastTouch.set(user.id, Date.now());
      touchUser(deps.db, user.id);
    }
  });

  registerRoutes(app, deps);

  // Illustrations for demo listings (public: <img> tags can't send auth headers).
  app.get('/demo-img/:name', async (req, reply) => {
    const { name } = req.params as { name: string };
    const m = name.match(/^(demo-\d+)-(\d)\.svg$/);
    if (!m?.[1] || !m[2]) return reply.code(404).send();
    return reply.header('content-type', 'image/svg+xml').header('cache-control', 'public, max-age=604800').send(demoImage(m[1], Number(m[2])));
  });

  const index = path.join(deps.cfg.webDist, 'index.html');
  if (fs.existsSync(index)) {
    await app.register(fastifyStatic, { root: deps.cfg.webDist, prefix: '/', wildcard: false, index: ['index.html'] });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.method !== 'GET') return reply.code(404).send({ error: 'not_found' });
      return reply.type('text/html').sendFile('index.html'); // SPA routes (/share, /likes, …)
    });
  } else {
    app.get('/', async (_req, reply) =>
      reply.type('text/html').send('<p>FindDira API is running. Build the web app with <code>npm run build</code> or use <code>npm run dev</code>.</p>'),
    );
  }
  return app;
}
