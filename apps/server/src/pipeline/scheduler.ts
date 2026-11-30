import type { SourceId } from '@find-dira/shared';
import type { Config } from '../config';
import type { Db } from '../db/database';
import { getSourceState, updateSourceState } from '../db/sources';
import type { Crawler } from './crawler';

/** Runs each enabled source every CRAWL_INTERVAL_MINUTES, backing off exponentially after blocks/errors. */
export class Scheduler {
  private timer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly db: Db,
    private readonly crawler: Crawler,
    private readonly cfg: Config,
    private readonly log: (msg: string) => void = () => undefined,
  ) {}

  start(): void {
    if (this.cfg.crawlOnStart) {
      // Stagger the first runs so we don't hit every site in the same second.
      let delay = 5_000;
      for (const [id, adapter] of this.crawler.adapters) {
        const state = getSourceState(this.db, id);
        if (!state?.enabled || adapter.passive) continue;
        updateSourceState(this.db, id, { nextRunAt: new Date(Date.now() + delay).toISOString() });
        delay += 20_000;
      }
    }
    this.timer = setInterval(() => this.tick(), 15_000);
    this.timer.unref();
    setTimeout(() => this.tick(), 6_000).unref();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }

  nextDelayMs(failures: number): number {
    const base = this.cfg.crawlIntervalMinutes * 60_000;
    const backoff = base * 2 ** Math.min(failures, 5);
    const capped = Math.min(backoff, 12 * 3600_000);
    return Math.round(capped * (0.9 + Math.random() * 0.2));
  }

  private tick(): void {
    if (this.stopped) return;
    const now = Date.now();
    for (const [id, adapter] of this.crawler.adapters) {
      if (adapter.passive) continue;
      const state = getSourceState(this.db, id);
      if (!state?.enabled || this.crawler.isRunning(id)) continue;
      if (state.nextRunAt && Date.parse(state.nextRunAt) > now) continue;
      void this.run(id);
    }
  }

  async run(id: SourceId): Promise<void> {
    // Reserve the next slot first so a slow run is not started twice.
    updateSourceState(this.db, id, { nextRunAt: new Date(Date.now() + this.nextDelayMs(0)).toISOString() });
    try {
      await this.crawler.runSource(id);
    } catch (err) {
      this.log(`[${id}] crashed: ${err instanceof Error ? err.message : String(err)}`);
    }
    const failures = getSourceState(this.db, id)?.failures ?? 0;
    updateSourceState(this.db, id, { nextRunAt: new Date(Date.now() + this.nextDelayMs(failures)).toISOString() });
  }
}
