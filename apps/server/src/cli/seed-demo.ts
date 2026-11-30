/** Add ~90 synthetic listings (Tel Aviv, Ramat Gan, Givatayim, Haifa, Jerusalem) to explore the app offline. */
import { loadConfig, loadDotEnv } from '../config';
import { openDb } from '../db/database';
import { seedDemo } from '../demo/seed';

loadDotEnv();
const cfg = loadConfig();
const db = openDb(cfg.dbPath);
const n = seedDemo(db);
console.log(n ? `Seeded ${n} demo listings into ${cfg.dbPath}` : 'Demo listings already present');
db.close();
