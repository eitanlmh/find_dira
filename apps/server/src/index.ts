import { buildApp } from './app';
import { loadConfig, loadDotEnv } from './config';
import { openDb } from './db/database';
import { ensureSourceState, getSourceState, updateSourceState } from './db/sources';
import { seedDemo } from './demo/seed';
import { HttpClient } from './http/client';
import { lanUrls } from './lan';
import { Crawler } from './pipeline/crawler';
import { Scheduler } from './pipeline/scheduler';
import { allAdapters, createAdapterMap } from './sources';

loadDotEnv();
const cfg = loadConfig();
const db = openDb(cfg.dbPath);
const adapters = createAdapterMap(allAdapters(cfg));

for (const adapter of adapters.values()) {
  ensureSourceState(db, adapter.id, cfg.enabledSources.includes(adapter.id), adapter.defaultConfig ?? {});
}
// TELEGRAM_CHANNELS seeds the channel list until it is edited in the app.
const tg = getSourceState(db, 'telegram');
if (cfg.telegramChannels.length && tg && !(Array.isArray(tg.config.channels) && tg.config.channels.length)) {
  updateSourceState(db, 'telegram', { config: { ...tg.config, channels: cfg.telegramChannels } });
}

if (cfg.seedDemo) {
  const n = seedDemo(db);
  if (n) console.log(`Seeded ${n} demo listings`);
}

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
const http = new HttpClient({
  userAgent: cfg.userAgent,
  minDelayMs: cfg.requestDelayMs,
  hostDelayMs: cfg.hostDelayMs,
  timeoutMs: cfg.requestTimeoutMs,
  respectRobots: true,
});
const crawler = new Crawler(db, http, cfg, adapters, log);
const scheduler = new Scheduler(db, crawler, cfg, log);
const app = await buildApp({ db, cfg, crawler, scheduler, logger: { level: cfg.logLevel } });

await app.listen({ port: cfg.port, host: cfg.host });
if (cfg.schedulerEnabled) scheduler.start();
log(`FindDira listening on http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${cfg.port} (db: ${cfg.dbPath})`);
if (cfg.host === '0.0.0.0') {
  const urls = lanUrls(cfg.port);
  if (urls.length) log(`On your phone (same Wi-Fi): ${urls.join('  or  ')}`);
}

const shutdown = async (signal: string) => {
  log(`${signal}: shutting down`);
  scheduler.stop();
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
