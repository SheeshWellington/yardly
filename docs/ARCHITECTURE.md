# Yardly — Architecture & Technical Documentation
> Last updated: 2026-05-14

---

## Table of Contents
1. [System Overview](#1-system-overview)
2. [Architecture Diagram](#2-architecture-diagram)
3. [Data Flow Diagrams](#3-data-flow-diagrams)
4. [Backend Architecture](#4-backend-architecture)
5. [Frontend Architecture](#5-frontend-architecture)
6. [Database Design](#6-database-design)
7. [Authentication & Security](#7-authentication--security)
8. [Scraper System](#8-scraper-system)
9. [Geocoding Pipeline](#9-geocoding-pipeline)
10. [Deduplication System](#10-deduplication-system)
11. [Caching Architecture](#11-caching-architecture)
12. [Map & Routing System](#12-map--routing-system)
13. [Notification System](#13-notification-system)
14. [State Management](#14-state-management)
15. [External Dependencies](#15-external-dependencies)
16. [Infrastructure & Deployment](#16-infrastructure--deployment)

---

## 1. System Overview

Yardly is a full-stack web application that aggregates yard sale, garage sale, and estate sale listings from 11+ public sources, presents them on an interactive map with list/calendar views, and allows users to manage personal tracking, submit their own sales, and receive alerts for new listings near saved locations.

**Key Design Decisions:**
- **Single-server monolith** — both API and static frontend served from one Node.js process
- **SQLite over PostgreSQL** — fits Raspberry Pi constraints; WAL mode handles concurrent reads adequately at small scale
- **Scraping over paid APIs** — only one data source (EstateSales.net) offers an API; all others require HTML scraping
- **Angular signals over NgRx** — Angular 17 native signals eliminate RxJS store boilerplate
- **No build-time environment injection** — both environments use `/api` (relative), proxy handles dev routing

---

## 2. Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              USER'S BROWSER                                  │
│                                                                               │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                    Angular 17 SPA (standalone components)             │   │
│  │                                                                        │   │
│  │  ┌─────────────┐  ┌──────────────┐  ┌───────────────┐  ┌──────────┐ │   │
│  │  │  SearchBar   │  │ FilterPanel  │  │  ResultsList  │  │ MapView  │ │   │
│  │  │  (address,   │  │ (type, date, │  │  (sale cards, │  │(MapLibre,│ │   │
│  │  │   GPS, radius│  │  keywords,   │  │   skeleton,   │  │ clusters,│ │   │
│  │  │   slider)    │  │   sources,   │  │   route bar)  │  │  routing,│ │   │
│  │  └──────┬───────┘  │   sort)      │  └───────┬───────┘  │  popup)  │ │   │
│  │         │          └──────┬───────┘          │          └────┬─────┘ │   │
│  │         └─────────────────┴──────────────────┴───────────────┘       │   │
│  │                                    │                                   │   │
│  │                           ┌────────▼────────┐                         │   │
│  │                           │   SearchStore    │                         │   │
│  │                           │  (Angular signals│                         │   │
│  │                           │   — single source│                         │   │
│  │                           │   of truth)      │                         │   │
│  │                           └────────┬────────┘                         │   │
│  │                                    │                                   │   │
│  │   ┌────────────────────────────────┼─────────────────────────────┐   │   │
│  │   │              Core Services     │                              │   │   │
│  │   │  ┌──────────┐ ┌────────────┐  │  ┌──────────┐ ┌──────────┐ │   │   │
│  │   │  │SalesApi  │ │ Auth       │  │  │Favorites │ │UserSale  │ │   │   │
│  │   │  │Service   │ │ Service    │  │  │Service   │ │DataSvc   │ │   │   │
│  │   │  │(HTTP GET │ │(JWT cookie,│  │  │(localStorage│ │(notes,  │ │   │   │
│  │   │  │/api/sales│ │ refresh)   │  │  │ + Set<id>)│ │ going,  │ │   │   │
│  │   │  └────┬─────┘ └─────┬──────┘  │  └──────────┘ │ attended)│ │   │   │
│  │   │       │              │          │               └──────────┘ │   │   │
│  │   │  ┌────▼─────┐ ┌─────▼──────┐  │  ┌──────────┐ ┌──────────┐ │   │   │
│  │   │  │Weather   │ │Geolocation │  │  │Theme     │ │Push      │ │   │   │
│  │   │  │Service   │ │Service     │  │  │Service   │ │Notif.Svc │ │   │   │
│  │   │  │(OpenMeteo│ │(browser GPS│  │  │(CSS vars,│ │(VAPID +  │ │   │   │
│  │   │  │ 14-day)  │ │ 10s timeout│  │  │ localStorage│ │ sw.js)  │ │   │   │
│  │   │  └──────────┘ └────────────┘  │  └──────────┘ └──────────┘ │   │   │
│  │   └────────────────────────────────┘                              │   │   │
│  │                                    │                              │   │   │
│  │                    ┌───────────────▼──────────────┐              │   │   │
│  │                    │       Auth Interceptor        │              │   │   │
│  │                    │ withCredentials=true on /api/ │              │   │   │
│  │                    │ auto-retry with /auth/refresh │              │   │   │
│  │                    └───────────────┬──────────────┘              │   │   │
│  └────────────────────────────────────┼─────────────────────────────┘   │   │
└───────────────────────────────────────┼─────────────────────────────────┘   │
                                        │ HTTPS (Cloudflare Tunnel)             │
                            ┌───────────▼──────────────┐                       │
                            │    Cloudflare Network     │                       │
                            │  (TLS termination, DDoS   │                       │
                            │   protection, trycloudflare│                      │
                            │   .com domain)            │                       │
                            └───────────┬──────────────┘                       │
                                        │ HTTP localhost:3000                    │
┌───────────────────────────────────────┼──────────────────────────────────────┐
│                        RASPBERRY PI 4 │                                       │
│                                       │                                       │
│  ┌────────────────────────────────────▼──────────────────────────────────┐   │
│  │                         PM2 Process: "yardly"                          │   │
│  │                                                                         │   │
│  │  ┌──────────────────────────────────────────────────────────────────┐  │   │
│  │  │                    Express.js Application                         │  │   │
│  │  │                                                                    │  │   │
│  │  │  Middleware Stack:                                                  │  │   │
│  │  │  Helmet (CSP/HSTS) → CORS → Cookie-Parser → JSON → Rate-Limit     │  │   │
│  │  │                                                                    │  │   │
│  │  │  ┌──────────────┐  ┌──────────────┐  ┌─────────────────────────┐ │  │   │
│  │  │  │ /api/auth/*  │  │ /api/user/*  │  │      /api/sales/*       │ │  │   │
│  │  │  │              │  │              │  │                          │ │  │   │
│  │  │  │ register     │  │ me           │  │ GET  /api/sales          │ │  │   │
│  │  │  │ login        │  │ sale-data    │  │   ↓ querySchema (zod)   │ │  │   │
│  │  │  │ refresh      │  │ saved-search │  │   ↓ optionalAuth        │ │  │   │
│  │  │  │ logout       │  │ submissions  │  │   ↓ getUserFBCookie      │ │  │   │
│  │  │  │              │  │ facebook-    │  │   ↓ findSales()          │ │  │   │
│  │  │  │ requireAuth: │  │   cookie     │  │                          │ │  │   │
│  │  │  │  JWT verify  │  │ push-sub     │  │ POST /api/sales/submit   │ │  │   │
│  │  │  │  cookie read │  │              │  │   ↓ requireAuth          │ │  │   │
│  │  │  └──────────────┘  └──────────────┘  │   ↓ rateLimit (5/hr)   │ │  │   │
│  │  │                                       │   ↓ forwardGeocode      │ │  │   │
│  │  │                                       │   ↓ INSERT DB           │ │  │   │
│  │  │                                       └─────────────────────────┘ │  │   │
│  │  │                                                                    │  │   │
│  │  │  Static Files: Angular SPA (dist/frontend/) + SPA fallback         │  │   │
│  │  └──────────────────────────────────────────────────────────────────┘  │   │
│  │                                                                         │   │
│  │  ┌──────────────────────────────────────────────────────────────────┐  │   │
│  │  │                    Sales Orchestrator                              │  │   │
│  │  │                                                                    │  │   │
│  │  │  findSales(params, fbCookie?, noCache?)                            │  │   │
│  │  │     │                                                              │  │   │
│  │  │     ├─ Check merged cache (NodeCache, 15m TTL)                     │  │   │
│  │  │     ├─ reverseGeocode(lat, lng) → {zip, city, state}               │  │   │
│  │  │     │                                                              │  │   │
│  │  │     └─ Spawn 12 scrapers (max 4 concurrent, 30s global deadline)   │  │   │
│  │  │          │                                                         │  │   │
│  │  │    ┌─────┼──────────────────────────────────────┐                 │  │   │
│  │  │    │     │  Scrapers (in priority order)         │                 │  │   │
│  │  │    │  ┌──▼───────┐ ┌──────────┐ ┌────────────┐  │                 │  │   │
│  │  │    │  │submitted │ │  gsalr   │ │yardsalesrch│  │                 │  │   │
│  │  │    │  │(DB query)│ │(Cheerio) │ │ (Cheerio)  │  │                 │  │   │
│  │  │    │  └──────────┘ └──────────┘ └────────────┘  │                 │  │   │
│  │  │    │  ┌──────────┐ ┌──────────┐ ┌────────────┐  │                 │  │   │
│  │  │    │  │estatesorg│ │craigslist│ │  maxsold   │  │                 │  │   │
│  │  │    │  │(embedded │ │(JSON-LD) │ │ (Next.js)  │  │                 │  │   │
│  │  │    │  │  JSON)   │ └──────────┘ └────────────┘  │                 │  │   │
│  │  │    │  └──────────┘ ┌──────────┐ ┌────────────┐  │                 │  │   │
│  │  │    │               │eventbrite│ │ auctionzip │  │                 │  │   │
│  │  │    │               │(JSON-LD) │ │(API→HTML)  │  │                 │  │   │
│  │  │    │               └──────────┘ └────────────┘  │                 │  │   │
│  │  │    │  ┌──────────┐ ┌──────────┐ ┌────────────┐  │                 │  │   │
│  │  │    │  │   ystm   │ │facebook  │ │  nextdoor  │  │                 │  │   │
│  │  │    │  │(Cheerio) │ │(Relay JS)│ │(__NEXT_DATA│  │                 │  │   │
│  │  │    │  └──────────┘ └──────────┘ └────────────┘  │                 │  │   │
│  │  │    └─────────────────────────────────────────────┘                 │  │   │
│  │  │          │                                                         │  │   │
│  │  │          ├─ deduplicateSales() [SHA1 + 100m proximity]             │  │   │
│  │  │          ├─ filter by radius + sort by distance                    │  │   │
│  │  │          └─ cache result (NodeCache, 15m TTL)                      │  │   │
│  │  └──────────────────────────────────────────────────────────────────┘  │   │
│  │                                                                         │   │
│  │  ┌─────────────────────────┐  ┌────────────────────────────────────┐  │   │
│  │  │   Geocoding Service      │  │         Alert Job (every 4h)       │  │   │
│  │  │                          │  │                                    │  │   │
│  │  │  Photon (primary)        │  │  1. Query all saved_searches        │  │   │
│  │  │    photon.komoot.io       │  │  2. findSales() for each           │  │   │
│  │  │    US-biased (39.5,-98.3) │  │  3. Diff against last_sale_ids     │  │   │
│  │  │    5 concurrent max       │  │  4. Send email (Resend)            │  │   │
│  │  │                          │  │  5. Send push (web-push + VAPID)   │  │   │
│  │  │  Nominatim (fallback)     │  │  6. Update last_notified_at        │  │   │
│  │  │    openstreetmap.org      │  └────────────────────────────────────┘  │   │
│  │  │    500ms queue, US only   │                                          │   │
│  │  │    10m backoff on 429     │  ┌────────────────────────────────────┐  │   │
│  │  │                          │  │      SQLite Database (WAL mode)     │  │   │
│  │  │  Cache:                   │  │   /home/pi/yardly/yardly.db        │  │   │
│  │  │    NodeCache (in-mem)     │  │                                    │  │   │
│  │  │    geocode_cache (SQLite) │  │  users  submitted_sales            │  │   │
│  │  │    24h TTL both layers    │  │  user_sale_data  saved_searches    │  │   │
│  │  └─────────────────────────┘  │  push_subscriptions  geocode_cache  │  │   │
│  │                                └────────────────────────────────────┘  │   │
│  └─────────────────────────────────────────────────────────────────────────┘   │
│                                                                                 │
│  PM2 Process: "cloudflared"  →  Cloudflare Tunnel (public HTTPS access)        │
└─────────────────────────────────────────────────────────────────────────────────┘

EXTERNAL SERVICES (no accounts required unless noted)
┌─────────────────┐  ┌─────────────────┐  ┌──────────────────┐  ┌────────────┐
│  Photon Geocoder │  │  Nominatim OSM  │  │   Open-Meteo     │  │    OSRM    │
│ photon.komoot.io │  │openstreetmap.org│  │ api.open-meteo   │  │router.proj │
│  (no key needed) │  │  (no key needed)│  │   .com           │  │ ect-osrm   │
│  forward+reverse │  │  forward+reverse│  │  14-day forecast │  │ .org/route │
│  US location bias│  │  countrycodes=us│  │  no key needed   │  │ /v1/driving│
└─────────────────┘  └─────────────────┘  └──────────────────┘  └────────────┘
┌─────────────────┐  ┌─────────────────┐  ┌──────────────────┐
│   OpenFreeMap    │  │     Resend       │  │  Web Push APIs   │
│ tiles.openfreemap│  │  resend.com      │  │  (browser native)│
│      .org        │  │  (API key reqd.) │  │  VAPID keys reqd.│
│  vector map tiles│  │  email delivery  │  │  push.sub.endpt  │
│  (no key needed) │  │  HTML templates  │  │  per user/device │
└─────────────────┘  └─────────────────┘  └──────────────────┘
```

---

## 3. Data Flow Diagrams

### 3.1 — Sale Search Request Flow

```
User types address / browser provides GPS
          │
          ▼
  GeolocationService OR GeocodingService (Nominatim)
          │ {lat, lng}
          ▼
  SearchStore.setLocation(lat, lng)
  SearchStore.search(noCache?)
          │
          ▼
  SalesApiService.getSales(params, disabledSources, noCache)
  → GET /api/sales?lat=&lng=&radius=&[noCache=1]
          │
          ▼  Express (optionalAuth middleware)
  sales.route.ts GET handler
          │
          ▼
  sales.orchestrator.findSales(params, fbCookie?, noCache?)
          │
    ┌─────┴─────────────────────┐
    │                           │
    ▼                           ▼
  NodeCache hit?          reverseGeocode(lat, lng)
    YES → return cached      Photon → {zip, city, state}
    NO  → continue ──────────────────────────────────────┐
                                                         │
                           ┌─────────────────────────────▼──┐
                           │  Spawn scrapers (max 4 at once) │
                           │                                  │
                           │  Each scraper:                   │
                           │  1. Check own scraper cache      │
                           │     (NodeCache, 20-30m TTL)      │
                           │  2. Fetch from target site       │
                           │     (Cheerio / JSON-LD / JSON)   │
                           │  3. Parse → RawSale[]            │
                           │  4. forwardGeocode if no coords  │
                           │  5. Push to partialRaw[]         │
                           └──────────────────┬───────────────┘
                                              │
                          After 30s deadline OR all done
                                              │
                                              ▼
                                  deduplicateSales(partialRaw)
                                  SHA1(normalizedAddress|startDate)
                                  + 100m spatial proximity fallback
                                  → Sale[] with merged sources[]
                                              │
                                              ▼
                                  Filter: distance ≤ radius
                                  Sort: by distance (default)
                                  Add: haversine distance field
                                              │
                                              ▼
                                  Cache to NodeCache (15m)
                                              │
                                              ▼
                                  Return { sales: Sale[], errors: string[] }
          │
          ▼  (back in browser)
  SearchStore: sales.set(response.sales)
  filteredSales (computed) re-evaluates:
    → apply type/date/keyword/source/favorites/going/attended/calendar filters
    → sort by distance or startDate
          │
          ▼
  ResultsListComponent renders sale cards
  MapViewComponent updates GeoJSON source → MapLibre re-renders clusters
```

### 3.2 — Authentication Flow

```
  User submits login form
          │
          ▼
  AuthService.login(email, password)
  → POST /api/auth/login
          │
          ▼  auth.route.ts
  Validate credentials (bcrypt 12 rounds)
  Check failed_login_attempts < 10 and not locked_until
          │
     ┌────┴───────────────────┐
     │                        │
  FAIL                     SUCCESS
  increment attempts        Reset failed_login_attempts = 0
  if ≥10: lock 15m          Sign JWT access (15m)
  return 401                Sign JWT refresh (7d)
                            Set httpOnly cookies:
                              access_token (15m)
                              refresh_token (7d)
                            Return { user: {id, email, fbCookieStatus} }
          │
          ▼
  AuthService stores User in signal
  Router navigates to '/'

  (Later — any /api request)
          │
  authInterceptor.clone({withCredentials: true})
          │
  If 401 returned:
    POST /api/auth/refresh (withCredentials)
          │
     ┌────┴──────────────────┐
     │                       │
  FAIL (expired refresh)   SUCCESS
  navigate to /login         New access_token cookie set
                             Retry original request
```

### 3.3 — Sale Submission Flow

```
  User opens "Add a Sale" modal (visible only if auth.isLoggedIn())
          │
          ▼
  SubmitSaleComponent: fills form (title, address, dates, type, desc)
          │
  submit() → POST /api/sales/submit  {title, address, startDate, ...}
          │
          ▼  sales.route.ts (requireAuth)
  Zod validation
  Rate limit: ≤5 submissions per user per hour
          │
          ▼
  forwardGeocode(address)
    → Photon (US-biased) → {lat, lng}
    → Nominatim fallback if needed
    → 422 if address cannot be geocoded
          │
          ▼
  INSERT INTO submitted_sales (id=UUID, user_id, ...)
          │
          ▼
  Return { id, message: 'Sale submitted successfully.' }
          │
  (in browser)
  success signal → show success state for 1.2s
  submitted.emit() → parent calls:
    closeSubmitSaleModal()
    store.search(true)   ← noCache=true bypasses 15m cache
          │
          ▼
  Fresh search results include new community submission
  Sale appears with teal "Community" badge
```

---

## 4. Backend Architecture

### 4.1 Express Application Stack

```
server.ts
├── app.ts (Express instance configuration)
│   ├── trust proxy: 1              (Cloudflare X-Forwarded-For)
│   ├── helmet()                    (CSP, HSTS, X-Frame, referrer)
│   ├── cors()                      (Cloudflare tunnel regex + ALLOWED_ORIGIN)
│   ├── cookieParser()
│   ├── express.json({ limit: 16kb })
│   ├── rateLimit (30 req/min on /api/sales)
│   ├── /api/health                 (GET)
│   ├── /api/auth                   (auth.route.ts)
│   ├── /api/vapid-public-key       (publicRouter from user.route.ts)
│   ├── /api/user                   (user.route.ts, all requireAuth)
│   ├── /api/sales                  (sales.route.ts, optionalAuth / requireAuth)
│   ├── express.static(../frontend) (Angular SPA)
│   ├── * → index.html              (SPA fallback)
│   └── errorMiddleware()           (global error handler → 500)
└── startAlertJob()                 (starts 4h interval after 5m delay)
```

### 4.2 File Structure & Responsibilities

| File | Lines | Responsibility |
|---|---|---|
| `server.ts` | ~20 | Process startup, port binding |
| `app.ts` | ~80 | Middleware stack, route registration, static files |
| `config/index.ts` | ~50 | All env var defaults, cache TTLs, Nominatim settings |
| `db/index.ts` | ~80 | SQLite init, WAL mode, 6-table schema, WAL checkpoint |
| `routes/auth.route.ts` | ~130 | register, login (lockout), refresh, logout |
| `routes/sales.route.ts` | ~85 | GET /sales + POST /sales/submit |
| `routes/user.route.ts` | ~180 | All user CRUD (profile, FB cookie, sale data, searches, submissions, push) |
| `middleware/auth.middleware.ts` | ~36 | requireAuth, optionalAuth (JWT cookie) |
| `middleware/error.middleware.ts` | ~10 | Global error handler |
| `services/sales.orchestrator.ts` | ~160 | 12-scraper orchestration, dedup, cache, deadline |
| `services/geocoding.service.ts` | ~250 | Photon + Nominatim, dual-layer cache |
| `services/dedup.service.ts` | ~63 | SHA1 + spatial merge |
| `services/cache.service.ts` | ~15 | NodeCache wrapper |
| `services/distance.service.ts` | ~15 | Haversine formula |
| `services/email.service.ts` | ~50 | Resend SDK HTML email |
| `jobs/alert.job.ts` | ~80 | 4h saved-search alert job |
| `utils/crypto.ts` | ~30 | AES-256-GCM encrypt/decrypt |
| `utils/facebook-validator.ts` | ~15 | Structural cookie validation |
| `scrapers/*.scraper.ts` | ~1800 total | 12 scraper implementations |

### 4.3 Security Model

```
Layer 1: Network
  Cloudflare → TLS termination, DDoS protection
  Nginx (optional local) → HTTPS on LAN

Layer 2: Express
  Helmet → CSP prevents XSS, HSTS enforces HTTPS
  CORS → whitelist + Cloudflare tunnel regex
  Rate limiting → 30 req/min sales, 5/15min auth
  JSON size limit → 16KB prevents payload attacks

Layer 3: Authentication
  httpOnly cookies → XSS cannot steal tokens
  sameSite=strict → CSRF protection
  JWT (15m access, 7d refresh) → short exposure window
  Bcrypt 12 rounds → ~250ms hashing delay
  Account lockout → 10 attempts → 15m lock

Layer 4: Data
  Zod validation → all inputs validated before DB/geocode
  Parameterized queries (better-sqlite3) → no SQL injection
  AES-256-GCM → Facebook cookies encrypted at rest
  Ownership checks → submissions/:id validates user_id
  Per-user rate limits → 5 submissions/hour
```

---

## 5. Frontend Architecture

### 5.1 Angular Application Structure

```
main.ts
└── AppComponent (app-root)
    └── RouterOutlet
        ├── /login → LoginComponent (lazy)
        ├── /register → RegisterComponent (lazy)
        └── / → SearchComponent (auth guarded)
            │
            ├── app-search-bar         (address geocoding, GPS, radius)
            ├── app-filter-panel       (filters → store.updateParams())
            ├── app-results-list       (sale cards, skeletons, empty state)
            │   ├── app-sale-card × N
            │   ├── app-empty-state
            │   └── app-route-bar
            ├── app-map-view           (MapLibre GL, clusters, routing)
            ├── app-calendar-view      (42-cell grid, weather, date filter)
            ├── app-sale-detail-drawer (gallery, notes, going/attended)
            ├── app-fb-cookie          (FB cookie upload modal)
            ├── app-data-sources       (source toggle modal)
            ├── app-submit-sale        (new sale submission modal)
            ├── app-saved-searches     (saved search CRUD + push toggle)
            └── app-my-listings        (user's submitted sales CRUD)
```

### 5.2 Signal Architecture (SearchStore)

```
SearchStore (Injectable, providedIn: 'root')
│
├── WRITABLE SIGNALS
│   ├── searchParams: signal<SearchParams>
│   │     { lat, lng, radius, startDate, endDate, type, keywords, sortBy, excludedSources }
│   ├── sales: signal<Sale[]>            (raw API results)
│   ├── loading: signal<boolean>
│   ├── error: signal<string | null>
│   ├── sourceErrors: signal<string[]>
│   ├── selectedSaleId: signal<string | null>
│   ├── hoveredSaleId: signal<string | null>
│   ├── locationReady: signal<boolean>
│   ├── showFavoritesOnly: signal<boolean>
│   ├── showGoingOnly: signal<boolean>
│   ├── showAttendedOnly: signal<boolean>
│   ├── selectedCalendarDate: signal<string | null>
│   ├── routeSaleIds: signal<string[]>
│   └── routeStats: signal<{distance, duration} | null>
│
├── COMPUTED SIGNALS
│   ├── filteredSales: computed(() => {
│   │     let list = sales()
│   │     if showFavoritesOnly → filter to favorites.ids
│   │     if showGoingOnly → filter to userSaleData going=true
│   │     if showAttendedOnly → filter to attended=true AND sale is past
│   │     if sourceErrors → exclude failed sources
│   │     if searchParams.type → filter by saleType
│   │     if selectedCalendarDate → filter to sales overlapping that date
│   │     else if startDate/endDate → filter by date range
│   │     if keywords → filter by title/description/address match
│   │     sort by distance or startDate
│   │     return list
│   │   })
│   ├── selectedSale: computed(() => sales().find(s => s.id === selectedSaleId()))
│   ├── routeSales: computed(() => routeSaleIds().map(id => sales().find...))
│   └── availableSources: computed(() => [...new Set(sales().flatMap(s => s.sources))])
│
└── METHODS
    ├── search(noCache?)    → SalesApiService.getSales() → sales.set()
    ├── setLocation(lat,lng)→ updateParams + locationReady=true
    ├── updateParams(partial)
    ├── selectSale(id)
    ├── hoverSale(id)
    ├── toggleFavorite(id)  → FavoritesService.toggle()
    ├── toggleRoute(id)     → routeSaleIds push/filter
    ├── clearRoute()
    ├── clearAllFilters()
    └── setRouteStats(stats)
```

### 5.3 Component Communication Pattern

```
                    SearchComponent (shell)
                         │
               store = inject(SearchStore)
                         │
        ┌────────────────┼────────────────┐
        │                │                │
  [store]           [store]          [store]
    ▼                  ▼                  ▼
FilterPanel       ResultsList         MapView
(click)→           (click)→          (event)→
store.update()     store.select()    store.hover()
store.search()     store.hover()     store.select()
```

All components receive `store` as an `@Input()`. Components never communicate directly with each other — all state flows through the store. Events emitted from child components are handled by the parent (SearchComponent) which delegates to the store.

---

## 6. Database Design

### 6.1 Entity Relationship Diagram

```
users
├── id (PK, UUID)
├── email (UNIQUE)
├── password_hash
├── facebook_cookie_enc (AES-256-GCM encrypted)
├── fb_cookie_status: 'none'|'valid'|'expired'|'invalid'
├── failed_login_attempts
├── locked_until (nullable timestamp)
├── refresh_token_hash (nullable)
└── created_at
    │
    ├─(1:N)─────────────────────────────────────────────────────┐
    │                                                            │
    ▼                                                            ▼
submitted_sales                                          saved_searches
├── id (PK, UUID)                                       ├── id (PK, UUID)
├── user_id → users.id                                  ├── user_id → users.id
├── title, address                                       ├── label
├── lat, lng (geocoded)                                  ├── lat, lng, radius
├── start_date, end_date                                 ├── last_notified_at
├── sale_type, description                               ├── last_sale_ids (JSON[])
└── image_url, created_at                                └── created_at
                                                                │
                                                         ┌──────┘
                                                         │
                                                    (used by alert job)
                                                    to find new sales
                                                    and trigger notifications

user_sale_data (composite PK: user_id + sale_id)
├── user_id → users.id (soft ref — sale_id is a computed hash, not FK)
├── sale_id  (SHA1 hash of address+date from dedup service)
├── notes (text, up to 2000 chars)
├── going (0|1 bool)
├── attended (0|1 bool)
└── updated_at

push_subscriptions
├── id (PK, UUID)
├── user_id → users.id
├── endpoint (UNIQUE — Web Push service URL)
├── p256dh (encryption public key)
├── auth (auth secret)
└── created_at

geocode_cache (standalone, no FK)
├── cache_key (PK — "forward:address" or "reverse:lat:lng")
├── value (JSON: {lat,lng} or {zip,city,state,displayName})
└── cached_at
```

### 6.2 Important Design Notes

- **sale_id in user_sale_data** is NOT a foreign key to any table. It is the SHA1 hash `sha1(normalize(address) + '|' + startDate)[:16]` generated by the dedup service. Sales from scrapers are ephemeral; only the hash is stored. If a scraped sale disappears and reappears, its notes are preserved automatically.
- **SQLite WAL mode** allows concurrent reads while writes lock only during commit — essential since the alert job reads while Express handles requests.
- **JSON storage** (`last_sale_ids`) keeps a rolling window of the last 500 notified sale IDs in a plain text JSON column to avoid an extra join table.

---

## 7. Authentication & Security

### 7.1 JWT Cookie Flow

```
                access_token cookie (15m, httpOnly, sameSite=strict)
                refresh_token cookie (7d, httpOnly, sameSite=strict)

Client                              Server
──────                              ──────
Login form                          POST /api/auth/login
  │                                   bcrypt.compare()
  │                                   jwt.sign({ sub: userId }, secret, { expiresIn: '15m' })
  │                                   jwt.sign({ sub: userId, type: 'refresh' }, secret, { expiresIn: '7d' })
  │  ← Set-Cookie: access_token        Set-Cookie: access_token=JWT; httpOnly; sameSite=strict
  │  ← Set-Cookie: refresh_token       Set-Cookie: refresh_token=JWT; httpOnly; sameSite=strict

(Normal request)
Any /api request                    requireAuth middleware
  │  Cookie: access_token=JWT  →      jwt.verify(token, config.jwtSecret)
  │                                   req.userId = payload.sub
  │  ← 200 OK

(Expired access token)
  │  Cookie: access_token=expired →  requireAuth → 401
  │
  authInterceptor catches 401
  POST /api/auth/refresh
  │  Cookie: refresh_token=JWT  →    jwt.verify(refresh token)
  │                                   Issue new access_token cookie
  │  ← 200 OK + new Set-Cookie
  │
  Retry original request
```

### 7.2 Security Hardening Checklist

| Concern | Implementation |
|---|---|
| XSS | httpOnly cookies (JS cannot read tokens); Helmet CSP |
| CSRF | sameSite=strict cookies; credentials only on /api |
| SQL Injection | better-sqlite3 parameterized statements |
| Brute Force | 10-attempt lockout, 5-attempt rate limit per 15m |
| Data at Rest | AES-256-GCM for Facebook cookies |
| Password Storage | bcrypt, 12 rounds (~250ms) |
| Header Security | Helmet (HSTS, X-Frame-Options, Referrer-Policy, CSP) |
| Payload Bombs | JSON body limit 16KB |
| DDoS | Cloudflare network layer + express-rate-limit |
| CORS | Strict whitelist; credentials=true prevents wildcards |

---

## 8. Scraper System

### 8.1 Scraper Interface

Every scraper implements:
```typescript
interface Scraper {
  name: string;
  scrape(params: SearchParams, geo: GeoLocation, cookie?: string): Promise<RawSale[]>;
}
```

`RawSale` extends `Sale` minus `id`, `distance`, and `sources`, plus adds `source: string`.

### 8.2 Parsing Techniques by Scraper

| Scraper | Parse Method | Coords | Notes |
|---|---|---|---|
| submitted | SQL query | from DB | instant, no HTTP |
| estatesales | REST JSON | embedded | requires API key |
| gsalr | Cheerio → schema.org microdata | geocoded | session cookie rotation |
| yardsalesearch | Cheerio → schema.org + itemprop lat/lng | embedded | most reliable |
| estatesalesorg | Regex → `window.pageData.listings=` | embedded | embedded JSON blob |
| craigslist | JSON-LD `<script id="ld_searchpage_results">` | embedded | 50-state region map |
| maxsold | Next.js `_next/data/{buildId}/` API | embedded | build ID cached 1h |
| eventbrite | JSON-LD Event schema | embedded | runs two queries (garage + estate) |
| auctionzip | JSON API (often 403) → Cheerio fallback | geocoded | dual-mode scraper |
| ystm | Cheerio → `[class*="sale"]` | geocoded | Firebase-backed, no public API |
| facebook | Relay JSON store regex parsing | city-level geocoded | requires fresh session cookie |
| nextdoor | `__NEXT_DATA__` JSON tree walk | geocoded | requires Nextdoor session cookie |

### 8.3 Orchestrator Concurrency Model

```
t=0      Submit all 12 scraper tasks to slot queue
         MAX_CONCURRENT = 4

         Slots: [1][2][3][4]

t=0ms    Slot 1: submitted  → instant (DB query ~1ms)
         Slot 2: estatesales → instant (no key, returns [])
         Slot 3: gsalr       → ~15s
         Slot 4: yardsalesearch → ~15s

t=~1ms   submitted finishes → Slot 1 freed
         Slot 1: estatesalesorg → ~10s

t=~2ms   estatesales finishes → Slot 2 freed
         Slot 2: craigslist → ~5-25s

         ... and so on until all done or 30s global deadline

t=30s    Global deadline fires
         Return whatever partial results exist in partialRaw[]
         Dedup → filter → cache → respond

t≤45s    Each individual scraper is killed after 45s
         (This timeout > 30s global so scrapers keep running
          until the deadline rather than being killed early)
```

---

## 9. Geocoding Pipeline

### 9.1 Forward Geocoding (address → coordinates)

```
forwardGeocode("123 Main St, Springfield IL 62701")
     │
     ├─ Check in-memory NodeCache
     │    key: "forward:123 main st, springfield il 62701"
     │    HIT → return immediately
     │
     ├─ Check SQLite geocode_cache
     │    FOUND → warm in-memory cache + return
     │
     ├─ Call Photon API
     │    GET photon.komoot.io/api/?q=address&limit=1&lat=39.5&lon=-98.35
     │    (39.5,-98.35 = geographic center of contiguous US)
     │    Timeout: 10s, keep-alive TLS pooling (max 20 sockets)
     │    SUCCESS → cache both layers (24h) + return
     │
     └─ Call Nominatim (if Photon fails and not in backoff)
          Queue: 500ms minimum interval between calls
          GET nominatim.openstreetmap.org/search?q=address&format=json&limit=1&countrycodes=us
          Timeout: 8s
          429 → set 10m backoff flag
          SUCCESS → cache both layers (24h) + return
          FAIL → return null → 422 to client
```

### 9.2 Reverse Geocoding (coordinates → location info)

Same dual-cache + Photon-first pattern. Key: `reverse:${roundedLat}:${roundedLng}` (rounded to 2 decimal places = ~1km cells). Used by the orchestrator after every non-cached search to determine `{zip, city, state}` for scraper URL construction.

---

## 10. Deduplication System

### 10.1 Algorithm

```
deduplicateSales(rawSales: RawSale[]): Sale[]

For each RawSale in order:
  1. id = SHA1(normalize(address) + '|' + startDate[:10])[:16]
     normalize() = toLower().replace(/[^a-z0-9]/g, '')
  
  2. If id already in Map → merge (use longer description, union images/sources)
  
  3. Else: spatial scan
     For each existing Sale in Map:
       if |lat1-lat2| < 0.001 AND |lng1-lng2| < 0.001   (~100m threshold)
       → merge into existing
       break
  
  4. If not merged → add new Sale to Map

Return Array.from(Map.values())
```

### 10.2 Merge Behavior

When two raw sales are identified as the same listing:
- **Title:** kept from primary (first seen)
- **Description:** longer version wins
- **Images:** union (deduplicated)
- **Sources:** union — e.g., `['craigslist', 'gsalr']`
- **Dates/address/coords:** from primary

This is why a single sale can display multiple source badges on its card.

---

## 11. Caching Architecture

### 11.1 Cache Layers

```
Layer 1: NodeCache (in-memory, per-process)
  Library: node-cache
  Max keys: 500 (LRU eviction)
  useClones: false (references, not copies — performance)
  Cleared on: server restart

  Keys:
  ├── "craigslist:{city}:{state}" → RawSale[] (20m TTL)
  ├── "gsalr:{city}:{state}:{radius}" → RawSale[] (30m TTL)
  ├── "yardsalesearch:{zip}:{radius}" → RawSale[] (30m TTL)
  ├── ... (each scraper has its own key format)
  ├── "merged:{sha1hash}" → {sales, errors} (15m TTL, or 3m if errors)
  ├── "reverse:{lat2dp}:{lng2dp}" → GeoLocation (24h TTL)
  └── "forward:{address_normalized}" → {lat, lng} (24h TTL)

Layer 2: SQLite geocode_cache (persistent)
  Only for geocoding results (forward + reverse)
  Survives server restarts — critical for geocoded addresses used daily
  24h TTL by convention (no expiration enforced in code)
  ~100 bytes per entry, thousands of entries expected

Layer 3: Browser (implicit)
  WeatherService: 5-minute TTL, in-memory Map per location
  FavoritesService: localStorage (persists across sessions)
  UserSaleDataService: localStorage + server sync
  SourcePreferencesService: localStorage
  ThemeService: localStorage
```

### 11.2 Cache Bypass

The `noCache=1` query parameter (sent as `noCache=true` in `findSales()`) skips the merged results cache lookup but still writes the fresh result to cache. Used after a sale submission so the new listing appears immediately.

---

## 12. Map & Routing System

### 12.1 MapLibre GL Setup

```
Map initialization (ngAfterViewInit):
  ├── style: openfreemap.org/styles/liberty (vector tiles, no API key)
  ├── center: [searchParams.lng, searchParams.lat]
  ├── zoom: calculated from radius via radiusToZoom()
  └── NavigationControl (zoom +/-)

Sources (GeoJSON):
  ├── 'sales'         → clustered FeatureCollection (maxZoom 13, radius 50)
  ├── 'route-line'    → LineString (OSRM geometry)
  ├── 'route-stops'   → FeatureCollection (ordered route points)
  └── 'user-location' → Point (current GPS position)

Layers (rendering order):
  1. 'route-line'        → orange line (stroke 4px, below clusters)
  2. 'route-stops-bg'    → orange circles at stops
  3. 'route-stops-label' → text (stop numbers 1, 2, 3...)
  4. 'clusters'          → green circles, sized by count
  5. 'cluster-count'     → text labels on clusters
  6. 'sales-circles'     → green circles (unclustered)
  7. 'sales-hover-ring'  → transparent ring, filled on hover
  8. 'user-location-dot' → animated canvas image (symbol layer)
```

### 12.2 Animated User Location Dot

The pulsing blue dot cannot use CSS animations because the user location marker is rendered on the MapLibre WebGL canvas (not the DOM). It uses a custom image with a `render()` function:

```
Every animation frame:
  t = (performance.now() % 1800) / 1800    // 0→1 loop
  cx = SIZE/2 = 45px

  1. clearRect(full canvas)
  2. Draw pulse ring:
     radius = dotR + (maxPulseR - dotR) * t  // expanding
     opacity = 0.55 * (1 - t)                 // fading
     color: rgba(26, 115, 232, opacity)
  3. Draw white halo: solid circle at dotR + 3px
  4. Draw blue dot: solid #1A73E8 at dotR = 15.3px
  5. Copy canvas pixel data to this.data (Uint8Array)
  6. map.triggerRepaint()   // request next frame
```

### 12.3 Route Planning

```
User adds sales to route → routeSaleIds[]
                │
                ▼
  updateRoute(routeSales)
    coordinates = [[lng1,lat1], [lng2,lat2], ...]
    if store.searchParams has location:
      coordinates = [[homeLng,homeLat], ...stops, [homeLng,homeLat]]
    
    coordString = "lng1,lat1;lng2,lat2;..."
    
    GET https://router.project-osrm.org/route/v1/driving/{coordString}
        ?overview=full&geometries=geojson
    
    → route.geometry (LineString)
    → route.distance (meters → miles)
    → route.duration (seconds → minutes)
    
    Update 'route-line' source with geometry
    Update 'route-stops' source with ordered points
    store.setRouteStats({ distance, duration })
    
    If OSRM fails:
      Draw straight lines between stops as fallback
```

---

## 13. Notification System

### 13.1 Email Alerts (Resend)

```
Alert Job runs every 4h (first run: 5m after startup)
         │
         ▼
Query all saved_searches WHERE user has email
         │
For each saved_search:
  findSales({ lat, lng, radius })   ← uses orchestrator (cached)
  newSales = currentSales.filter(s => !last_sale_ids.includes(s.id))
         │
  if newSales.length > 0:
    sendSaleAlert(user.email, savedSearch, newSales)
      → Resend SDK
      → HTML email template:
         Subject: "5 new yard sale(s) near Home"
         Body:    Table of up to 10 sales:
                  title (linked) | address | dates | distance
    
    sendPush(user, savedSearch, newSales)
      → Query push_subscriptions for user
      → webpush.sendNotification(subscription, JSON.stringify({
           title: 'Yardly Alert',
           body: 'New sales near Home: Big Garage Sale, Estate Sale...',
           url: '/'
         }), VAPID options)
    
    UPDATE saved_searches SET
      last_sale_ids = JSON of last 500 ids,
      last_notified_at = now()
```

### 13.2 Web Push Subscription Flow

```
User clicks "Enable notifications" in SavedSearches modal
         │
         ▼
PushNotificationService.subscribe()
  1. GET /api/vapid-public-key → { key: "BNxxx..." }
  2. Convert base64 key → Uint8Array (urlBase64ToUint8Array)
  3. navigator.serviceWorker.register('/sw.js')
  4. serviceWorker.pushManager.subscribe({
       userVisibleOnly: true,
       applicationServerKey: vapidPublicKey
     })
  5. POST /api/user/push-subscription { endpoint, p256dh, auth }
  → stored in push_subscriptions table

(When push notification arrives in browser):
  sw.js: self.addEventListener('push', event => {
    data = event.data.json()
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/assets/icon-192.png',
      data: { url: data.url }
    })
  })
```

---

## 14. State Management

### 14.1 Why Angular Signals (no NgRx)

Angular 17+ signals (`signal()`, `computed()`, `effect()`) provide reactive state with:
- No boilerplate (no actions, reducers, selectors)
- Fine-grained reactivity (only affected computed values re-run)
- Built-in memoization for computed values
- Direct integration with Angular's change detection

### 14.2 Local Persistence Strategy

| Service | LocalStorage Key | What's Stored | Server Sync |
|---|---|---|---|
| FavoritesService | `yardly_favorites` | Set of sale IDs | No |
| UserSaleDataService | `yardly_sale_data` | Map of {notes, going, attended} | Yes (PUT on change, GET on login) |
| SourcePreferencesService | `yardly_disabled_sources` | Set of disabled source names | No |
| ThemeService | `theme` | `'dark'` or `'light'` | No |

The UserSaleDataService sync uses debouncing (800ms) to batch rapid keystrokes in the notes textarea into a single PUT request.

---

## 15. External Dependencies

### 15.1 Third-Party APIs (zero cost, no key required)

| Service | URL | Used For | Rate Limit |
|---|---|---|---|
| Photon Geocoder | photon.komoot.io | Forward + reverse geocoding | No public limit |
| Nominatim | nominatim.openstreetmap.org | Geocoding fallback | 1 req/s (enforced client-side) |
| Open-Meteo | api.open-meteo.com | 14-day weather forecast | No key, very generous |
| OSRM Routing | router.project-osrm.org | Route planning between sales | No key, public demo |
| OpenFreeMap | tiles.openfreemap.org | Vector map tiles | No key |

### 15.2 Third-Party APIs (optional, keys required)

| Service | Purpose | Cost | Optional? |
|---|---|---|---|
| EstateSales.net API | Estate sale listings | Paid API key | Yes — app works without it |
| Resend | Email alert delivery | Free tier: 3,000/mo, $20/mo beyond | Yes — alerts disabled if no key |
| Cloudflare Tunnel | Public HTTPS exposure | Free (trycloudflare.com) | In production (PM2 `cloudflared`) |

### 15.3 NPM Dependencies

**Backend (key packages):**
| Package | Version | Purpose |
|---|---|---|
| express | ^4.19.2 | HTTP framework |
| better-sqlite3 | ^12.10.0 | Embedded SQLite (synchronous, fast) |
| bcryptjs | ^3.0.3 | Password hashing (12 rounds) |
| jsonwebtoken | ^9.0.3 | JWT generation and verification |
| axios | ^1.7.2 | HTTP client for scrapers (keep-alive pools) |
| cheerio | ^1.0.0-rc.12 | Server-side HTML parsing (jQuery-like API) |
| zod | ^3.23.8 | Runtime schema validation on all inputs |
| node-cache | ^5.1.2 | In-memory cache (TTL + LRU) |
| helmet | ^7.1.0 | Security HTTP headers |
| express-rate-limit | ^7.3.1 | Request rate limiting |
| cookie-parser | ^1.4.7 | Parse httpOnly cookies |
| cors | ^2.8.5 | Cross-origin resource sharing |
| resend | ^4.0.0 | Email delivery SDK |
| web-push | ^3.6.7 | Web Push notifications (VAPID) |
| uuid | ^14.0.0 | UUID generation |

**Frontend (key packages):**
| Package | Version | Purpose |
|---|---|---|
| @angular/core | ^17.3.0 | Framework (signals, standalone components) |
| @angular/material | ^17.3.0 | UI component library |
| @angular/router | ^17.3.0 | Client-side routing |
| maplibre-gl | ^4.4.0 | Open-source WebGL map rendering |
| rxjs | ^7.8.1 | Observables (HTTP responses) |

---

## 16. Infrastructure & Deployment

### 16.1 Current Deployment (Raspberry Pi 4)

```
Hardware: Raspberry Pi 4 (4GB RAM)
OS: Raspberry Pi OS (Debian Bookworm)
Node.js: v20.20.2

Process Manager: PM2
├── Process 0: "yardly" (Express server)
│   Script: backend/dist/server.js
│   CWD: /home/pi/yardly
│   DB: /home/pi/yardly/yardly.db
│   Uptime: continuous, auto-restart on crash
│
└── Process 1: "cloudflared" (Cloudflare tunnel)
    Script: cloudflared binary
    Args: tunnel --url http://localhost:3000
    Auto-restart: yes, 5s delay

Nginx (optional LAN access):
  Port 443 (HTTPS, self-signed cert, raspberrypi.local)
  Port 80 → 301 redirect to HTTPS
  Proxy: localhost:3000

File layout:
/home/pi/yardly/
├── backend/
│   ├── dist/          ← compiled TypeScript
│   └── node_modules/
├── frontend/          ← Angular build output (served as static)
├── yardly.db          ← SQLite database
└── .env               ← environment variables
```

### 16.2 Deployment Process (from developer Mac)

```bash
# 1. Compile backend TypeScript
cd /Users/jakob/yardsale-finder/backend && npx tsc

# 2. Build Angular frontend
cd /Users/jakob/yardsale-finder/frontend && npm run build

# 3. Sync backend compiled output
rsync -az --delete backend/dist/ polybot:/home/pi/yardly/backend/dist/

# 4. Sync frontend build output
rsync -az --delete frontend/dist/yardsale-finder/browser/ polybot:/home/pi/yardly/frontend/

# 5. Reload Node process (zero-downtime via PM2)
ssh polybot "pm2 reload yardly"

# 6. Verify startup
ssh polybot "pm2 logs yardly --nostream --lines 10"
```

### 16.3 SSH Configuration

```
Host: polybot
  HostName: 192.168.1.71 (local LAN)
  User: pi
  IdentityFile: ~/.ssh/pi_deploy
  StrictHostKeyChecking: no

Alternate access (if on different network):
  100.127.22.59 (Tailscale VPN)
```
