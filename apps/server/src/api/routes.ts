import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { SOURCE_IDS, type LikedItem, type SourceId, type SourceInfo, type Stats } from '@find-dira/shared';
import type { Config } from '../config';
import type { Db } from '../db/database';
import { countActive } from '../db/listings';
import { getSourceState, updateSourceState } from '../db/sources';
import {
  createHousehold,
  createUser,
  getMe,
  getUser,
  householdMatches,
  isMatch,
  joinHousehold,
  leaveHousehold,
  likedByOthers,
  likedSwipes,
  recordSwipe,
  undoLastSwipe,
  updateLike,
  updateUser,
  userFilters,
  type UserRow,
} from '../db/users';
import type { Crawler } from '../pipeline/crawler';
import { ingestListing } from '../pipeline/ingest';
import { listingFromText } from '../pipeline/text-listing';
import type { Scheduler } from '../pipeline/scheduler';
import { buildDeck, cardForGroup } from '../ranking/deck';
import { AreaLocator } from '../ranking/areas';
import { isConnected, type DoritAuthState } from '../sources/dorit/auth';
import { registerDoritRoutes } from './dorit';
import { registerExtensionRoutes } from './extension';
import {
  householdCreateSchema,
  householdJoinSchema,
  importSchema,
  likePatchSchema,
  mePatchSchema,
  sessionSchema,
  sourcePatchSchema,
  swipeSchema,
} from './schemas';

export interface ApiDeps {
  db: Db;
  cfg: Config;
  crawler: Crawler;
  scheduler?: Scheduler;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: UserRow | null;
  }
}

