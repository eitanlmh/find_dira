import type { City, DealType, NormalizedListing, SourceId } from '@find-dira/shared';
import type { Http } from '../http/client';

export interface CrawlTarget {
  dealType: DealType;
  city: City;
  /** Loosest bounds across everyone's filters for this city (sources with result caps use them). */
  priceMin?: number;
  priceMax?: number;
  roomsMin?: number;
  roomsMax?: number;
}

export interface AdapterContext {
  http: Http;
  now: () => Date;
  /** Max result pages to read per target in one run. */
  maxPages: number;
  /** True if this source id was already ingested before this run (lets paginated crawls stop early). */
  isKnown: (sourceId: string) => boolean;
  config: Record<string, unknown>;
  /** Persist something the adapter learned (merged into the source's config). */
  saveConfig: (patch: Record<string, unknown>) => void;
  log: (msg: string) => void;
  signal?: AbortSignal;
}

export interface SourceAdapter {
  id: SourceId;
  name: string;
  homepage: string;
  /** One-line explanation shown on the Sources page. */
  description: string;
  /** Not verified against the live site from our test environment (e.g. bot protection blocked us). */
  experimental: boolean;
  /** 'targets' = searched per (city, deal type); 'feed' = one global feed (Telegram channels). */
  mode: 'targets' | 'feed';
  supports(target: CrawlTarget): boolean;
  search(target: CrawlTarget | undefined, ctx: AdapterContext): AsyncGenerator<NormalizedListing>;
  /** Fetch the listing page for description/amenities. `null` = the listing is gone. */
  details?(listing: NormalizedListing, ctx: AdapterContext): Promise<Partial<NormalizedListing> | null>;
  defaultConfig?: Record<string, unknown>;
  /** Return a reason when the source can't run with the current config (e.g. no Telegram channels). */
  configProblem?(config: Record<string, unknown>): string | undefined;
  /** Lower the per-run details budget for this source (e.g. a paid API). */
  maxDetailsPerRun?: number;
  /** Release per-run resources (connections) when a run ends. */
  endRun?(ctx: AdapterContext): Promise<void>;
  /** Filled from outside (e.g. the browser extension), never crawled by the scheduler. */
  passive?: boolean;
}
