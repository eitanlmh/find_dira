import { getCity, NEIGHBORHOODS, type AmenityMap, type DealType, type NormalizedListing } from '@find-dira/shared';
import type { Db } from '../db/database';
import { ingestListing } from '../pipeline/ingest';
import { invalidateAreaStats } from '../ranking/area-stats';

/** Synthetic listings so the app is explorable before any crawl finishes (and for tests). */

const STREETS: Record<string, string[]> = {
  'tel-aviv': ['דיזנגוף', 'בן יהודה', 'אבן גבירול', 'שינקין', 'פרישמן', 'גורדון', 'ויטל', 'יפת', 'לבונטין', 'אחד העם', 'נורדאו', 'ארלוזורוב'],
  'ramat-gan': ['ביאליק', 'ז\'בוטינסקי', 'הרא"ה', 'קריניצי', 'אבא הלל', 'ירושלים'],
  givatayim: ['כצנלסון', 'ויצמן', 'בורוכוב', 'שינקין', 'הל"ה'],
  haifa: ['מוריה', 'הנשיא', 'חורב', 'הרצל', 'בן גוריון', 'יפה נוף'],
  jerusalem: ['עזה', 'רחביה', 'עמק רפאים', 'בית לחם', 'יפו', 'הרב קוק'],
};

