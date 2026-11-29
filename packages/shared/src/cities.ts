import { foldText } from './normalize';

export interface City {
  /** Stable slug used in filters. */
  id: string;
  /** Canonical Hebrew display name. */
  he: string;
  en: string;
  /** Other spellings / abbreviations people use (Hebrew and Latin). */
  aliases: string[];
  /** CBS locality code. Yad2 uses it as its `city` parameter. */
  cbs?: number;
  /** Name Komo expects in `cityName` (defaults to `he` with hyphens as spaces). */
  komo?: string;
  /** Name OnMap geocodes in its `city` parameter (defaults to `en`). */
  onmap?: string;
  /** Madlan location doc id (defaults to Hebrew name with dashes + "-ישראל"). */
  madlan?: string;
  lat: number;
  lng: number;
  /** The name is also a common word (e.g. שדרות = boulevard): don't detect it inside free text. */
  ambiguous?: boolean;
}

export const CITIES: City[] = [
  { id: 'tel-aviv', he: 'תל אביב-יפו', en: 'Tel Aviv-Yafo', aliases: ['תל אביב', 'תל-אביב', 'ת"א', 'תל אביב יפו', 'יפו', 'tel aviv', 'tel-aviv', 'tlv', 'jaffa', 'yafo', 'tel aviv-jaffa'], cbs: 5000, komo: 'תל אביב יפו', madlan: 'תל-אביב-יפו-ישראל', lat: 32.0853, lng: 34.7818 },
  { id: 'jerusalem', he: 'ירושלים', en: 'Jerusalem', aliases: ['י-ם', 'jerusalem', 'jlm'], cbs: 3000, lat: 31.7683, lng: 35.2137 },
  { id: 'haifa', he: 'חיפה', en: 'Haifa', aliases: ['haifa'], cbs: 4000, lat: 32.794, lng: 34.9896 },
  { id: 'ramat-gan', he: 'רמת גן', en: 'Ramat Gan', aliases: ['רמת-גן', 'ר"ג', 'ramat gan', 'ramat-gan'], cbs: 8600, lat: 32.0684, lng: 34.8248 },
  { id: 'givatayim', he: 'גבעתיים', en: 'Givatayim', aliases: ["giv'atayim", 'givataim'], cbs: 6300, lat: 32.0722, lng: 34.8125 },
  { id: 'rishon-lezion', he: 'ראשון לציון', en: 'Rishon LeZion', aliases: ['ראשון', 'ראשל"צ', 'rishon', 'rishon lezion', 'rishon letsiyon'], cbs: 8300, lat: 31.973, lng: 34.7925 },
  { id: 'petah-tikva', he: 'פתח תקווה', en: 'Petah Tikva', aliases: ['פתח תקוה', 'פ"ת', 'petah tikva', 'petach tikva', 'petah tiqva'], cbs: 7900, lat: 32.0871, lng: 34.8875 },
  { id: 'holon', he: 'חולון', en: 'Holon', aliases: ['holon'], cbs: 6600, lat: 32.0158, lng: 34.7874 },
  { id: 'bat-yam', he: 'בת ים', en: 'Bat Yam', aliases: ['בת-ים', 'bat yam', 'bat-yam'], cbs: 6200, lat: 32.0171, lng: 34.7454 },
  { id: 'bnei-brak', he: 'בני ברק', en: 'Bnei Brak', aliases: ['ב"ב', 'bnei brak', 'bnei-brak'], cbs: 6100, lat: 32.0807, lng: 34.8338 },
  { id: 'herzliya', he: 'הרצליה', en: 'Herzliya', aliases: ['herzliya', 'herzlia', 'hertsliya'], cbs: 6400, lat: 32.1663, lng: 34.8433 },
  { id: 'raanana', he: 'רעננה', en: "Ra'anana", aliases: ['raanana', "ra'anana"], cbs: 8700, lat: 32.1848, lng: 34.8713 },
  { id: 'kfar-saba', he: 'כפר סבא', en: 'Kfar Saba', aliases: ['כ"ס', 'kfar saba', 'kefar sava'], cbs: 6900, lat: 32.1782, lng: 34.9076 },
  { id: 'hod-hasharon', he: 'הוד השרון', en: 'Hod HaSharon', aliases: ['hod hasharon'], cbs: 9700, lat: 32.15, lng: 34.892 },
  { id: 'ramat-hasharon', he: 'רמת השרון', en: 'Ramat HaSharon', aliases: ['ramat hasharon'], cbs: 2650, lat: 32.1461, lng: 34.8394 },
  { id: 'netanya', he: 'נתניה', en: 'Netanya', aliases: ['netanya', 'natanya'], cbs: 7400, lat: 32.3215, lng: 34.8532 },
  { id: 'kiryat-ono', he: 'קריית אונו', en: 'Kiryat Ono', aliases: ['kiryat ono'], cbs: 2620, lat: 32.0634, lng: 34.8553 },
  { id: 'or-yehuda', he: 'אור יהודה', en: 'Or Yehuda', aliases: ['or yehuda'], cbs: 2400, lat: 32.0291, lng: 34.8566 },
  { id: 'yehud', he: 'יהוד-מונוסון', en: 'Yehud-Monosson', aliases: ['יהוד', 'יהוד מונוסון', 'yehud'], cbs: 9400, komo: 'יהוד', lat: 32.0333, lng: 34.8833 },
  { id: 'givat-shmuel', he: 'גבעת שמואל', en: "Giv'at Shmuel", aliases: ['givat shmuel'], cbs: 681, lat: 32.0779, lng: 34.8487 },
  { id: 'rosh-haayin', he: 'ראש העין', en: 'Rosh HaAyin', aliases: ['rosh haayin', 'rosh ha-ayin'], cbs: 2640, lat: 32.0956, lng: 34.9566 },
  { id: 'shoham', he: 'שוהם', en: 'Shoham', aliases: ['shoham'], cbs: 1304, lat: 31.9987, lng: 34.9479 },
  { id: 'modiin', he: 'מודיעין-מכבים-רעות', en: "Modi'in-Maccabim-Re'ut", aliases: ['מודיעין', 'מודיעין מכבים רעות', 'modiin', "modi'in"], cbs: 1200, komo: 'מודיעין מכבים רעות', lat: 31.8981, lng: 35.0104 },
  { id: 'lod', he: 'לוד', en: 'Lod', aliases: ['lod'], cbs: 7000, lat: 31.951, lng: 34.8881 },
  { id: 'ramla', he: 'רמלה', en: 'Ramla', aliases: ['ramla', 'ramle'], cbs: 8500, lat: 31.9293, lng: 34.8656 },
  { id: 'rehovot', he: 'רחובות', en: 'Rehovot', aliases: ['rehovot'], cbs: 8400, lat: 31.8928, lng: 34.8113 },
  { id: 'nes-ziona', he: 'נס ציונה', en: 'Ness Ziona', aliases: ['nes ziona', 'ness ziona'], cbs: 7200, lat: 31.9293, lng: 34.7987 },
  { id: 'yavne', he: 'יבנה', en: 'Yavne', aliases: ['yavne'], cbs: 2660, lat: 31.878, lng: 34.7395 },
  { id: 'gedera', he: 'גדרה', en: 'Gedera', aliases: ['gedera'], cbs: 2550, lat: 31.814, lng: 34.779 },
  { id: 'beer-yaakov', he: 'באר יעקב', en: "Be'er Ya'akov", aliases: ['beer yaakov'], cbs: 2530, lat: 31.9425, lng: 34.8341 },
  { id: 'azor', he: 'אזור', en: 'Azor', aliases: ['azor'], cbs: 565, lat: 32.0243, lng: 34.8064, ambiguous: true },
  { id: 'ashdod', he: 'אשדוד', en: 'Ashdod', aliases: ['ashdod'], cbs: 70, lat: 31.8044, lng: 34.6553 },
  { id: 'ashkelon', he: 'אשקלון', en: 'Ashkelon', aliases: ['ashkelon'], cbs: 7100, lat: 31.6688, lng: 34.5743 },
  { id: 'kiryat-gat', he: 'קריית גת', en: 'Kiryat Gat', aliases: ['kiryat gat'], cbs: 2630, lat: 31.61, lng: 34.7642 },
  { id: 'kiryat-malakhi', he: 'קריית מלאכי', en: 'Kiryat Malakhi', aliases: ['kiryat malachi'], cbs: 1034, lat: 31.7303, lng: 34.7468 },
  { id: 'beer-sheva', he: 'באר שבע', en: "Be'er Sheva", aliases: ['באר-שבע', 'ב"ש', 'beer sheva', 'beersheba', 'beer-sheva'], cbs: 9000, lat: 31.2518, lng: 34.7913 },
  { id: 'netivot', he: 'נתיבות', en: 'Netivot', aliases: ['netivot'], cbs: 246, lat: 31.4231, lng: 34.5953 },
  { id: 'ofakim', he: 'אופקים', en: 'Ofakim', aliases: ['ofakim'], cbs: 31, lat: 31.3141, lng: 34.6203 },
  { id: 'sderot', he: 'שדרות', en: 'Sderot', aliases: ['sderot'], cbs: 1031, lat: 31.525, lng: 34.5969, ambiguous: true },
  { id: 'dimona', he: 'דימונה', en: 'Dimona', aliases: ['dimona'], cbs: 2200, lat: 31.07, lng: 35.0333 },
  { id: 'arad', he: 'ערד', en: 'Arad', aliases: ['arad'], cbs: 2560, lat: 31.2589, lng: 35.2128 },
  { id: 'eilat', he: 'אילת', en: 'Eilat', aliases: ['eilat', 'elat'], cbs: 2600, lat: 29.5577, lng: 34.9519 },
  { id: 'beit-shemesh', he: 'בית שמש', en: 'Beit Shemesh', aliases: ['bet shemesh', 'beit shemesh'], cbs: 2610, lat: 31.747, lng: 34.9881 },
  { id: 'mevaseret-zion', he: 'מבשרת ציון', en: 'Mevaseret Zion', aliases: ['מבשרת', 'mevaseret'], cbs: 1015, lat: 31.8016, lng: 35.15 },
  { id: 'maale-adumim', he: 'מעלה אדומים', en: "Ma'ale Adumim", aliases: ['maale adumim'], cbs: 3616, lat: 31.7771, lng: 35.2984 },
  { id: 'givat-zeev', he: 'גבעת זאב', en: "Giv'at Ze'ev", aliases: ['givat zeev'], cbs: 3730, lat: 31.8622, lng: 35.1717 },
  { id: 'efrat', he: 'אפרת', en: 'Efrat', aliases: ['efrat', 'efrata'], cbs: 3650, lat: 31.6534, lng: 35.1497 },
  { id: 'modiin-illit', he: 'מודיעין עילית', en: "Modi'in Illit", aliases: ['modiin illit'], cbs: 3797, lat: 31.9308, lng: 35.0416 },
  { id: 'beitar-illit', he: 'ביתר עילית', en: 'Beitar Illit', aliases: ['beitar illit'], cbs: 3780, lat: 31.6977, lng: 35.1206 },
  { id: 'elad', he: 'אלעד', en: "El'ad", aliases: ['elad'], cbs: 1309, lat: 32.0523, lng: 34.9512 },
  { id: 'ariel', he: 'אריאל', en: 'Ariel', aliases: ['ariel'], cbs: 3570, lat: 32.1065, lng: 35.189, ambiguous: true },
  { id: 'hadera', he: 'חדרה', en: 'Hadera', aliases: ['hadera'], cbs: 6500, lat: 32.434, lng: 34.9196 },
  { id: 'kfar-yona', he: 'כפר יונה', en: 'Kfar Yona', aliases: ['kfar yona'], cbs: 168, lat: 32.3167, lng: 34.9333 },
  { id: 'even-yehuda', he: 'אבן יהודה', en: 'Even Yehuda', aliases: ['even yehuda'], cbs: 182, lat: 32.2697, lng: 34.8878 },
  { id: 'tel-mond', he: 'תל מונד', en: 'Tel Mond', aliases: ['tel mond'], cbs: 154, lat: 32.256, lng: 34.918 },
  { id: 'pardes-hanna', he: 'פרדס חנה-כרכור', en: 'Pardes Hanna-Karkur', aliases: ['פרדס חנה', 'כרכור', 'pardes hanna'], cbs: 7800, komo: 'פרדס חנה כרכור', lat: 32.473, lng: 34.97 },
  { id: 'zichron-yaakov', he: 'זכרון יעקב', en: "Zikhron Ya'akov", aliases: ['זכרון', 'zichron yaakov', 'zikhron yaakov'], cbs: 9300, onmap: 'Zichron Yaakov', lat: 32.5714, lng: 34.9522 },
  { id: 'or-akiva', he: 'אור עקיבא', en: 'Or Akiva', aliases: ['or akiva'], cbs: 1020, lat: 32.5072, lng: 34.9195 },
  { id: 'kiryat-ata', he: 'קריית אתא', en: 'Kiryat Ata', aliases: ['kiryat ata'], cbs: 6800, lat: 32.8115, lng: 35.1132 },
  { id: 'kiryat-bialik', he: 'קריית ביאליק', en: 'Kiryat Bialik', aliases: ['kiryat bialik'], cbs: 9500, lat: 32.8275, lng: 35.0858 },
  { id: 'kiryat-motzkin', he: 'קריית מוצקין', en: 'Kiryat Motzkin', aliases: ['kiryat motzkin'], cbs: 8200, lat: 32.8369, lng: 35.0775 },
  { id: 'kiryat-yam', he: 'קריית ים', en: 'Kiryat Yam', aliases: ['kiryat yam'], cbs: 9600, lat: 32.8497, lng: 35.0699 },
  { id: 'tirat-carmel', he: 'טירת כרמל', en: 'Tirat Carmel', aliases: ['tirat carmel'], cbs: 2100, lat: 32.7602, lng: 34.9714 },
  { id: 'nesher', he: 'נשר', en: 'Nesher', aliases: ['nesher'], cbs: 2500, lat: 32.7663, lng: 35.0441, ambiguous: true },
  { id: 'yokneam', he: 'יקנעם עילית', en: 'Yokneam Illit', aliases: ['יקנעם', 'yokneam'], cbs: 240, lat: 32.6594, lng: 35.11 },
  { id: 'akko', he: 'עכו', en: 'Acre', aliases: ['akko', 'acre', 'akka'], cbs: 7600, lat: 32.9281, lng: 35.082 },
  { id: 'nahariya', he: 'נהריה', en: 'Nahariya', aliases: ['nahariya', 'nahariyya'], cbs: 9100, lat: 33.0089, lng: 35.0981 },
  { id: 'karmiel', he: 'כרמיאל', en: 'Karmiel', aliases: ['karmiel', 'carmiel'], cbs: 1139, lat: 32.919, lng: 35.295 },
  { id: 'afula', he: 'עפולה', en: 'Afula', aliases: ['afula'], cbs: 7700, lat: 32.6078, lng: 35.2897 },
  { id: 'nof-hagalil', he: 'נוף הגליל', en: 'Nof HaGalil', aliases: ['נצרת עילית', 'nof hagalil', 'nazareth illit'], cbs: 1061, komo: 'נצרת עילית', lat: 32.7019, lng: 35.3233 },
  { id: 'nazareth', he: 'נצרת', en: 'Nazareth', aliases: ['nazareth'], cbs: 7300, lat: 32.6996, lng: 35.3035 },
  { id: 'migdal-haemek', he: 'מגדל העמק', en: 'Migdal HaEmek', aliases: ['migdal haemek'], cbs: 874, lat: 32.6794, lng: 35.2392 },
  { id: 'tiberias', he: 'טבריה', en: 'Tiberias', aliases: ['tiberias', 'tveria'], cbs: 6700, lat: 32.7922, lng: 35.5312 },
  { id: 'safed', he: 'צפת', en: 'Safed', aliases: ['tzfat', 'zefat', 'safed'], cbs: 8000, lat: 32.9646, lng: 35.496 },
  { id: 'kiryat-shmona', he: 'קריית שמונה', en: 'Kiryat Shmona', aliases: ['kiryat shmona'], cbs: 2800, lat: 33.2073, lng: 35.571 },
  { id: 'beit-shean', he: 'בית שאן', en: "Beit She'an", aliases: ['beit shean'], cbs: 9200, lat: 32.4973, lng: 35.4964 },
  { id: 'caesarea', he: 'קיסריה', en: 'Caesarea', aliases: ['caesarea', 'kesariya'], lat: 32.5189, lng: 34.9045 },
  { id: 'harish', he: 'חריש', en: 'Harish', aliases: ['harish'], lat: 32.4594, lng: 35.0453 },
];

const BY_ID = new Map(CITIES.map((c) => [c.id, c]));

const BY_NAME = new Map<string, City>();
for (const c of CITIES) {
  for (const n of [c.he, c.en, c.komo, c.onmap, ...c.aliases]) {
    if (n) BY_NAME.set(foldText(n), c);
  }
}

export function getCity(id: string | undefined | null): City | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** Exact (folded) lookup of any known spelling: "תל אביב יפו", "קרית אונו", "Tel Aviv-Jaffa" … */
export function findCityByName(name: string | undefined | null): City | undefined {
  if (!name) return undefined;
  const folded = foldText(name);
  const direct = BY_NAME.get(folded);
  if (direct) return direct;
  // "תל אביב-יפו, מרכז" or "Tel Aviv-Yafo, Israel": try the part before a comma.
  const head = folded.split(/\s*,\s*/)[0];
  return head && head !== folded ? BY_NAME.get(head) : undefined;
}

export function komoCityName(c: City): string {
  return c.komo ?? c.he.replace(/-/g, ' ');
}

export function onmapCityName(c: City): string {
  return c.onmap ?? c.en;
}

export function madlanDocId(c: City): string {
  return c.madlan ?? `${c.he.replace(/\s+/g, '-')}-ישראל`;
}
