import type { SourceId } from '@find-dira/shared';
import type { Config } from '../config';
import { createDoritAdapter } from './dorit';
import { facebookAdapter } from './facebook';
import { homelessAdapter } from './homeless';
import { komoAdapter } from './komo';
import { madlanAdapter } from './madlan';
import { onmapAdapter } from './onmap';
import { telegramAdapter } from './telegram';
import type { SourceAdapter } from './types';
import { yad2Adapter } from './yad2';

export function allAdapters(cfg: Pick<Config, 'doritMcpUrl'>): SourceAdapter[] {
  return [
    onmapAdapter,
    komoAdapter,
    yad2Adapter,
    madlanAdapter,
    homelessAdapter,
    telegramAdapter,
    createDoritAdapter({ mcpUrl: cfg.doritMcpUrl }),
    facebookAdapter,
  ];
}

export function createAdapterMap(adapters: SourceAdapter[]): Map<SourceId, SourceAdapter> {
  return new Map(adapters.map((a) => [a.id, a]));
}
