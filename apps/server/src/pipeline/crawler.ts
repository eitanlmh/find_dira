import { DEFAULT_FILTERS, getCity, type SearchFilters, type SourceId } from '@find-dira/shared';
import type { Config } from '../config';
import { parseJson, type Db } from '../db/database';
import { deactivateStale, getListing, knownSourceIds, markDetailsFetched, setActive } from '../db/listings';
import { finishRun, getSourceState, startRun, updateSourceState } from '../db/sources';
import type { Http } from '../http/client';
import { BlockedError, ParseError, RobotsDisallowedError, SourceConfigError } from '../http/errors';
import type { AdapterContext, CrawlTarget, SourceAdapter } from '../sources/types';
import { ingestListing } from './ingest';

export interface RunSummary {
  source: SourceId;
  status: 'ok' | 'blocked' | 'error' | 'skipped' | 'disabled';
  found: number;
  inserted: number;
  updated: number;
  details: number;
  message?: string;
}

type Log = (msg: string) => void;

export function describeError(err: unknown): string {
  if (err instanceof BlockedError) return err.message;
  if (err instanceof RobotsDisallowedError) return err.message;
  if (err instanceof ParseError) return `Unexpected page format: ${err.message}`;
  if (err instanceof Error) {
    const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
    return cause?.code ? `${err.message} (${cause.code})` : err.message;
  }
  return String(err);
}

/** Distinct (deal type, city) pairs across all users' filters. */
export function crawlTargets(db: Db): CrawlTarget[] {
  const rows = db.prepare('SELECT filters FROM users').all() as Array<{ filters: string }>;
  const filters = rows.map((r) => parseJson<SearchFilters>(r.filters, DEFAULT_FILTERS));
  if (!filters.length) filters.push(DEFAULT_FILTERS);
  const byKey = new Map<string, CrawlTarget>();
  // A bound only survives if every user sharing the target has one (the loosest wins).
  const loosest = (a: number | undefined, b: number | undefined, pick: (x: number, y: number) => number) =>
    a === undefined || b === undefined ? undefined : pick(a, b);
  for (const f of filters) {
    for (const cityId of f.cityIds) {
      const city = getCity(cityId);
      if (!city) continue;
      const key = `${f.dealType}|${cityId}`;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, { dealType: f.dealType, city, priceMin: f.priceMin, priceMax: f.priceMax, roomsMin: f.roomsMin, roomsMax: f.roomsMax });
        continue;
      }
      prev.priceMin = loosest(prev.priceMin, f.priceMin, Math.min);
      prev.priceMax = loosest(prev.priceMax, f.priceMax, Math.max);
      prev.roomsMin = loosest(prev.roomsMin, f.roomsMin, Math.min);
      prev.roomsMax = loosest(prev.roomsMax, f.roomsMax, Math.max);
    }
  }
  return [...byKey.values()];
}

export class Crawler {
  private running = new Set<SourceId>();

  constructor(
    private readonly db: Db,
    private readonly http: Http,
    private readonly cfg: Config,
    readonly adapters: Map<SourceId, SourceAdapter>,
    private readonly log: Log = () => undefined,
  ) {}

  isRunning(source: SourceId): boolean {
    return this.running.has(source);
  }

