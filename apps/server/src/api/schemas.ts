import { z } from 'zod';
import { AMENITIES, getCity, isKnownAreaKey, LIKE_STATUSES, PROPERTY_TYPES, type SearchFilters } from '@find-dira/shared';

/** Accept null from clients that "clear" a field, store it as undefined. */
const optNum = (schema: z.ZodNumber) =>
  schema
    .nullish()
    .transform((v) => (v === null ? undefined : v));

export const filtersSchema = z
  .object({
    dealType: z.enum(['rent', 'sale']),
    cityIds: z
      .array(z.string())
      .max(20)
      .refine((ids) => ids.every((id) => getCity(id)), 'unknown city id'),
    neighborhoods: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    areas: z.array(z.string().refine(isKnownAreaKey, 'unknown area')).max(40).default([]),
    priceMin: optNum(z.number().int().min(0)),
    priceMax: optNum(z.number().int().min(0)),
    roomsMin: optNum(z.number().min(0).max(20)),
    roomsMax: optNum(z.number().min(0).max(20)),
    sqmMin: optNum(z.number().min(0).max(5000)),
    floorMin: optNum(z.number().int().min(-5).max(100)),
    floorMax: optNum(z.number().int().min(-5).max(100)),
    mustHave: z.array(z.enum(AMENITIES)).default([]),
    noAgency: z.boolean().default(false),
    requirePhotos: z.boolean().default(false),
    propertyTypes: z.array(z.enum(PROPERTY_TYPES)).default([]),
    maxAgeDays: optNum(z.number().int().min(1).max(365)),
  })
  .transform((f) => f as SearchFilters);

export const sessionSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  password: z.string().max(200).optional(),
});

export const mePatchSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  filters: filtersSchema.optional(),
  onboarded: z.boolean().optional(),
});

export const swipeSchema = z.object({
  groupId: z.string().min(1).max(200),
  action: z.enum(['like', 'pass', 'superlike']),
});

export const likePatchSchema = z.object({
  status: z.enum(LIKE_STATUSES).optional(),
  note: z.string().max(2000).optional(),
});

export const householdCreateSchema = z.object({ name: z.string().trim().min(1).max(40).default('הבית שלנו') });
export const householdJoinSchema = z.object({ code: z.string().trim().min(4).max(12) });

export const sourcePatchSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.object({ channels: z.array(z.string().trim().min(1).max(100)).max(50).optional() }).optional(),
});

export const importSchema = z.object({
  text: z.string().max(20_000).default(''),
  url: z.string().trim().max(2000).optional(),
  like: z.boolean().default(true),
});
