import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SourceId } from '@find-dira/shared';

const here = path.dirname(fileURLToPath(import.meta.url));
// The phone build is a single find-dira.mjs with the web app in web/ beside it (scripts/build-phone.mjs);
// there, data/ and .env live beside the bundle too.
const bundled = fs.existsSync(path.join(here, 'web', 'index.html'));
const repoRoot = bundled ? here : path.resolve(here, '../../..');

/** Loads <repo>/.env when it exists; variables already set in the shell win. */
export function loadDotEnv(file = path.join(repoRoot, '.env')): void {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name]?.toLowerCase();
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v);
}

function list(name: string, fallback: string[]): string[] {
  const v = process.env[name];
  if (v === undefined) return fallback;
  return v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  webDist: string;
  appPassword?: string;
  userAgent: string;
  requestDelayMs: number;
  /** Slower pace for hosts with strict bot managers. */
  hostDelayMs: Record<string, number>;
  requestTimeoutMs: number;
  crawlIntervalMinutes: number;
  crawlOnStart: boolean;
  schedulerEnabled: boolean;
  maxPagesPerRun: number;
  maxDetailsPerRun: number;
  staleAfterDays: number;
  enabledSources: SourceId[];
  telegramChannels: string[];
  /** Dorit's MCP server (OAuth, the user signs in with their Dorit account). */
  doritMcpUrl: string;
  /** Public base URL of this instance, used for OAuth redirects (default: the address the browser used). */
  publicUrl?: string;
  seedDemo: boolean;
  logLevel: string;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(repoRoot, 'data'));
  const base: Config = {
    port: num('PORT', 8787),
    host: process.env.HOST ?? '0.0.0.0',
    dataDir,
    dbPath: process.env.DB_PATH ?? path.join(dataDir, 'find-dira.db'),
    webDist: path.resolve(process.env.WEB_DIST ?? (bundled ? path.join(here, 'web') : path.join(repoRoot, 'apps/web/dist'))),
    appPassword: process.env.APP_PASSWORD || undefined,
    userAgent:
      process.env.USER_AGENT ?? 'FindDira/0.1 (personal apartment search; +https://github.com/eitanlmh/find_dira)',
    requestDelayMs: num('REQUEST_DELAY_MS', 1500),
    hostDelayMs: { 'gw.yad2.co.il': num('YAD2_DELAY_MS', 10_000), 'www.yad2.co.il': num('YAD2_DELAY_MS', 10_000) },
    requestTimeoutMs: num('REQUEST_TIMEOUT_MS', 20_000),
    crawlIntervalMinutes: num('CRAWL_INTERVAL_MINUTES', 30),
    crawlOnStart: bool('CRAWL_ON_START', true),
    schedulerEnabled: bool('SCHEDULER', true),
    maxPagesPerRun: num('MAX_PAGES_PER_RUN', 5),
    maxDetailsPerRun: num('MAX_DETAILS_PER_RUN', 60),
    staleAfterDays: num('STALE_AFTER_DAYS', 30),
    enabledSources: list('SOURCES', ['onmap', 'komo', 'yad2', 'madlan', 'homeless', 'telegram', 'dorit', 'facebook']) as SourceId[],
    telegramChannels: list('TELEGRAM_CHANNELS', []),
    doritMcpUrl: process.env.DORIT_MCP_URL ?? 'https://mcp.dorit.bot/mcp',
    publicUrl: process.env.PUBLIC_URL?.replace(/\/+$/, '') || undefined,
    seedDemo: bool('SEED_DEMO', false),
    logLevel: process.env.LOG_LEVEL ?? 'info',
  };
  return { ...base, ...overrides };
}