const PRICING: Record<string, { rentBase: number; rentPerRoom: number; salePerSqm: number }> = {
  'tel-aviv': { rentBase: 3200, rentPerRoom: 1700, salePerSqm: 62_000 },
  'ramat-gan': { rentBase: 2600, rentPerRoom: 1350, salePerSqm: 44_000 },
  givatayim: { rentBase: 2800, rentPerRoom: 1400, salePerSqm: 47_000 },
  haifa: { rentBase: 1600, rentPerRoom: 850, salePerSqm: 22_000 },
  jerusalem: { rentBase: 2400, rentPerRoom: 1250, salePerSqm: 40_000 },
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function describe(l: NormalizedListing): string {
  const parts = [`${l.dealType === 'rent' ? 'להשכרה' : 'למכירה'}: דירת ${l.rooms} חדרים${l.neighborhood ? ` ב${l.neighborhood}` : ''}`];
  if (l.sqm) parts.push(`${l.sqm} מ"ר, קומה ${l.floor === 0 ? 'קרקע' : l.floor}${l.totalFloors ? ` מתוך ${l.totalFloors}` : ''}.`);
  const nice: string[] = [];
  if (l.amenities.balcony) nice.push('מרפסת שמש');
  if (l.amenities.elevator) nice.push('מעלית');
  if (l.amenities.parking) nice.push('חניה בטאבו');
  if (l.amenities.mamad) nice.push('ממ"ד');
  if (l.amenities.airConditioning) nice.push('מזגנים בכל החדרים');
  if (l.amenities.renovated) nice.push('משופצת מהיסוד');
  if (l.amenities.furnished) nice.push('מרוהטת');
  if (nice.length) parts.push(`${nice.join(', ')}.`);
  if (l.amenities.pets) parts.push('אפשר עם בעלי חיים.');
  parts.push(l.isAgency ? 'דמי תיווך.' : 'ללא תיווך!');
  parts.push('נתונים לדוגמה (Demo).');
  return parts.join(' ');
}

export function demoListings(count = 90, now = Date.now()): Array<NormalizedListing & { seenAt: string; oldPrice?: number }> {
  const r = rng(20261129);
  const cities = ['tel-aviv', 'tel-aviv', 'tel-aviv', 'ramat-gan', 'givatayim', 'haifa', 'jerusalem'];
  const out: Array<NormalizedListing & { seenAt: string; oldPrice?: number }> = [];
  for (let i = 0; i < count; i++) {
    const cityId = cities[Math.floor(r() * cities.length)] ?? 'tel-aviv';
    const city = getCity(cityId);
    const pricing = PRICING[cityId] ?? { rentBase: 3000, rentPerRoom: 1500, salePerSqm: 40_000 };
    const dealType: DealType = r() < 0.82 ? 'rent' : 'sale';
    const rooms = [1, 1.5, 2, 2.5, 3, 3, 3.5, 4, 4, 4.5, 5][Math.floor(r() * 11)] ?? 3;
    const sqm = Math.round(rooms * 22 + 10 + r() * 25);
    const totalFloors = 2 + Math.floor(r() * 8);
    const floor = Math.floor(r() * (totalFloors + 1));
    const hoods = NEIGHBORHOODS[cityId] ?? [];
    const streets = STREETS[cityId] ?? ['הרצל'];
    const amenities: AmenityMap = {
      elevator: totalFloors > 4 ? r() < 0.85 : r() < 0.25,
      parking: r() < 0.4,
      balcony: r() < 0.6,
      mamad: r() < 0.45,
      airConditioning: r() < 0.8,
      renovated: r() < 0.4,
      furnished: r() < 0.3,
      pets: r() < 0.35,
      storage: r() < 0.2,
    };
    const noise = 0.85 + r() * 0.35;
    const price =
      dealType === 'rent'
        ? Math.round(((pricing.rentBase + rooms * pricing.rentPerRoom) * noise) / 50) * 50
        : Math.round((sqm * pricing.salePerSqm * noise) / 10_000) * 10_000;
    const id = `demo-${i + 1}`;
    const images = Array.from({ length: 3 + Math.floor(r() * 3) }, (_, n) => `/demo-img/${id}-${n}.svg`);
    const listing: NormalizedListing & { seenAt: string; oldPrice?: number } = {
      source: 'demo',
      sourceId: id,
      url: '',
      dealType,
      propertyType: floor === totalFloors && r() < 0.4 ? 'penthouse' : floor === 0 && r() < 0.4 ? 'garden_apartment' : 'apartment',
      price,
      rooms,
      sqm,
      floor,
      totalFloors,
      cityId,
      city: city?.he,
      neighborhood: hoods[Math.floor(r() * hoods.length)],
      street: streets[Math.floor(r() * streets.length)],
      houseNumber: String(1 + Math.floor(r() * 120)),
      lat: (city?.lat ?? 32.08) + (r() - 0.5) * 0.03,
      lng: (city?.lng ?? 34.78) + (r() - 0.5) * 0.03,
      amenities,
      images,
      entryDate: r() < 0.5 ? 'immediate' : r() < 0.5 ? 'flexible' : new Date(now + (10 + Math.floor(r() * 60)) * 86_400_000).toISOString().slice(0, 10),
      isAgency: r() < 0.3,
      seenAt: new Date(now - Math.floor(r() * 9 * 86_400_000)).toISOString(),
    };
    if (listing.propertyType === 'garden_apartment') listing.amenities.garden = true;
    if (r() < 0.15) listing.oldPrice = Math.round((price * (1.05 + r() * 0.08)) / 50) * 50;
    listing.description = describe(listing);
    listing.title = `${listing.street} ${listing.houseNumber}, ${listing.neighborhood ?? listing.city}`;
    out.push(listing);
  }
  return out;
}

export function seedDemo(db: Db, count = 90): number {
  const existing = db.prepare("SELECT COUNT(*) AS n FROM listings WHERE source = 'demo'").get() as { n: number };
  if (Number(existing.n) > 0) return 0;
  for (const l of demoListings(count)) {
    const { seenAt, oldPrice, ...listing } = l;
    if (oldPrice) {
      ingestListing(db, { ...listing, price: oldPrice }, new Date(Date.parse(seenAt) - 3 * 86_400_000).toISOString());
      ingestListing(db, listing, seenAt);
    } else ingestListing(db, listing, seenAt);
  }
  invalidateAreaStats(db);
  return count;
}
