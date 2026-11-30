/**
 * Run a crawl from the command line.
 *
 *   npm run crawl -- --source onmap --city tel-aviv --deal rent
 *   npm run crawl -- --source all --city haifa
 *   npm run crawl -- --source telegram --channels dirot_tlv:tel-aviv
 */
import { parseArgs } from 'node:util';
import { getCity, SOURCE_IDS, type DealType, type SourceId } from '@find-dira/shared';
import { loadConfig, loadDotEnv } from '../config';
import { openDb } from '../db/database';
import { ensureSourceState, getSourceState, updateSourceState } from '../db/sources';
import { HttpClient } from '../http/client';
import { Crawler } from '../pipeline/crawler';
import { allAdapters, createAdapterMap } from '../sources';
import type { CrawlTarget } from '../sources/types';

const { values } = parseArgs({
  options: {
    source: { type: 'string', default: 'all' },
    city: { type: 'string', multiple: true },
    deal: { type: 'string', default: 'rent' },
    channels: { type: 'string' },
    pages: { type: 'string' },
    details: { type: 'string' },
    db: { type: 'string' },
  },
});

loadDotEnv();
const cfg = loadConfig({
  ...(values.db ? { dbPath: values.db } : {}),
  ...(values.pages ? { maxPagesPerRun: Number(values.pages) } : {}),
  ...(values.details ? { maxDetailsPerRun: Number(values.details) } : {}),
});
const db = openDb(cfg.dbPath);
const adapters = createAdapterMap(allAdapters(cfg));
const http = new HttpClient({
  userAgent: cfg.userAgent,
  minDelayMs: cfg.requestDelayMs,
  hostDelayMs: cfg.hostDelayMs,
  timeoutMs: cfg.requestTimeoutMs,
  respectRobots: true,
});
const crawler = new Crawler(db, http, cfg, adapters, (m) => console.log(m));

const ids: SourceId[] =
  values.source === 'all' ? [...adapters.keys()] : (values.source.split(',').filter((s) => (SOURCE_IDS as readonly string[]).includes(s)) as SourceId[]);
const deal: DealType = values.deal === 'sale' ? 'sale' : 'rent';
const targets: CrawlTarget[] | undefined = values.city?.map((c) => {
  const city = getCity(c);
  if (!city) throw new Error(`Unknown city id "${c}"`);
  return { city, dealType: deal };
});

for (const id of ids) {
  ensureSourceState(db, id, true, adapters.get(id)?.defaultConfig ?? {});
  if (id === 'telegram' && values.channels) {
    updateSourceState(db, id, { config: { channels: values.channels.split(',') } });
  }
}

console.log(`Crawling ${ids.join(', ')} → ${cfg.dbPath}`);
const results = await Promise.all(ids.map((id) => crawler.runSource(id, { targets })));
console.table(
  results.map((r) => ({
    source: r.source,
    status: r.status,
    found: r.found,
    new: r.inserted,
    updated: r.updated,
    details: r.details,
    message: (r.message ?? getSourceState(db, r.source)?.message ?? '').slice(0, 80),
  })),
);
db.close();
