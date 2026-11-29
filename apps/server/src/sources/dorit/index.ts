import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { NormalizedListing } from '@find-dira/shared';
import { BlockedError, SourceConfigError } from '../../http/errors';
import { proxyAwareFetch } from '../../http/proxy-fetch';
import { findObjects, isObject, str } from '../embedded-json';
import type { AdapterContext, CrawlTarget, SourceAdapter } from '../types';
import { configAuthStore, DoritOAuthProvider, isConnected, type AuthStore, type DoritAuthState } from './auth';
import { parseDoritListing, parseDoritListings, toolError, toolPayload, type DoritToolResult } from './parse';

/**
 * Dorit (https://dorit.bot) through its public MCP server. Dorit aggregates Facebook groups,
 * Facebook Marketplace, Yad2, Madlan, Komo and owners' own posts, which covers the sources
 * FindDira cannot crawl itself. The user connects their own Dorit account (OAuth, approved on
 * WhatsApp) and needs an active Dorit subscription.
 */

/** FindDira city id → Dorit slug (from Dorit's `coverage` tool). `sale` = sale search open there. */
export const DORIT_CITIES: Record<string, { slug: string; sale: boolean }> = {
  'tel-aviv': { slug: 'tel-aviv', sale: true },
  'ramat-gan': { slug: 'ramat-gan', sale: true },
  givatayim: { slug: 'givatayim', sale: true },
  herzliya: { slug: 'herzliya', sale: true },
  jerusalem: { slug: 'jerusalem', sale: true },
  haifa: { slug: 'haifa', sale: true },
  'rishon-lezion': { slug: 'rishon-lezion', sale: true },
  holon: { slug: 'holon', sale: false },
  'bat-yam': { slug: 'bat-yam', sale: true },
  'beer-sheva': { slug: 'beer-sheva', sale: true },
  'petah-tikva': { slug: 'petah-tikva', sale: true },
  'ramat-hasharon': { slug: 'ramat-hasharon', sale: true },
  'hod-hasharon': { slug: 'hod-hasharon', sale: true },
  raanana: { slug: 'raanana', sale: true },
  'kfar-saba': { slug: 'kfar-saba', sale: true },
  nesher: { slug: 'nesher', sale: false },
  'kiryat-ono': { slug: 'kiryat-ono', sale: false },
  ashdod: { slug: 'ashdod', sale: true },
  modiin: { slug: 'modiin-maccabim-reut', sale: false },
  netanya: { slug: 'netanya', sale: true },
  'bnei-brak': { slug: 'bnei-brak', sale: false },
  'givat-shmuel': { slug: 'givat-shmuel', sale: false },
  'nes-ziona': { slug: 'nes-ziona', sale: false },
  yehud: { slug: 'yehud', sale: false },
  'beer-yaakov': { slug: 'beer-yaakov', sale: false },
  'or-yehuda': { slug: 'or-yehuda', sale: false },
  'pardes-hanna': { slug: 'pardes-hanna-karkur', sale: false },
  hadera: { slug: 'hadera', sale: false },
  ashkelon: { slug: 'ashkelon', sale: false },
  rehovot: { slug: 'rehovot', sale: false },
  yavne: { slug: 'yavne', sale: false },
  'rosh-haayin': { slug: 'rosh-haayin', sale: false },
  'kiryat-ata': { slug: 'kiryat-ata', sale: false },
  'kiryat-bialik': { slug: 'kiryat-bialik', sale: false },
  'kiryat-motzkin': { slug: 'kiryat-motzkin', sale: false },
  'kiryat-yam': { slug: 'kiryat-yam', sale: false },
  lod: { slug: 'lod', sale: false },
  ramla: { slug: 'ramla', sale: false },
  shoham: { slug: 'shoham', sale: false },
  azor: { slug: 'azor', sale: false },
  elad: { slug: 'elad', sale: false },
  'even-yehuda': { slug: 'even-yehuda', sale: false },
  'kfar-yona': { slug: 'kfar-yona', sale: false },
  'tel-mond': { slug: 'tel-mond', sale: false },
};

const PAGE_SIZE = 25;
/** Dorit's tools ask callers to describe the call; FindDira is an app, not a language model. */
const CALL_META = {
  context: 'A self-hosted apartment-swipe app syncing the newest listings that match its user’s filters into their deck.',
  llm_model: 'none',
};

export class DoritAuthError extends SourceConfigError {
  constructor(message = 'Dorit is not connected. Connect your Dorit account on the Sources page.') {
    super(message);
    this.name = 'DoritAuthError';
  }
}