function parse<T extends z.ZodType>(schema: T, data: unknown, reply: FastifyReply): z.output<T> | undefined {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  void reply.code(400).send({ error: 'invalid_request', issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return undefined;
}

function me(req: FastifyRequest): UserRow {
  if (!req.user) throw new Error('auth hook did not run');
  return req.user;
}

export function registerRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const { db, cfg, crawler, scheduler } = deps;
  const fresh = (req: FastifyRequest) => getUser(db, me(req).id) ?? me(req);

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/config', async () => ({ passwordRequired: Boolean(cfg.appPassword), version: '0.1.0' }));

  // ---- session & profile ----
  app.post('/api/session', async (req, reply) => {
    const body = parse(sessionSchema, req.body, reply);
    if (!body) return;
    if (cfg.appPassword) {
      const given = Buffer.from(body.password ?? '');
      const expected = Buffer.from(cfg.appPassword);
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        return reply.code(401).send({ error: 'wrong_password' });
      }
    }
    const { user, token } = createUser(db, body.name ?? 'אני');
    return { token, me: getMe(db, user) };
  });

  app.get('/api/me', async (req) => getMe(db, fresh(req)));

  /** New cities or deal type: crawl them now instead of at the next scheduled run (blocked sources keep backing off). */
  const crawlSoon = () => {
    if (!scheduler) return;
    const now = new Date().toISOString();
    for (const [id, adapter] of crawler.adapters) {
      const state = getSourceState(db, id);
      if (adapter.passive || !state?.enabled || state.health === 'blocked' || crawler.isRunning(id)) continue;
      updateSourceState(db, id, { nextRunAt: now });
    }
  };

  /** Is a source collecting right now (or about to)? The empty deck then says so and refreshes. */
  const collecting = () => {
    const now = Date.now();
    for (const [id, adapter] of crawler.adapters) {
      if (adapter.passive) continue;
      if (crawler.isRunning(id)) return true;
      const state = getSourceState(db, id);
      if (state?.enabled && state.nextRunAt && Date.parse(state.nextRunAt) <= now + 30_000 && state.health !== 'blocked') return true;
    }
    return false;
  };

  app.patch('/api/me', async (req, reply) => {
    const body = parse(mePatchSchema, req.body, reply);
    if (!body) return;
    const before = userFilters(fresh(req));
    updateUser(db, me(req).id, body);
    const f = body.filters;
    if (f && (f.dealType !== before.dealType || f.cityIds.some((c) => !before.cityIds.includes(c)))) crawlSoon();
    return getMe(db, fresh(req));
  });

  app.get('/api/stats', async (req): Promise<Stats> => {
    const user = fresh(req);
    const counts = db
      .prepare("SELECT SUM(action != 'pass') AS liked, SUM(action = 'pass') AS passed FROM swipes WHERE user_id = ?")
      .get(user.id) as { liked: number | null; passed: number | null };
    const groups = db.prepare('SELECT COUNT(DISTINCT group_id) AS n FROM listings WHERE active = 1').get() as { n: number };
    return {
      listings: countActive(db),
      groups: Number(groups.n),
      liked: Number(counts.liked ?? 0),
      passed: Number(counts.passed ?? 0),
      matches: householdMatches(db, user).length,
      remaining: buildDeck(db, user, { limit: 0 }).remaining,
    };
  });

  // ---- deck & swipes ----
  app.get('/api/deck', async (req) => {
    const q = req.query as { limit?: string; exclude?: string };
    const limit = Math.min(50, Math.max(1, Number(q.limit) || 20));
    const exclude = q.exclude ? q.exclude.split(',').filter(Boolean).slice(0, 200) : [];
    return { ...buildDeck(db, fresh(req), { limit, exclude }), collecting: collecting() };
  });

  app.post('/api/swipes', async (req, reply) => {
    const body = parse(swipeSchema, req.body, reply);
    if (!body) return;
    const user = fresh(req);
    const main = db.prepare('SELECT id FROM listings WHERE group_id = ? ORDER BY active DESC, first_seen_at LIMIT 1').get(body.groupId) as
      | { id: string }
      | undefined;
    if (!main) return reply.code(404).send({ error: 'not_found' });
    recordSwipe(db, user.id, body.groupId, main.id, body.action);
    if (body.action !== 'pass' && isMatch(db, user, body.groupId)) {
      return { ok: true, match: { groupId: body.groupId, with: likedByOthers(db, user, body.groupId) } };
    }
    return { ok: true, match: null };
  });

  app.post('/api/swipes/undo', async (req) => {
    const user = fresh(req);
    const last = undoLastSwipe(db, user.id);
    if (!last) return { card: null };
    return { card: cardForGroup(db, user, last.group_id) ?? null, action: last.action };
  });

  app.get('/api/listings/:groupId', async (req, reply) => {
    const { groupId } = req.params as { groupId: string };
    const card = cardForGroup(db, fresh(req), groupId);
    if (!card) return reply.code(404).send({ error: 'not_found' });
    return card;
  });

  // ---- likes board & matches ----
  const likedItems = (user: UserRow, onlyMatches: boolean): LikedItem[] => {
    const out: LikedItem[] = [];
    const locator = new AreaLocator(db);
    for (const s of likedSwipes(db, user.id)) {
      const card = cardForGroup(db, user, s.group_id, locator);
      if (!card) continue;
      const others = likedByOthers(db, user, s.group_id);
      const match = others.length > 0 && isMatch(db, user, s.group_id);
      if (onlyMatches && !match) continue;
      out.push({
        groupId: s.group_id,
        action: s.action === 'superlike' ? 'superlike' : 'like',
        status: s.status,
        note: s.note,
        likedAt: s.created_at,
        card,
        likedBy: others,
        isMatch: match,
      });
    }
    return out;
  };

  app.get('/api/likes', async (req) => likedItems(fresh(req), false));
  app.get('/api/matches', async (req) => likedItems(fresh(req), true));

  app.patch('/api/likes/:groupId', async (req, reply) => {
    const body = parse(likePatchSchema, req.body, reply);
    if (!body) return;
    const { groupId } = req.params as { groupId: string };
    if (!updateLike(db, me(req).id, groupId, body)) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  app.delete('/api/likes/:groupId', async (req, reply) => {
    const { groupId } = req.params as { groupId: string };
    const res = db
      .prepare("UPDATE swipes SET action = 'pass', updated_at = ? WHERE user_id = ? AND group_id = ? AND action != 'pass'")
      .run(new Date().toISOString(), me(req).id, groupId);
    if (!Number(res.changes)) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  // ---- household (partner mode) ----
  app.post('/api/household', async (req, reply) => {
    const body = parse(householdCreateSchema, req.body, reply);
    if (!body) return;
    createHousehold(db, me(req).id, body.name);
    return getMe(db, fresh(req));
  });

  app.post('/api/household/join', async (req, reply) => {
    const body = parse(householdJoinSchema, req.body, reply);
    if (!body) return;
    if (!joinHousehold(db, me(req).id, body.code)) return reply.code(404).send({ error: 'unknown_code' });
    return getMe(db, fresh(req));
  });

  app.post('/api/household/leave', async (req) => {
    leaveHousehold(db, me(req).id);
    return getMe(db, fresh(req));
  });

  // ---- sources ----
  const sourceInfo = (id: SourceId): SourceInfo | undefined => {
    const adapter = crawler.adapters.get(id);
    if (!adapter) return undefined;
    const state = getSourceState(db, id);
    const config = { ...(adapter.defaultConfig ?? {}), ...(state?.config ?? {}) };
    const enabled = state?.enabled ?? false;
    return {
      id,
      name: adapter.name,
      homepage: adapter.homepage,
      description: adapter.description,
      experimental: adapter.experimental,
      passive: adapter.passive ?? false,
      enabled,
      health: !enabled ? 'disabled' : crawler.isRunning(id) ? 'running' : (state?.health ?? 'never'),
      message: state?.message,
      lastRunAt: state?.lastRunAt,
      nextRunAt: enabled && !adapter.passive ? state?.nextRunAt : undefined,
      lastFound: state?.lastFound,
      lastNew: state?.lastNew,
      activeListings: countActive(db, id),
      config:
        id === 'telegram'
          ? { channels: config.channels ?? [] }
          : id === 'dorit'
            ? {
                connected: isConnected(config.auth as DoritAuthState | undefined),
                connectedAt: (config.auth as DoritAuthState | undefined)?.connectedAt,
                renewUrl: config.renewUrl,
              }
            : undefined,
    };
  };

  registerDoritRoutes(app, deps, () => sourceInfo('dorit'));
  registerExtensionRoutes(app, deps, parse);

  app.get('/api/sources', async () =>
    [...crawler.adapters.keys()].map((id) => sourceInfo(id)).filter((s): s is SourceInfo => !!s),
  );

  app.post('/api/sources/:id/run', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!(SOURCE_IDS as readonly string[]).includes(id) || !crawler.adapters.has(id as SourceId)) {
      return reply.code(404).send({ error: 'unknown_source' });
    }
    if (crawler.isRunning(id as SourceId)) return reply.code(409).send({ error: 'already_running' });
    const run = scheduler ? scheduler.run(id as SourceId) : crawler.runSource(id as SourceId).then(() => undefined);
    run.catch(() => undefined);
    return reply.code(202).send(sourceInfo(id as SourceId));
  });

  app.patch('/api/sources/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = parse(sourcePatchSchema, req.body, reply);
    if (!body) return;
    const state = getSourceState(db, id as SourceId);
    if (!state) return reply.code(404).send({ error: 'unknown_source' });
    updateSourceState(db, id as SourceId, {
      ...(body.enabled !== undefined ? { enabled: body.enabled, nextRunAt: body.enabled ? new Date().toISOString() : undefined } : {}),
      ...(body.config ? { config: { ...state.config, ...body.config }, nextRunAt: new Date().toISOString() } : {}),
    });
    return sourceInfo(id as SourceId);
  });

  // ---- add from anywhere (Facebook/WhatsApp/Telegram text, PWA share target) ----
  app.post('/api/import', async (req, reply) => {
    const body = parse(importSchema, req.body, reply);
    if (!body) return;
    const user = fresh(req);
    const filters = userFilters(user);
    const text = body.text.trim();
    const url = body.url?.match(/^https?:\/\/\S+$/) ? body.url : text.match(/https?:\/\/\S+/)?.[0];
    const content = text.replace(/https?:\/\/\S+/g, '').trim();
    if (content.length < 10) return reply.code(400).send({ error: 'text_required' });
    const id = crypto.createHash('sha1').update(`${url ?? ''}|${content}`).digest('hex').slice(0, 16);
    const { listing } = listingFromText({
      source: 'manual',
      sourceId: id,
      text: content,
      url,
      defaultDealType: filters.dealType,
      fallbackCityId: filters.cityIds.length === 1 ? filters.cityIds[0] : undefined,
    });
    const r = ingestListing(db, listing);
    if (body.like) recordSwipe(db, user.id, r.groupId, r.id, 'like');
    return { card: cardForGroup(db, user, r.groupId), duplicate: r.groupId !== r.id };
  });
}
