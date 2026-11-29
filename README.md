# FindDira · פיינד דירה

**Every Israeli apartment listing in one swipe deck.** FindDira collects rentals and sales from Yad2, OnMap, Komo, Telegram channels and more. It merges the same apartment posted on several sites into one card and lets you swipe: right to like, left to pass, up to super-like. It learns what you like from your swipes. If you're hunting with a partner or roommates, everyone swipes on their own phone, and when you all like the same place it's a match.

![FindDira: swiping, listing details, and a match](docs/screenshots/overview.jpg)

## Features

- **One deck, all sources.** Duplicates across sites (and re-posts on the same site) are merged into one card that links to every source and shows each source's price.
- **Swipe like you mean it.** Drag or flick cards, tap the photo to flip through the gallery, undo a swipe, and use the keyboard on desktop (← → ↑, Backspace, Enter).
- **Learns your taste.** A small per-user model retrains on every swipe. Cards explain themselves ("you like balconies", "18% below area price", "price dropped 5%").
- **Price sense.** Price per m² against comparable listings in the same neighborhood or city, price-drop tracking, and a no-broker flag.
- **Search together.** Create a household and share the 6-letter code. A match is an apartment every member liked.
- **Likes board.** Track each place from new to contacted, visit, applied or rejected, with private notes.
- **Add from anywhere.** Paste or share a Facebook, WhatsApp or Telegram post. The Hebrew/English parser pulls out price, rooms, m², floor, city, neighborhood, street, amenities (with negations such as "ללא מעלית"), entry date, broker and phone.
- **Installable PWA.** Hebrew RTL with an English toggle. Works on phone and desktop, and registers as a share target on Android.

## Sources

Checked live on 2026-11-29 from a cloud server:

| Source | How | Status | Notes |
|---|---|---|---|
| **Yad2** | Map feed JSON (`gw.yad2.co.il/realestate-feed/…/map`) | ✅ works, strictly paced | Up to ~200 newest listings per city per run, pre-filtered by everyone's price/room bounds. One request per city per run, 10 s apart. Its Radware bot manager answers bursts with a captcha: the source is then marked *blocked* and backs off. |
| **OnMap** | Public JSON API | ✅ works | Whole city per request; details (description, amenities, entry date) for new listings. Links open OnMap's city search page (the per-listing URL format couldn't be verified). |
| **Komo** | HTML pages | ✅ works | Anonymous visitors only get the newest 20 per city (later pages require login), which is fine for a crawler running every 30 min. |
| **Telegram** | Public channel previews (`t.me/s/<channel>`) | ✅ works | You add the channels on the Sources page (`name` or `name:city-id`). Only posts that look like offers are kept; "looking for an apartment" posts are skipped. |
| **Facebook groups / Marketplace, WhatsApp** | Share or paste into *Add a listing* | ✅ | Facebook forbids scraping and has no API, so you bring the posts in yourself (share target, paste, or the bookmarklet). |
| **Madlan** | Search-page state | ⚠️ experimental | Cloudflare blocked the cloud server, so it's unverified. May work from a home connection. |
| **Homeless** | Results table | ⚠️ experimental | Cloudflare challenge from the cloud server; unverified. |

Run FindDira **at home** (a PC, NAS or Raspberry Pi on an Israeli residential connection). Listing sites are much friendlier to home IPs than to cloud servers.

### Being a good citizen

FindDira identifies itself honestly (`FindDira/0.1 (+repo url)`), obeys robots.txt and sends one request at a time per site with pauses in between. It fetches detail pages only for new listings, backs off exponentially when a site pushes back, and **never solves or bypasses captchas or bot protection**. It's meant for personal use. The listings and photos belong to their publishers, so don't republish them.

## Quick start

Requires Node.js 22.13 or newer (uses the built-in `node:sqlite`, no native modules).

```bash
git clone https://github.com/eitanlmh/find_dira.git
cd find_dira
npm install
npm run build
npm start                 # http://localhost:8787
```

