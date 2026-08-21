# Yardly — AI Assistant Context Reference
> Load this file at the start of a session to skip re-exploration of the codebase.
> Last updated: 2026-05-14

---

## Project Identity
- **Name:** Yardly (internal) / Yard Sale Finder (public)
- **Stack:** Angular 17 (standalone signals) + Node/Express + SQLite (better-sqlite3)
- **Runtime:** Raspberry Pi 4 at `polybot` (192.168.1.71), SSH key `~/.ssh/pi_deploy`
- **PM2 process name:** `yardly` (not "backend")
- **DB path on Pi:** `/home/pi/yardly/yardly.db`
- **Public access:** Cloudflare tunnel (trycloudflare.com domain, managed by PM2 `cloudflared` process)

## Repository Layout
```
/Users/jakob/yardsale-finder/
├── backend/src/
│   ├── server.ts, app.ts
│   ├── config/index.ts          ← all env vars + TTLs
│   ├── db/index.ts              ← 6-table SQLite schema
│   ├── routes/auth.route.ts, sales.route.ts, user.route.ts
│   ├── middleware/auth.middleware.ts, error.middleware.ts
│   ├── services/
│   │   ├── sales.orchestrator.ts  ← 12 scrapers, 30s deadline, 4 concurrent
│   │   ├── geocoding.service.ts   ← Photon→Nominatim, US-biased, dual cache
│   │   ├── dedup.service.ts       ← SHA1 hash + 100m proximity merge
│   │   ├── cache.service.ts       ← NodeCache wrapper (500 keys max)
│   │   ├── distance.service.ts    ← Haversine
│   │   └── email.service.ts       ← Resend SDK
│   ├── scrapers/ (12 total)
│   ├── jobs/alert.job.ts          ← runs every 4h, email+push for saved searches
│   └── utils/crypto.ts            ← AES-256-GCM for FB cookie encryption
└── frontend/src/app/
    ├── app.routes.ts              ← auth guard, lazy-loaded auth routes
    ├── core/services/             ← auth, favorites, geocoding, geolocation,
    │                                 push-notification, sales-api, source-preferences,
    │                                 theme, user-sale-data, weather
    ├── core/interceptors/auth.interceptor.ts  ← withCredentials + 401 refresh
    ├── features/search/
    │   ├── state/search.store.ts  ← ALL app state as signals
    │   ├── search.component.ts    ← top-level shell
    │   └── components/
    │       ├── calendar-view/     ← 42-cell grid, weather emoji, date filter
    │       ├── filter-panel/      ← type, date, keywords, sources, sort
    │       ├── map-view/          ← MapLibre GL, clusters, route, pulsing dot
    │       ├── my-listings/       ← CRUD for user-submitted sales
    │       ├── results-list/      ← skeleton loaders, progress bar
    │       ├── route-bar/         ← OSRM routing, Google Maps link
    │       ├── sale-card/         ← thumbnail, badges, weather hint
    │       ├── sale-detail-drawer/← gallery, notes, going/attended
    │       ├── saved-searches/    ← save search, push toggle
    │       ├── search-bar/        ← address input + GPS + radius slider
    │       └── submit-sale/       ← modal form → POST /api/sales/submit
    └── features/settings/
        ├── fb-cookie/             ← upload FB session cookie
        └── data-sources/          ← toggle which scrapers are active
```

## Database Schema (6 tables, SQLite WAL mode)
| Table | Key Columns |
|---|---|
| `users` | id, email, password_hash, facebook_cookie_enc, fb_cookie_status, failed_login_attempts, locked_until, refresh_token_hash |
| `submitted_sales` | id, user_id→users, title, address, lat, lng, start_date, end_date, sale_type, description, image_url, created_at |
| `user_sale_data` | (user_id, sale_id) PK, notes, going(int), attended(int), updated_at |
| `saved_searches` | id, user_id→users, label, lat, lng, radius, last_notified_at, last_sale_ids(JSON) |
| `push_subscriptions` | id, user_id, endpoint UNIQUE, p256dh, auth |
| `geocode_cache` | cache_key PK, value(JSON), cached_at |

## API Routes
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | none | health check |
| POST | `/api/auth/register` | none | register (optional INVITE_CODE gate) |
| POST | `/api/auth/login` | none | login (JWT cookie, 10-attempt lockout) |
| POST | `/api/auth/refresh` | cookie | refresh access token |
| POST | `/api/auth/logout` | none | clear cookies |
| GET | `/api/sales` | optional | search sales (lat,lng,radius,noCache,…) |
| POST | `/api/sales/submit` | required | submit user sale (5/hr rate limit) |
| GET | `/api/user/me` | required | current user profile |
| GET/PUT | `/api/user/sale-data[/:id]` | required | notes/going/attended |
| GET/POST/DELETE | `/api/user/saved-searches[/:id]` | required | saved search CRUD |
| GET/PUT/DELETE | `/api/user/submissions[/:id]` | required | my listings CRUD |
| PUT | `/api/user/facebook-cookie` | required | store encrypted FB cookie |
| POST/DELETE | `/api/user/push-subscription` | required | Web Push subscription |
| GET | `/api/vapid-public-key` | none | VAPID public key |