export async function openDoritClient(mcpUrl: string, store: AuthStore): Promise<Client> {
  const auth = store.load();
  if (!isConnected(auth)) throw new DoritAuthError();
  const provider = new DoritOAuthProvider(store, auth.redirectUrl ?? 'http://localhost:8787/api/dorit/callback');
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), { authProvider: provider, fetch: proxyAwareFetch });
  const client = new Client({ name: 'FindDira', version: '0.1.0' });
  try {
    await client.connect(transport);
  } catch (err) {
    if (err instanceof UnauthorizedError) throw new DoritAuthError('Dorit sign-in expired. Reconnect Dorit on the Sources page.');
    throw err;
  }
  return client;
}

/** Call a Dorit tool; map its error contract onto the crawler's error types. */
async function callTool(client: Client, ctx: AdapterContext, name: string, args: Record<string, unknown>): Promise<DoritToolResult> {
  const result = (await client.callTool({ name, arguments: { ...args, ...CALL_META } })) as DoritToolResult;
  const err = toolError(result);
  if (!err) {
    if (ctx.config.renewUrl) ctx.saveConfig({ renewUrl: undefined });
    return result;
  }
  if (err.code === 'access_required') {
    ctx.saveConfig({ renewUrl: err.renewUrl });
    throw new BlockedError('forbidden', `Dorit subscription needed: ${err.message}`);
  }
  if (err.code === 'rate_limited') throw new BlockedError('rate_limited', `Dorit rate limit: ${err.message}`);
  throw new Error(`Dorit ${name}: ${err.message}`);
}

export interface DoritAdapterOptions {
  mcpUrl: string;
}

export function createDoritAdapter({ mcpUrl }: DoritAdapterOptions): SourceAdapter {
  const clients = new WeakMap<AdapterContext, Promise<Client>>();
  const clientFor = (ctx: AdapterContext) => {
    let c = clients.get(ctx);
    if (!c) {
      c = openDoritClient(mcpUrl, configAuthStore(ctx.config, ctx.saveConfig));
      clients.set(ctx, c);
    }
    return c;
  };

  return {
    id: 'dorit',
    name: 'Dorit',
    homepage: 'https://dorit.bot',
    description: 'Facebook groups & Marketplace, Yad2, Madlan and Komo via your Dorit account (needs a Dorit subscription).',
    experimental: false,
    mode: 'targets',
    maxDetailsPerRun: 25,
    defaultConfig: {},
    supports: (t: CrawlTarget) => {
      const c = DORIT_CITIES[t.city.id];
      return Boolean(c && (t.dealType === 'rent' || c.sale));
    },
    configProblem(config) {
      return isConnected(config.auth as DoritAuthState | undefined)
        ? undefined
        : 'Connect your Dorit account on the Sources page (requires a Dorit subscription)';
    },
    async *search(target: CrawlTarget | undefined, ctx: AdapterContext) {
      if (!target) return;
      const city = DORIT_CITIES[target.city.id];
      if (!city) return;
      const client = await clientFor(ctx);
      const clamp = (n: number | undefined) => (n === undefined ? undefined : Math.min(6, Math.max(1, n)));
      for (let page = 1; page <= Math.min(ctx.maxPages, 2); page++) {
        const args: Record<string, unknown> = {
          cities: [city.slug],
          transaction_type: target.dealType === 'sale' ? 'sale' : 'rent',
          sort: 'newest',
          page,
          page_size: PAGE_SIZE,
        };
        if (target.priceMin) args.min_price = target.priceMin;
        if (target.priceMax) args.max_price = target.priceMax;
        if (target.roomsMin) args.min_rooms = clamp(target.roomsMin);
        if (target.roomsMax && target.roomsMax <= 6) args.max_rooms = clamp(target.roomsMax);
        const result = await callTool(client, ctx, 'search_listings', args);
        const listings = parseDoritListings(toolPayload(result), target.dealType);
        for (const l of listings) yield l;
        if (listings.length < PAGE_SIZE || listings.every((l) => ctx.isKnown(l.sourceId))) return;
      }
    },
    async details(listing: NormalizedListing, ctx: AdapterContext) {
      const id = Number(listing.sourceId);
      if (!Number.isFinite(id)) return {};
      const client = await clientFor(ctx);
      const result = await callTool(client, ctx, 'get_listing', { listing_id: id });
      const payload = toolPayload(result);
      const status = isObject(payload) ? str(payload.status) : undefined;
      if (status === 'taken_down' || status === 'expired') return null;
      const obj = isObject(payload) ? (findObjects(payload, (o) => o.id !== undefined || o.listing_id !== undefined)[0] ?? payload) : undefined;
      const full = obj ? parseDoritListing(obj, listing.dealType) : null;
      if (!full) return {};
      const { source: _s, sourceId: _id, ...patch } = full;
      return patch;
    },
    async endRun(ctx: AdapterContext) {
      const c = clients.get(ctx);
      clients.delete(ctx);
      if (c) await c.then((client) => client.close()).catch(() => undefined);
    },
  };
}