To try it without waiting for a crawl, start it with demo data: `SEED_DEMO=1 npm start`.

With Docker:

```bash
cp .env.example .env      # optional: APP_PASSWORD, TELEGRAM_CHANNELS, …
docker compose up -d      # http://localhost:8787, data persisted in ./data
```

### On your phone

1. Open `http://<your-computer's-LAN-IP>:8787` on your phone (same Wi-Fi), then **Add to Home Screen**.
2. On Android, the installed app appears in the share sheet: share a Facebook or WhatsApp post to **FindDira** and it's parsed and added to your likes. On iPhone, copy the post and paste it in **Add a listing**.
3. For access away from home, use a tunnel (Tailscale, Cloudflare Tunnel, …) and **set `APP_PASSWORD`**.

## Configuration

Everything is an environment variable (see [`.env.example`](.env.example)):

| Variable | Default | |
|---|---|---|
| `PORT` | `8787` | HTTP port (serves the API and the app) |
| `DATA_DIR` | `./data` | Where `find-dira.db` lives |
| `APP_PASSWORD` | unset | Required to create a session when set |
| `CRAWL_INTERVAL_MINUTES` | `30` | How often each source runs (doubles after each failure, max 12 h) |
| `SOURCES` | all | Comma list of enabled sources |
| `TELEGRAM_CHANNELS` | unset | Initial channel list, e.g. `dirot_tlv:tel-aviv,other_channel` |
| `SCHEDULER` | `true` | `false` = crawl only when you press **Run now** |
| `MAX_DETAILS_PER_RUN` | `60` | Detail pages per source per run (new listings only) |
| `YAD2_DELAY_MS` | `10000` | Gap between Yad2 requests. Keep it slow |
| `SEED_DEMO` | unset | `1` adds 90 synthetic listings |

The cities crawled are the union of every user's filters. Sources that cap their results (Yad2) also get the loosest price and room bounds across everyone's filters.

## Development

```bash
npm run dev          # API with auto-restart on :8787 + Vite on :5173
npm test             # Vitest: parser, adapters (fixtures), dedup, ranking, API
npm run e2e          # Playwright: swipe flow, undo, partner match, import (phone viewport)
npm run typecheck
npm run crawl -- --source onmap,komo,yad2 --city tel-aviv --deal rent   # one-off crawl, prints a summary
```

```
packages/shared   Types, Israeli city gazetteer (Yad2/CBS codes, Komo/OnMap/Madlan names), Hebrew text parser
apps/server       Fastify API, crawler + scheduler, source adapters, dedup, ranking (node:sqlite)
apps/web          React + Vite PWA
e2e               Playwright tests
docs/PLAN.md      Design notes and roadmap
```

To add a source, implement `SourceAdapter` in `apps/server/src/sources/` (a `search()` async generator plus an optional `details()`), register it in `sources/index.ts`, and add a fixture test. Throw `BlockedError` when the site refuses you; the crawler handles backoff and status.

## How the deck is ranked

Each apartment is scored on:
- **Freshness**: new listings first.
- **Photos**: cards with photos rank higher.
- **Budget fit**.
- **Price per m²** against comparable homes nearby. Houses, rooms in shared flats, and listings whose m² includes a yard are excluded.
- **Must-haves**: confirmed beats unknown.
- **Price drops**.
- **Your taste**: a logistic model over amenities, floor, size, neighborhood and property type, retrained from your swipes. Super-likes count double.

About 15% of slots are exploration picks, so the deck doesn't collapse into a bubble. The exploration is seeded, so refreshing doesn't reshuffle.

## Known limitations

- Yad2's feed is capped at ~200 listings per query. Narrow filters (price, rooms) make those 200 the relevant ones.
- Madlan and Homeless adapters are written against their public pages but couldn't be verified from the cloud (Cloudflare). Check their status on the **Sources** page.
- OnMap links go to the city's search page, not the exact listing.
- Facebook groups aren't crawled; use share/paste instead.

Design notes and roadmap: [docs/PLAN.md](docs/PLAN.md).
