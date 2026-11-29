import type { SourceId } from '@find-dira/shared';
import { homelessAdapter } from './homeless';
import { komoAdapter } from './komo';
import { madlanAdapter } from './madlan';
import { onmapAdapter } from './onmap';
import { telegramAdapter } from './telegram';
import type { SourceAdapter } from './types';
import { yad2Adapter } from './yad2';

export const ALL_ADAPTERS: SourceAdapter[] = [
  onmapAdapter,
  komoAdapter,
  yad2Adapter,
  madlanAdapter,
  homelessAdapter,
  telegramAdapter,
];

export function createAdapterMap(adapters: SourceAdapter[] = ALL_ADAPTERS): Map<SourceId, SourceAdapter> {
  return new Map(adapters.map((a) => [a.id, a]));
}