  async runSource(source: SourceId, opts: { signal?: AbortSignal; targets?: CrawlTarget[] } = {}): Promise<RunSummary> {
    const adapter = this.adapters.get(source);
    const summary: RunSummary = { source, status: 'ok', found: 0, inserted: 0, updated: 0, details: 0 };
    if (!adapter) return { ...summary, status: 'skipped', message: 'unknown source' };
    if (adapter.passive) return { ...summary, status: 'skipped', message: 'filled by the browser extension' };
    if (this.running.has(source)) return { ...summary, status: 'skipped', message: 'already running' };
    const state = getSourceState(this.db, source);
    const config = { ...(adapter.defaultConfig ?? {}), ...(state?.config ?? {}) };
    const problem = adapter.configProblem?.(config);
    if (problem) {
      updateSourceState(this.db, source, { health: 'disabled', message: problem });
      return { ...summary, status: 'disabled', message: problem };
    }

    this.running.add(source);
    const startedAt = new Date().toISOString();
    const runId = startRun(this.db, source, startedAt);
    updateSourceState(this.db, source, { health: 'running' });
    const known = knownSourceIds(this.db, source);
    const ctx: AdapterContext = {
      http: this.http,
      now: () => new Date(),
      maxPages: this.cfg.maxPagesPerRun,
      isKnown: (id) => known.has(id),
      config,
      saveConfig: (patch) => {
        Object.assign(config, patch);
        const current = getSourceState(this.db, source)?.config ?? {};
        updateSourceState(this.db, source, { config: { ...current, ...patch } });
      },
      log: (m) => this.log(`[${source}] ${m}`),
      signal: opts.signal,
    };
    const detailsQueue: string[] = [];
    const detailsBudget = Math.min(this.cfg.maxDetailsPerRun, adapter.maxDetailsPerRun ?? Number.POSITIVE_INFINITY);
    const errors: string[] = [];
    let okTargets = 0;
    let blocked: BlockedError | undefined;
    let needsUser: SourceConfigError | undefined;

    try {
      const targets: Array<CrawlTarget | undefined> =
        adapter.mode === 'feed' ? [undefined] : (opts.targets ?? crawlTargets(this.db)).filter((t) => adapter.supports(t));
      if (!targets.length) errors.push('No supported city in your filters');
      for (const target of targets) {
        if (opts.signal?.aborted) break;
        try {
          for await (const listing of adapter.search(target, ctx)) {
            summary.found++;
            const r = ingestListing(this.db, listing);
            if (r.status === 'new') summary.inserted++;
            else if (r.status === 'updated') summary.updated++;
            if (r.needsDetails && adapter.details && detailsQueue.length < detailsBudget) detailsQueue.push(r.id);
          }
          okTargets++;
        } catch (err) {
          if (err instanceof BlockedError) {
            blocked = err;
            break;
          }
          if (err instanceof SourceConfigError) {
            needsUser = err;
            break;
          }
          const where = target ? `${target.city.he}/${target.dealType}` : 'feed';
          errors.push(`${where}: ${describeError(err)}`);
          this.log(`[${source}] ${where} failed: ${describeError(err)}`);
        }
      }

      if (!blocked && !needsUser && adapter.details) {
        for (const id of detailsQueue) {
          if (opts.signal?.aborted) break;
          const listing = getListing(this.db, id);
          if (!listing) continue;
          try {
            const patch = await adapter.details(listing, ctx);
            if (patch === null) setActive(this.db, id, false);
            else ingestListing(this.db, { ...listing, ...patch, amenities: { ...listing.amenities, ...(patch.amenities ?? {}) } });
            markDetailsFetched(this.db, id, new Date().toISOString());
            summary.details++;
          } catch (err) {
            if (err instanceof BlockedError) {
              blocked = err;
              break;
            }
            if (err instanceof SourceConfigError) {
              needsUser = err;
              break;
            }
            this.log(`[${source}] details ${id} failed: ${describeError(err)}`);
          }
        }
      }

      const staleCutoff = new Date(Date.now() - this.cfg.staleAfterDays * 86_400_000).toISOString();
      deactivateStale(this.db, source, staleCutoff);
    } finally {
      await adapter.endRun?.(ctx).catch(() => undefined);
      this.running.delete(source);
    }

    if (needsUser) {
      const at = new Date().toISOString();
      finishRun(this.db, runId, { ...summary, status: 'disabled', message: needsUser.message, at });
      updateSourceState(this.db, source, { health: 'disabled', message: needsUser.message, lastRunAt: at });
      this.log(`[${source}] needs attention: ${needsUser.message}`);
      return { ...summary, status: 'disabled', message: needsUser.message };
    }

    if (blocked) {
      summary.status = 'blocked';
      summary.message = blocked.message;
    } else if (!okTargets && errors.length) {
      summary.status = 'error';
      summary.message = errors.slice(0, 3).join(' · ');
    } else if (errors.length) {
      summary.message = `Partial: ${errors.slice(0, 2).join(' · ')}`;
    }

    const finishedAt = new Date().toISOString();
    finishRun(this.db, runId, { ...summary, at: finishedAt });
    const prevFailures = getSourceState(this.db, source)?.failures ?? 0;
    updateSourceState(this.db, source, {
      health: summary.status === 'ok' ? 'ok' : summary.status === 'blocked' ? 'blocked' : 'error',
      message: summary.message,
      lastRunAt: finishedAt,
      lastFound: summary.found,
      lastNew: summary.inserted,
      failures: summary.status === 'ok' ? 0 : prevFailures + 1,
    });
    this.log(
      `[${source}] ${summary.status}: found ${summary.found}, new ${summary.inserted}, updated ${summary.updated}, details ${summary.details}${summary.message ? ` (${summary.message})` : ''}`,
    );
    return summary;
  }
}
