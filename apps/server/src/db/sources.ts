import type { SourceHealth, SourceId } from '@find-dira/shared';
import { bind, parseJson, type Db } from './database';

export interface SourceStateRow {
  source: SourceId;
  enabled: boolean;
  config: Record<string, unknown>;
  health: SourceHealth;
  message?: string;
  lastRunAt?: string;
  nextRunAt?: string;
  lastFound?: number;
  lastNew?: number;
  failures: number;
}

interface RawRow {
  source: string;
  enabled: number;
  config: string;
  health: string;
  message: string | null;
  last_run_at: string | null;
  next_run_at: string | null;
  last_found: number | null;
  last_new: number | null;
  failures: number;
}

function toState(r: RawRow): SourceStateRow {
  return {
    source: r.source as SourceId,
    enabled: r.enabled === 1,
    config: parseJson(r.config, {}),
    health: r.health as SourceHealth,
    message: r.message ?? undefined,
    lastRunAt: r.last_run_at ?? undefined,
    nextRunAt: r.next_run_at ?? undefined,
    lastFound: r.last_found ?? undefined,
    lastNew: r.last_new ?? undefined,
    failures: r.failures,
  };
}

export function ensureSourceState(db: Db, source: SourceId, enabled: boolean, config: Record<string, unknown>): void {
  db.prepare('INSERT OR IGNORE INTO source_state (source, enabled, config) VALUES (?, ?, ?)').run(
    source,
    enabled ? 1 : 0,
    JSON.stringify(config),
  );
}

export function getSourceState(db: Db, source: SourceId): SourceStateRow | undefined {
  const r = db.prepare('SELECT * FROM source_state WHERE source = ?').get(source) as RawRow | undefined;
  return r ? toState(r) : undefined;
}

export function listSourceStates(db: Db): SourceStateRow[] {
  return (db.prepare('SELECT * FROM source_state').all() as unknown as RawRow[]).map(toState);
}

const COLUMNS: Record<keyof Omit<SourceStateRow, 'source'>, string> = {
  enabled: 'enabled',
  config: 'config',
  health: 'health',
  message: 'message',
  lastRunAt: 'last_run_at',
  nextRunAt: 'next_run_at',
  lastFound: 'last_found',
  lastNew: 'last_new',
  failures: 'failures',
};

/** Only keys present in `patch` are written, so `{ message: undefined }` clears the message. */
export function updateSourceState(db: Db, source: SourceId, patch: Partial<Omit<SourceStateRow, 'source'>>): void {
  const params: Record<string, unknown> = { source };
  const sets: string[] = [];
  for (const [key, value] of Object.entries(patch) as Array<[keyof typeof COLUMNS, unknown]>) {
    const col = COLUMNS[key];
    if (!col) continue;
    params[col] = key === 'config' && value !== undefined ? JSON.stringify(value) : value;
    sets.push(`${col} = :${col}`);
  }
  if (!sets.length) return;
  db.prepare(`UPDATE source_state SET ${sets.join(', ')} WHERE source = :source`).run(bind(params));
}

export function startRun(db: Db, source: SourceId, at: string): number {
  const res = db.prepare("INSERT INTO source_runs (source, started_at, status) VALUES (?, ?, 'running')").run(source, at);
  return Number(res.lastInsertRowid);
}

export function finishRun(
  db: Db,
  runId: number,
  r: { status: string; found: number; inserted: number; updated: number; message?: string; at: string },
): void {
  db.prepare('UPDATE source_runs SET finished_at = ?, status = ?, found = ?, inserted = ?, updated = ?, message = ? WHERE id = ?').run(
    r.at,
    r.status,
    r.found,
    r.inserted,
    r.updated,
    r.message ?? null,
    runId,
  );
}
