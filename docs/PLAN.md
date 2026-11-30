# FindDira: plan

> Tinder for Israeli apartments. One deck of listings collected from every Israeli
> source, swiped right (like) or left (pass). The app learns your taste from the
> swipes. Partners or roommates swipe separately, and when you both like a place
> it's a match.

## 1. Product

| Tinder idea | FindDira version |
|---|---|
| Profile card with photos | Listing card: tap the photo to flip through images. Shows price, rooms, m², floor, neighborhood, and badges (new, price dropped, no broker, also on N sites) |
| Swipe right / left / up | Like / pass / super-like (super-like = "contact today", pinned at the top of Likes) |
| Undo (rewind) | Undo the last swipe |
| "It's a match!" | Household mode: everyone in the household swipes alone, and when all of you like the same apartment it's a match |
| The algorithm | Online preference model trained on your swipes, plus explanations ("balcony · parking · 9% below area median") |
| Discovery settings | Filters: rent/buy, cities, neighborhoods, budget, rooms, m², must-haves (parking, elevator, safe room/mamad, balcony, pets…), no-broker only |

Also:
- **Likes board**: liked apartments with a status (new → contacted → visit → applied/rejected) and private notes.
- **All sources in one card**: the same apartment posted on several sites is merged into one card, with links to each source.
- **Add from anywhere**: share a Facebook/WhatsApp post to the app (PWA share target) or paste its text. The Hebrew/English parser extracts price, rooms, m², floor, city, street and amenities.
- **Sources page**: status of every source (ok / blocked / error), last run, listing counts, a "run now" button.
- Hebrew (RTL) first, English toggle. Mobile first; works on desktop with keyboard shortcuts (← → ↑, Backspace = undo).

## 2. Sources

What I expected before building (the table below). What the live runs actually showed is under *Status after v1* at the end.

| Source | How | Status from cloud | Notes |
|---|---|---|---|
| **OnMap** | Public JSON API `phoenix.onmap.co.il/v1/properties/mixed_search` + per-listing detail | ✅ verified | Rent and sale, coordinates, amenities ("commodities"), entry date, realtor flag |
| **Komo** | Server-rendered HTML list pages (20/page) + detail pages | ✅ verified | robots.txt allows `*` on these paths; private vs broker flag; amenities from text |
| **Telegram public channels** | `t.me/s/<channel>` HTML preview + free-text parser | ✅ verified (page structure) | You choose which channels to follow |
| **Yad2** | `gw.yad2.co.il/realestate-feed/*/map` JSON, fallback to the page's `__NEXT_DATA__` | ⚠️ experimental | Radware bot manager sends datacenter IPs to a captcha. Expected to work at low rate from a home (Israeli, residential) connection. **We never solve or bypass captchas**: the source is marked "blocked" and backs off |
| **Madlan** | Search-page embedded JSON (SSR state), read generically | ⚠️ experimental | Cloudflare blocks datacenter IPs. Same policy as Yad2 |
| **Homeless** | HTML results table | ⚠️ experimental | Cloudflare JS challenge from the cloud. Same policy |
| **Facebook groups / Marketplace, WhatsApp** | Manual: share-to-app or paste → parser | ✅ | No API, and Facebook's terms forbid scraping, so we don't scrape it |
| WinWin | n/a | not in v1 | Now redirects to nadlan.ynet.co.il |

Being a polite crawler is part of the design:
- Honest User-Agent (`FindDira/x.y (+repo url)`), configurable.
- Obeys robots.txt.
- Per-host rate limit: one request at a time, ≥ 1.5 s apart.
- Incremental crawling: stop paging when listings are already known.
- Exponential backoff when blocked.
- Detail pages are fetched only for new or changed listings.

**Where to run it:** a home machine or home server (residential Israeli IP) gives the best source coverage. A cloud VM works for OnMap, Komo and Telegram.

## 3. Architecture

```
apps/web  (React + Vite PWA)  ──HTTP──▶  apps/server (Fastify, Node 22)
                                         ├─ api/        REST endpoints
                                         ├─ ranking/    features + online logistic model
                                         ├─ pipeline/   crawler → ingest → dedup → price history
                                         ├─ sources/    one adapter per site
                                         ├─ http/       polite client (rate limit, robots, block detection)
                                         └─ db/         node:sqlite (single file, no native deps)
packages/shared  types, city gazetteer (per-source city ids), Hebrew text parser
```