## Scrapers (orchestrated in this order)
| # | Name | Source | Method | Cache TTL |
|---|---|---|---|---|
| 1 | submitted | local DB | SQL query | none |
| 2 | estatesales | estatesales.net API | JSON | 30m |
| 3 | gsalr | gsalr.com | Cheerio + schema.org | 30m |
| 4 | yardsalesearch | yardsalesearch.com/yss_events.jsp | Cheerio + schema.org | 30m |
| 5 | estatesalesorg | estatesales.org embedded JSON | Regex | 30m |
| 6 | craigslist | *.craigslist.org/search/gms | JSON-LD | 20m |
| 7 | maxsold | maxsold.com Next.js API | JSON | 30m |
| 8 | eventbrite | eventbrite.com | JSON-LD Event | 30m |
| 9 | auctionzip | auctionzip.com (API→HTML fallback) | JSON/Cheerio | 30m |
| 10 | ystm | yardsaletreasuremap.com | Cheerio | 30m |
| 11 | facebook | fb.com/marketplace (cookie req.) | Relay JSON | 30m |
| 12 | nextdoor | nextdoor.com (cookie req.) | __NEXT_DATA__ | 30m |

**Orchestrator limits:** 4 concurrent, 30s global deadline, 45s per-scraper timeout

## Geocoding
- **Primary:** Photon (photon.komoot.io) — no rate limit, US-biased (lat=39.5, lon=-98.35)
- **Fallback:** Nominatim (nominatim.openstreetmap.org) — 500ms queue, countrycodes=us, 429→10m backoff
- **Cache:** in-memory (NodeCache) + SQLite geocode_cache, 24h TTL for both

## Key Environment Variables
```
PORT=3000                    # Express port
JWT_SECRET=<64-char hex>     # JWT signing
ENCRYPTION_KEY=<64-char hex> # AES-256-GCM for FB cookies
DB_PATH=./yardly.db          # SQLite path
ALLOWED_ORIGIN=<url>         # CORS whitelist
ESTATESALES_API_KEY=         # optional
VAPID_PUBLIC_KEY/PRIVATE_KEY # Web Push (optional)
RESEND_API_KEY=              # Email alerts (optional)
FACEBOOK_COOKIE=             # c_user=…; xs=…; datr=…; sb=…
```

## Auth System
- **Tokens:** JWT access (15m, httpOnly cookie) + refresh (7d, httpOnly cookie)
- **Security:** bcrypt 12 rounds, 10-attempt lockout (15m), AES-256-GCM FB cookie encryption
- **Frontend:** `authInterceptor` adds `withCredentials: true` to all `/api` requests, auto-refreshes on 401

## Frontend State (SearchStore — Angular signals)
- `searchParams` — lat, lng, radius, startDate, endDate, type, keywords, sortBy, excludedSources
- `sales` — raw results from API
- `filteredSales` (computed) — applies favorites/going/attended/calendar/source/keyword/type/date/sort
- `loading`, `error`, `sourceErrors`, `locationReady`
- `selectedSaleId`, `hoveredSaleId`
- `showFavoritesOnly`, `showGoingOnly`, `showAttendedOnly`
- `selectedCalendarDate` — YYYY-MM-DD, filters filteredSales to that day
- `routeSaleIds`, `routeStats` — route planning

## CSS / Theme System
- All colors, shadows, radii as CSS custom properties in `:root` and `body.dark-theme`
- Primary green: `#2E7D32` (light) / `#66BB6A` (dark)
- Accent orange: `#F57F17` (light) / `#FFB300` (dark)
- ThemeService: toggles `body.dark-theme` class + persists to `localStorage['theme']`

## Map (MapLibre GL)
- **Tile source:** openfreemap.org (free, no API key)
- **Clusters:** green circles, zoom-to-cluster on click
- **User dot:** canvas-animated pulsing dot via `addImage` with custom `render()` fn
- **Route:** OSRM (router.project-osrm.org) → GeoJSON LineString on map + Google Maps link
- **Popup:** sale preview on hover (image, type, title, date)

## Weather (Open-Meteo)
- No API key, 14-day forecast, `temperature_unit: fahrenheit`
- WMO → emoji: `≤1=☀️ ≤3=⛅ ≤48=🌫️ ≤67=🌧️ ≤77=❄️ ≤82=🌦️ else=⛈️`
- 5-min in-memory cache per location

## Deployment Commands (from local Mac)
```bash
# Backend
cd /Users/jakob/yardsale-finder/backend && npx tsc
rsync -az --delete backend/dist/ polybot:/home/pi/yardly/backend/dist/

# Frontend
cd /Users/jakob/yardsale-finder/frontend && npm run build
rsync -az --delete frontend/dist/yardsale-finder/browser/ polybot:/home/pi/yardly/frontend/

# Restart
ssh polybot "pm2 reload yardly"
ssh polybot "pm2 logs yardly --nostream --lines 10"
```

## Known Quirks & Non-Obvious Facts
- PM2 process is `yardly`, not `backend` — `pm2 reload backend` will fail
- DB on Pi is at `/home/pi/yardly/yardly.db` (not `backend/yardly.db`)
- The `noCache=1` query param bypasses the 15-min merged results cache
- Photon geocoder defaults to US center (39.5, -98.35) bias to avoid Australian results
- Facebook/Nextdoor scrapers almost always time out without a valid session cookie
- Dedup proximity threshold: 0.001 degrees (~100m); no date matching required
- Angular bundle has one pre-existing budget warning (506KB vs 500KB) — not an error
- Sale card `--i` CSS var is capped at 14 for stagger animation performance
- Calendar uses `store.sales()` (not `filteredSales()`) so all sale dates populate cells
- The `submitted` event from SubmitSaleComponent calls `store.search(true)` (noCache) so new sales appear immediately
