# FindDira · פיינד דירה

**Every Israeli apartment listing in one swipe deck.** FindDira collects rentals and sales from Yad2, OnMap, Komo and Telegram channels. It also picks up posts from the Facebook groups you're in (through a small browser extension) and, with your [Dorit](https://dorit.bot) account, Facebook Marketplace and Madlan. It merges the same apartment posted on several sites into one card and lets you swipe: right to like, left to pass, up to super-like. It learns what you like from your swipes. If you're hunting with a partner or roommates, everyone swipes on their own phone, and when you all like the same place it's a match.

![FindDira: swiping, listing details, and a match](docs/screenshots/overview.jpg)

## Features

- **One deck, all sources.** Duplicates across sites (and re-posts on the same site) are merged into one card that links to every source and shows each source's price.
- **Areas, not just cities.** Narrow Tel Aviv down to the north (north of the Yarkon, Old North, New North and Bavli), the center, east, south or Jaffa, while the other cities you picked stay whole. Neighborhood names from every source are mapped to areas; listings without one are placed from nearby listings on the map or on the same street.
- **Swipe like you mean it.** Drag or flick cards, tap the photo to flip through the gallery, undo a swipe, and use the keyboard on desktop (← → ↑, Backspace, Enter).
- **Learns your taste.** A small per-user model retrains on every swipe. Cards explain themselves ("you like balconies", "18% below area price", "price dropped 5%").
- **See where it is.** A small map under the photos pins the apartment; tap it for Google Maps. Ads without a map point (Komo, posts) get an approximate spot from other listings on the same street, marked as such.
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
| **Dorit** (Facebook groups & Marketplace, Madlan, Yad2, Komo) | Dorit's public MCP server (`https://mcp.dorit.bot/mcp`) with your own Dorit account | ✅ built, sign-in verified up to WhatsApp approval | Needs a Dorit subscription. Click **Connect Dorit** on the Sources page, enter your WhatsApp number on Dorit's page and approve in WhatsApp. FindDira then syncs the newest listings for your cities every run (up to 2 pages of 25 per city) and fetches photos for new ones. See below. |
| **Your Facebook groups** | The FindDira browser extension, in your own logged-in browser | ✅ tested on a simulated group page | Reads the posts in your groups feed as you scroll and sends only apartment-looking ones. No login or scrolling is automated. See below. |
| **Facebook Marketplace, WhatsApp, anything else** | Share or paste into *Add a listing* | ✅ | Share target, paste, or the bookmarklet; Marketplace also comes through Dorit. |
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

