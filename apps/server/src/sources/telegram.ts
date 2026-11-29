import * as cheerio from 'cheerio';
import { cleanText, getCity, parseListingText, type DealType, type NormalizedListing } from '@find-dira/shared';
import type { AdapterContext, SourceAdapter } from './types';

/**
 * Telegram public channels via the web preview at https://t.me/s/<channel> (no login, no API key).
 * Each post is run through the free-text parser; only posts that look like apartment offers are kept.
 *
 * Config `channels`: entries like "channel", "channel:tel-aviv" (default city) or "channel:haifa:sale".
 */

export interface TelegramPost {
  id: number;
  text: string;
  photos: string[];
  date?: string;
}

export interface ChannelSpec {
  name: string;
  cityId?: string;
  dealType?: DealType;
}

export function parseChannelSpec(spec: string): ChannelSpec | undefined {
  const [rawName, cityId, deal] = spec.trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\/(?:s\/)?/, '').split(':');
  const name = rawName?.replace(/\/.*$/, '');
  if (!name || !/^[A-Za-z0-9_]{4,64}$/.test(name)) return undefined;
  return {
    name,
    cityId: cityId && getCity(cityId) ? cityId : undefined,
    dealType: deal === 'sale' || deal === 'rent' ? deal : undefined,
  };
}

export function parseTelegramPage(html: string): TelegramPost[] {
  const $ = cheerio.load(html);
  const posts: TelegramPost[] = [];
  $('.tgme_widget_message[data-post]').each((_, el) => {
    const msg = $(el);
    const id = Number(msg.attr('data-post')?.split('/').pop());
    if (!Number.isFinite(id)) return;
    const text = cleanText(msg.find('.tgme_widget_message_text').first().html() ?? '') ?? '';
    const photos: string[] = [];
    msg.find('.tgme_widget_message_photo_wrap, .tgme_widget_message_video_thumb').each((__, p) => {
      const url = $(p).attr('style')?.match(/url\(['"]?([^'")]+)['"]?\)/)?.[1];
      if (url) photos.push(url);
    });
    const date = msg.find('.tgme_widget_message_date time').attr('datetime');
    posts.push({ id, text, photos, date });
  });
  return posts;
}

export function postToListing(post: TelegramPost, channel: ChannelSpec, now: Date): NormalizedListing | null {
  if (post.text.length < 20) return null;
  let parsed = parseListingText(post.text, { defaultDealType: channel.dealType ?? 'rent', now });
  if (!parsed.cityId && channel.cityId) {
    parsed = parseListingText(post.text, { defaultDealType: channel.dealType ?? 'rent', cityId: channel.cityId, now });
  }
  if (!parsed.isListing) return null;
  const extra: NonNullable<NormalizedListing['extra']> = {};
  if (parsed.phone) extra.phone = parsed.phone;
  if (parsed.vaadBayit) extra.vaadBayit = parsed.vaadBayit;
  if (parsed.arnona) extra.arnona = parsed.arnona;
  return {
    source: 'telegram',
    sourceId: `${channel.name}/${post.id}`,
    url: `https://t.me/${channel.name}/${post.id}`,
    dealType: parsed.dealType ?? channel.dealType ?? 'rent',
    propertyType: parsed.propertyType,
    title: parsed.title,
    description: post.text,
    price: parsed.price,
    rooms: parsed.rooms,
    sqm: parsed.sqm,
    floor: parsed.floor,
    totalFloors: parsed.totalFloors,
    cityId: parsed.cityId,
    city: parsed.city,
    neighborhood: parsed.neighborhood,
    street: parsed.street,
    houseNumber: parsed.houseNumber,
    amenities: parsed.amenities,
    images: post.photos,
    entryDate: parsed.entryDate,
    isAgency: parsed.isAgency,
    postedAt: post.date,
    extra,
  };
}

function channels(config: Record<string, unknown>): ChannelSpec[] {
  const raw = Array.isArray(config.channels) ? config.channels : [];
  return raw.map((c) => (typeof c === 'string' ? parseChannelSpec(c) : undefined)).filter((c): c is ChannelSpec => !!c);
}

export const telegramAdapter: SourceAdapter = {
  id: 'telegram',
  name: 'Telegram channels',
  homepage: 'https://t.me',
  description: 'Public Telegram channels with apartment posts (read through the t.me web preview). Choose the channels yourself.',
  experimental: false,
  mode: 'feed',
  supports: () => true,
  defaultConfig: { channels: [] },
  configProblem(config) {
    return channels(config).length ? undefined : 'Add at least one public channel name on the Sources page to enable';
  },
  async *search(_target, ctx: AdapterContext) {
    for (const channel of channels(ctx.config)) {
      let before: number | undefined;
      for (let page = 1; page <= ctx.maxPages; page++) {
        const url = `https://t.me/s/${channel.name}${before ? `?before=${before}` : ''}`;
        const posts = parseTelegramPage(await ctx.http.text(url, { signal: ctx.signal }));
        if (!posts.length) break;
        // Older pages were read in earlier runs once we reach a post we already ingested.
        const reachedKnown = posts.some((p) => ctx.isKnown(`${channel.name}/${p.id}`));
        for (const post of posts) {
          const listing = postToListing(post, channel, ctx.now());
          if (listing) yield listing;
        }
        const minId = Math.min(...posts.map((p) => p.id));
        if (reachedKnown || minId <= 1) break;
        before = minId;
      }
    }
  },
};
