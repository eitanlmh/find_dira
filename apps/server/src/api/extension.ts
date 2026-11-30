import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { deactivateStale } from '../db/listings';
import { getSourceState, updateSourceState } from '../db/sources';
import { getUser, userFilters, type UserRow } from '../db/users';
import { ingestListing } from '../pipeline/ingest';
import { listingFromText } from '../pipeline/text-listing';
import type { ApiDeps } from './routes';

const FACEBOOK_URL = /^https:\/\/(?:www\.|m\.|web\.)?facebook\.com\//;
const FACEBOOK_IMAGE = /^https:\/\/[a-z0-9.-]+\.fbcdn\.net\//;

export const batchSchema = z.object({
  posts: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(200),
        text: z.string().trim().min(1).max(20_000),
        url: z.string().trim().max(2000).optional(),
        images: z.array(z.string().max(2000)).max(20).default([]),
        group: z.string().trim().max(200).optional(),
      }),
    )
    .max(100),
});

/**
 * POST /api/import/batch: posts the FindDira browser extension read from Facebook groups in the
 * user's own browser. Only posts the parser recognises as apartment offers become listings.
 */
export function registerExtensionRoutes(
  app: FastifyInstance,
  deps: ApiDeps,
  parse: <T extends z.ZodType>(schema: T, data: unknown, reply: FastifyReply) => z.output<T> | undefined,
): void {
  const { db, cfg } = deps;
  const userOf = (req: FastifyRequest): UserRow => {
    if (!req.user) throw new Error('auth hook did not run');
    return getUser(db, req.user.id) ?? req.user;
  };

  app.post('/api/import/batch', async (req, reply) => {
    const body = parse(batchSchema, req.body, reply);
    if (!body) return;
    if (getSourceState(db, 'facebook')?.enabled === false) return { received: body.posts.length, listings: 0, inserted: 0, disabled: true };
    const filters = userFilters(userOf(req));
    const now = new Date().toISOString();
    let listings = 0;
    let inserted = 0;
    for (const post of body.posts) {
      const { listing, isListing } = listingFromText({
        source: 'facebook',
        sourceId: post.id,
        text: post.text,
        url: post.url && FACEBOOK_URL.test(post.url) ? post.url : undefined,
        images: post.images.filter((u) => FACEBOOK_IMAGE.test(u)),
        defaultDealType: filters.dealType,
        cityHint: post.group,
        extra: post.group ? { group: post.group } : undefined,
      });
      if (!isListing) continue;
      listings++;
      if (ingestListing(db, listing, now).status === 'new') inserted++;
    }
    deactivateStale(db, 'facebook', new Date(Date.now() - cfg.staleAfterDays * 86_400_000).toISOString());
    updateSourceState(db, 'facebook', { health: 'ok', message: undefined, lastRunAt: now, lastFound: listings, lastNew: inserted });
    return { received: body.posts.length, listings, inserted };
  });
}