The first cards arrive within a minute or two while the sources are crawled. To try it without waiting, start it with demo data: `SEED_DEMO=1 npm start`. Settings (see [Configuration](#configuration)) go in a `.env` file next to `package.json`; copy [`.env.example`](.env.example) to start.

With Docker:

```bash
cp .env.example .env      # optional: APP_PASSWORD, TELEGRAM_CHANNELS, …
docker compose up -d      # http://localhost:8787, data persisted in ./data
```

### Facebook groups (browser extension)

Facebook has no API for groups and detects automated logins, so FindDira never logs in as you. Instead, a small extension runs in your own Chrome (or Edge/Brave). It reads the group posts Facebook shows you while you scroll and sends the ones that look like apartments to your FindDira, where the parser keeps real offers. "Looking for an apartment" posts and chatter are dropped.

1. In Chrome open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the `extension` folder of this repository.
2. In FindDira go to **Settings → Listing sources → Facebook groups** and copy the address and key into the extension (puzzle icon → FindDira → *Save & test*).
3. Open [facebook.com/groups/feed](https://www.facebook.com/groups/feed/) (posts from all your groups) or any group, and scroll as usual. Use **Capture this page now** in the extension to expand "See more" texts and resend the page.

The group's name helps place posts that don't mention a city ("דירות להשכרה בגבעתיים"), and the same text cross-posted to several groups becomes one card. Facebook's photo links expire after a while, so old Facebook cards can lose their photos. Facebook's terms don't allow automated collection, even though the extension only reads what you already see; using it is your call.

### Connecting Dorit

[Dorit](https://dorit.bot) aggregates Facebook groups, Facebook Marketplace, Yad2, Madlan, Komo and owners' own posts. It has no API key: apps connect to its MCP server and you approve them on WhatsApp.

1. Make sure your Dorit subscription is active.
2. Open FindDira **from a browser on the machine that runs it** (`http://localhost:8787`). Dorit sends you back to this address after approval. If you use FindDira through an HTTPS domain or tunnel, set `PUBLIC_URL` to that address instead.
3. **Settings → Listing sources → Dorit → Connect your Dorit account**, enter your WhatsApp number on Dorit's page, and tap approve in the WhatsApp message.

The tokens stay on your FindDira server (they're never sent to the browser) and are refreshed automatically. If your subscription lapses, the Sources page shows Dorit as blocked with a renew link, and syncing resumes once you renew. **Disconnect** removes the tokens.

Only Dorit's tool *inputs* are documented, so the listing parser reads its results tolerantly. If a field is missing after you connect, the raw results are easy to inspect: `npm run crawl -- --source dorit --city tel-aviv`.

### Android, without a computer

FindDira can run on the phone itself, inside [Termux](https://termux.dev):

1. Install **Termux from [F-Droid](https://f-droid.org/packages/com.termux/)** (the Play Store build is a separate, experimental app).
2. Open Termux, paste this line and press Enter. The first time takes a few minutes while it installs Node.js:
   ```bash
   curl -fsSL https://github.com/eitanlmh/find_dira/releases/download/phone/install.sh | bash
   ```
3. Chrome opens FindDira at `http://localhost:8787`. Next time, open Termux and type `finddira`. Other commands: `finddira stop`, `finddira update`.

Listings are collected only while Termux runs, so set Termux's battery usage to *Unrestricted* in Android's settings. The app and its data live in `~/find-dira` (settings in `~/find-dira/.env`). By default only the phone itself can open it; `HOST=0.0.0.0` in that file lets a partner on the same Wi-Fi in (set `APP_PASSWORD` too).

The phone build is `find-dira.mjs`, the whole server bundled into one file that needs only Node.js 22.13+, plus the built app (`npm run build:phone`). CI publishes it to the [`phone` release](https://github.com/eitanlmh/find_dira/releases/tag/phone) after the tests pass, including the browser tests run against the bundle.

### On your phone

1. When it starts, FindDira prints the address for your phone: `On your phone (same Wi-Fi): http://192.168.…:8787`. Open it on your phone, then **Add to Home Screen**. If the phone can't reach it, allow Node.js through the computer's firewall for private networks.
2. To share a Facebook or WhatsApp post straight to **FindDira** from Android's share sheet, the app must be installed over HTTPS (Android won't install apps from plain-HTTP addresses), e.g. through Tailscale or Cloudflare Tunnel. Otherwise, and on iPhone, copy the post and paste it in **Add a listing**.
3. For access away from home, use a tunnel (Tailscale, Cloudflare Tunnel, …) and **set `APP_PASSWORD`**.

## Configuration

Everything is an environment variable, set in your shell or in a `.env` file at the repo root (see [`.env.example`](.env.example)); the shell wins:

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
| `PUBLIC_URL` | unset | Public address of this instance, used for the Dorit sign-in redirect (default: the address your browser used) |
| `DORIT_MCP_URL` | `https://mcp.dorit.bot/mcp` | Dorit's MCP server |

The cities crawled are the union of every user's filters. Sources that cap their results (Yad2) also get the loosest price and room bounds across everyone's filters.

## Development

```bash
npm run dev          # API with auto-restart on :8787 + Vite on :5173
npm test             # Vitest: parser, adapters (fixtures), dedup, ranking, API
npm run e2e          # Playwright: swipe flow, undo, partner match, import, and the browser extension on a simulated group page
npm run typecheck
npm run crawl -- --source onmap,komo,yad2 --city tel-aviv --deal rent   # one-off crawl, prints a summary
```

```
packages/shared   Types, Israeli city gazetteer (Yad2/CBS codes, Komo/OnMap/Madlan names), Hebrew text parser
apps/server       Fastify API, crawler + scheduler, source adapters, dedup, ranking (node:sqlite)
apps/web          React + Vite PWA
e2e               Playwright tests
extension         Browser extension for Facebook groups (Manifest V3, no build step)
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
- Facebook groups come in only while you browse them with the extension. It relies on Facebook's markup (post message attributes, permalink formats) and may need updating when Facebook changes it.
- The Dorit connection was verified up to the WhatsApp approval step, and end to end against a local mock, but not with a live subscription.

Design notes and roadmap: [docs/PLAN.md](docs/PLAN.md).