- **Single process, single SQLite file.** Simple to self-host (Docker or `npm start`). Node 22's built-in `node:sqlite` means no native build.
- **Adapter contract**: `search(target) → AsyncIterable<NormalizedListing>` plus optional `fetchDetails(listing)`. Errors are typed (`BlockedError`, `ParseError`, network), so the Sources page can say exactly what's wrong.
- **City gazetteer**: each city carries its CBS code (Yad2), Komo name, OnMap English name, Madlan doc id, aliases (ת"א, TLV…) and center coordinates. This is the glue that lets one filter drive every source.
- **Dedup**: a listing joins an existing group when (deal, city, normalized street + number, rooms, floor) match and price is within 7% and m² within 12%. Fallbacks: within 40 m geographically with the same rooms, floor and price, or near-identical description text. Swipes are stored per group, so you never see the same apartment twice.
- **Ranking**: base fit (budget position, freshness, photos, must-haves known vs unknown) + learned weights (online logistic regression over price/m² vs area median, rooms, m², floor, amenities, hashed neighborhood, broker) + 15% exploration, so the deck doesn't collapse into a filter bubble. Each card shows its top positive feature contributions as reasons.
- **Users**: a no-password session token is created on first visit and kept in localStorage. An optional `APP_PASSWORD` gates session creation when the instance is exposed beyond your LAN. Households join with a 6-character invite code.

## 4. Phases

1. Plan + monorepo scaffold (npm workspaces, TypeScript, Vitest, tsx).
2. Shared domain: types, gazetteer, Hebrew/English free-text parser (unit-tested on realistic posts).
3. Server core: SQLite schema/migrations, ingest + price history, dedup, polite HTTP client, crawler + scheduler.
4. Adapters: OnMap, Komo, Telegram (fixtures from real responses, sanitized; live smoke runs) + Yad2, Madlan, Homeless (experimental, synthetic fixtures, graceful "blocked" status).
5. API: session, filters, deck, swipe/undo, likes board, households/matches, import, sources.
6. Web PWA: swipe deck, details sheet, likes, matches, filters/onboarding, sources, import, i18n, manifest + share target + offline shell.
7. Verification: unit + API tests, Playwright E2E of the swipe flow on a phone viewport, a real crawl into the deck, screenshots.
8. Packaging: Dockerfile, docker-compose, README, GitHub Actions CI.

## 5. Status after v1 (live runs from a cloud container, 2026-11-29)

| Source | Result |
|---|---|
| OnMap | ✅ 56 Tel Aviv rentals per run, details for new ones |
| Komo | ✅ newest 20 per city: pages after the first redirect anonymous visitors to a login page, so paging stops there |
| Yad2 | ✅ 198 Tel Aviv rentals in one request. The map feed needs `region` + `city` (CBS code) and honours `minPrice/maxPrice/minRooms/maxRooms`. Radware started captcha-redirecting after ~9 quick requests during probing, so the adapter makes one request per city per run, 10 s apart, without per-listing calls; regions it doesn't know are discovered once and saved |
| Telegram | ✅ channel pages parse; posts go through the free-text parser |
| Madlan, Homeless | ⛔ Cloudflare from the cloud server; reported as *blocked* on the Sources page |

Dedup merged the same apartment found on OnMap and Yad2, plus several Yad2 re-posts. Lessons that changed the code:
- Agencies reuse template text, so text- and location-based merges now require that no known field contradicts (street, number, floor, neighborhood, size).
- Price-per-m² comparisons now skip houses, rooms in shared flats, and listings over 55 m² per room (yards), and ignore "deals" more than 45% below the area median.

### Dorit (added after v1)

Dorit (dorit.bot) aggregates Facebook groups & Marketplace, Madlan, Yad2 and Komo: exactly the sources FindDira can't crawl. It has no API, but its MCP server (`https://mcp.dorit.bot/mcp`) follows the MCP authorization spec: protected-resource and authorization-server metadata, dynamic client registration, S256 PKCE, refresh tokens, public clients, scope `read`. FindDira is an MCP client of it:
- **Connect:** the user clicks Connect Dorit and is sent to Dorit's page. There they enter their WhatsApp number and approve in WhatsApp; Dorit redirects back to `/api/dorit/callback`, and the server stores the tokens.
- **Sync:** each run calls `search_listings` per city (newest first, with everyone's price/room bounds), then `get_listing` for new listings (photos, features, entry month), capped at 25 per run.
- **Errors:** `access_required` → *blocked* with the renew link; `rate_limited` → backoff; an expired sign-in → *off* with "reconnect".

Verified live: the metadata, dynamic registration (201), and that the approval page names FindDira and the localhost redirect. Verified with a local mock built on the MCP SDK: the full sign-in → sync → refresh → lapsed-subscription → disconnect loop. Not verified: Dorit's real result shape, because the account's trial had ended.

### Facebook groups (added after v1)

The user offered their own Facebook profile. I didn't automate logging in as them: Facebook detects automated logins, locks accounts, and keeping such a bot working would mean evading its detection. Instead, a Manifest V3 extension in `extension/` runs in the user's own browser:
- It reads posts on `facebook.com/groups/*`, including the groups feed that aggregates every group they're in, as they scroll.
- It pre-filters for apartment words and sends batches to `POST /api/import/batch` with the user's key.
- The server parses each post. The group name serves as a city hint; only offers become listings, under the passive `facebook` source.

Extraction uses Facebook's stable markers (`data-ad(-comet)-preview="message"`, `aria-posinset`/`role="article"` containers, `/groups/<id>/posts/<id>` and `set=gm.<id>` links, fbcdn images by displayed size), not class names. Tested end-to-end in Chromium with the real extension and a simulated group page; not tested on live Facebook.

## 6. Later (not in v1)

- Push alerts for high-scoring new listings (Telegram bot or Web Push).
- Map view of the deck and likes; commute-time filter (e.g. "≤ 25 min to work").
- Optional LLM extraction (Claude) for messy free-text posts, with the regex parser kept as fallback.
- Price-fairness from government transaction data (nadlan.gov.il).
- More sources (Ynet Nadlan/WinWin, agency sites) and a browser extension that captures listings from pages you browse.
- Capacitor wrapper for the App Store / Play Store.
