# Yardly — Enterprise Scaling Plan
> Last updated: 2026-05-14
> Current state: Raspberry Pi 4, SQLite, Cloudflare tunnel, ~1 user

---

## Executive Summary

Yardly is currently a single-server hobby deployment. Taking it to enterprise scale — meaning it can reliably serve thousands of concurrent users, survive hardware failures, and comply with data regulations — requires work across six dimensions: **infrastructure, database, scraping reliability, observability, compliance, and cost**. This document lays out a realistic phased plan with concrete costs at each stage.

**Key constraint:** The scraping architecture is inherently fragile at scale. The biggest scaling bottleneck is not the API server — it's that 12 scrapers hit third-party websites, some of which will block or rate-limit the service if request volume increases. This must be addressed before infrastructure.

---

## Table of Contents
1. [Current Architecture Limitations](#1-current-architecture-limitations)
2. [Phase 1 — Hardening (0–100 users)](#2-phase-1--hardening-0100-users)
3. [Phase 2 — Cloud Migration (100–1,000 users)](#3-phase-2--cloud-migration-1001000-users)
4. [Phase 3 — Multi-Region Scale (1,000–10,000 users)](#4-phase-3--multi-region-scale-100010000-users)
5. [Phase 4 — Enterprise (10,000+ users)](#5-phase-4--enterprise-10000-users)
6. [Cost Summary by Phase](#6-cost-summary-by-phase)
7. [Legal & Compliance](#7-legal--compliance)
8. [Scraper-Specific Concerns at Scale](#8-scraper-specific-concerns-at-scale)
9. [Cost Reduction Opportunities](#9-cost-reduction-opportunities)
10. [Recommended Stack Decision Tree](#10-recommended-stack-decision-tree)

---

## 1. Current Architecture Limitations

Understanding what breaks first is essential before spending money.

### 1.1 Hard Limits of the Current Setup

| Component | Current | Bottleneck | Impact |
|---|---|---|---|
| **Database** | SQLite (file-based) | Cannot scale horizontally; single writer; no connection pooling | Concurrent writes cause lock waits; crashes lose all data |
| **Server** | Raspberry Pi 4 (4GB RAM, 4-core ARM) | ~500-1,000 req/min realistic ceiling on Node.js | Server load causes scraper timeouts to cascade |
| **Public URL** | Cloudflare tunnel (trycloudflare.com) | Temporary URL changes on restart; not custom domain | Breaks bookmarks and external links every restart |
| **Storage** | microSD card | ~10MB/s write, prone to corruption | DB corruption risk; no RAID |
| **Backups** | None | No automated backup | Any power loss = total data loss |
| **TLS** | Cloudflare manages | OK — this part is fine | — |
| **Scraping** | Single IP (home IP) | Sites block repeated scraping from same IP | FB/Nextdoor already failing; others may follow |
| **Caching** | In-memory (lost on restart) | Every restart cold-starts all caches | First requests after deploy take 30s+ |
| **Monitoring** | PM2 logs only | No alerts, no metrics, no error tracking | Silent failures go unnoticed |
| **Auth** | Invite-code only | No SSO, no OAuth, no 2FA | Not enterprise-ready |
| **Email infra** | Resend (no domain auth) | Alerts may land in spam | Low deliverability |

### 1.2 Single Points of Failure

```
Internet ──→ Cloudflare Tunnel ──→ Pi (single point) ──→ SQLite file
                                       │
                                       └─ Alert Job
                                       └─ All Scrapers
                                       └─ All Caching
```

Every component runs on one machine. A power outage, network hiccup, or microSD failure takes the entire service offline permanently (until manually restarted, with potential data loss).

---

## 2. Phase 1 — Hardening (0–100 users)

**Goal:** Make the current system reliable before spending on infrastructure.  
**Timeline:** 1–2 weeks  
**Monthly Cost Impact:** ~$0–10/month added

### 2.1 Automated Database Backups

SQLite supports online backups without downtime using `.backup` or `VACUUM INTO`.

**Implementation:**
```bash
# Cron job on Pi: daily backup to local file + remote upload
0 3 * * * sqlite3 /home/pi/yardly/yardly.db ".backup '/home/pi/backups/yardly-$(date +%Y%m%d).db'"
```
Upload daily backup to Cloudflare R2 (free 10GB tier) or Backblaze B2 ($0.006/GB/month after 10GB free).

**Cost:** $0 (under free tiers for years at current scale)

### 2.2 Persistent Cloudflare Tunnel (Named Tunnel)

Replace the anonymous `trycloudflare.com` tunnel with a named tunnel on your own domain.

**Steps:**
1. Register a domain (Cloudflare Registrar recommended): ~$10–15/year
2. Create a named Cloudflare Tunnel tied to the domain
3. Update `ecosystem.config.js`: replace `tunnel --url http://localhost:3000` with `tunnel run <tunnel-name>`
4. DNS: CNAME `app.yourdomain.com → <tunnel-uuid>.cfargotunnel.com`

**Cost:** $10–15/year for domain. Cloudflare Tunnel is free indefinitely.

**Result:** Stable URL that never changes, even if Pi restarts. HTTPS certificate managed automatically.

### 2.3 Watchdog + Alerting

```bash
# Simple health check cron (every 5 minutes)
*/5 * * * * curl -sf http://localhost:3000/api/health || \
  pm2 restart yardly && \
  curl -X POST https://api.telegram.org/bot{TOKEN}/sendMessage \
    -d "chat_id={CHAT_ID}&text=Yardly+restarted"
```

Or use a free external monitor like **UptimeRobot** (free tier: 50 monitors, 5-min checks) to alert on downtime via email/Telegram.

**Cost:** $0 (free tiers)

### 2.4 SQLite Integrity Check + WAL Checkpoint

Add to the PM2 startup or a cron:
```bash
# Daily integrity check
sqlite3 /home/pi/yardly/yardly.db "PRAGMA integrity_check"

# WAL checkpoint to prevent WAL file growing indefinitely
sqlite3 /home/pi/yardly/yardly.db "PRAGMA wal_checkpoint(TRUNCATE)"
```

### 2.5 Environment Variable Security

Move `.env` to a secrets manager or at minimum restrict file permissions:
```bash
chmod 600 /home/pi/yardly/.env
chown pi:pi /home/pi/yardly/.env
```

Rotate JWT_SECRET and ENCRYPTION_KEY — generate proper 64-character hex values if using dev defaults:
```bash
openssl rand -hex 32  # → ENCRYPTION_KEY
openssl rand -hex 64  # → JWT_SECRET
```

**Phase 1 Total Cost:** ~$10–15/year (domain only)

---

## 3. Phase 2 — Cloud Migration (100–1,000 users)

**Goal:** Move off the Pi to proper cloud infrastructure with real database, reliability guarantees, and monitoring.  
**Timeline:** 2–4 weeks  
**Monthly Cost:** $20–80/month

### 3.1 Choose a Hosting Platform

#### Option A: Single VPS (recommended starting point)
**Provider options:**
| Provider | Specs | Price | Notes |
|---|---|---|---|
| **Hetzner Cloud** | CX22: 2 vCPU, 4GB RAM | **€4.5/mo (~$5)** | Best value in class; EU & US datacenters |
| **DigitalOcean** | 2 vCPU, 2GB RAM | $18/mo | Well-documented, easy setup |
| **Vultr** | 2 vCPU, 4GB RAM | $12/mo | Solid, global regions |
| **Fly.io** | 2 vCPU, 2GB RAM | $5–8/mo | Good DX, built-in TLS |
| **Render** | Starter web service | $7/mo | Auto-deploy from Git, no SSH |

**Recommendation:** Start with **Hetzner CX22** at ~$5/month. More RAM and CPU than the Pi at a fraction of what competitors charge. Upgrade to CX32 (4 vCPU, 8GB) at $10/mo when needed.

#### Option B: Managed Platform as a Service (PaaS)
Render or Railway: push to Git → auto-deploy. No server management, but costs more and gives less control over file system (important for SQLite).

**Note:** SQLite cannot be used on Render/Railway/Heroku as-is (ephemeral filesystems). You must either add a persistent volume or migrate to PostgreSQL.

### 3.2 Database Migration: SQLite → PostgreSQL

SQLite works fine for hundreds of concurrent reads, but any deployment on a stateless PaaS requires PostgreSQL, and at 1,000+ users you'll want connection pooling and proper transactions.

**Managed PostgreSQL options:**
| Provider | Free Tier | Paid Tier | Notes |
|---|---|---|---|
| **Neon** | 512MB storage, 0.5 vCPU (always-on-ish) | $19/mo (10GB) | Serverless, auto-scale, excellent DX |
| **Supabase** | 500MB, pauses after 1 week inactivity | $25/mo Pro | Bonus: auth, realtime, storage |
| **PlanetScale** | 5GB (free deprecated) | $39/mo | MySQL, not Postgres |
| **Hetzner Managed DB** | None | €10/mo (Postgres, 2 vCPU 4GB) | Co-locate with Hetzner VPS for low latency |
| **DigitalOcean Managed DB** | None | $15/mo (basic) | Hosted in DO data center |

**Migration effort:**
1. Replace `better-sqlite3` with `pg` or `postgres.js` (npm)
2. Translate schema to PostgreSQL DDL (minor syntax changes: `TEXT` stays, `INTEGER` → `BIGINT` or `INTEGER`, no `AUTOINCREMENT`)
3. Migrate existing data with a one-time script
4. Replace synchronous `db.prepare().get()` calls with `await db.query()` calls
5. Add connection pool (`pg.Pool` or Prisma)

**Estimated effort:** 3–5 days including testing.

**Alternatively: Keep SQLite on a VPS with persistent disk**
If you stay on a VPS (not PaaS), SQLite continues to work fine. Use [Litestream](https://litestream.io) for continuous replication to S3/R2:
- Replicates every write to cloud storage in real-time
- Point-in-time recovery
- Free + open source, ~$2/mo for R2 storage

This is the **recommended path for Phase 2** — avoid migration complexity while gaining reliability.

### 3.3 CDN for Static Assets

The Angular SPA (JS/CSS/images) should be served from a CDN, not the Node.js process.

**Options:**
- **Cloudflare Pages** — free unlimited bandwidth for static sites; deploy `frontend/dist/yardsale-finder/browser/` directly
- **Cloudflare CDN** — if using Cloudflare DNS (you should), enable CDN caching for static paths automatically

**Cost:** Free (Cloudflare Pages / CDN caching on Free plan)

**Implementation:** Separate frontend deployment:
```bash
# Deploy frontend to Cloudflare Pages (once, then on every build)
npx wrangler pages publish frontend/dist/yardsale-finder/browser/ \
  --project-name=yardly

# API proxy: Cloudflare Pages handles /api/* → your VPS
# Configure via _redirects file or Pages Functions proxy rule
```

### 3.4 Process Management on Cloud

Replace PM2 with **systemd** on the VPS for better integration:
```ini
# /etc/systemd/system/yardly.service
[Unit]
Description=Yardly API Server
After=network.target

[Service]
Type=simple
User=yardly
WorkingDirectory=/opt/yardly
ExecStart=/usr/bin/node backend/dist/server.js
Restart=always
RestartSec=5
EnvironmentFile=/opt/yardly/.env

[Install]
WantedBy=multi-user.target
```

Or keep PM2 — it works fine on VPS, just less integrated with system init.

### 3.5 Error Tracking & Monitoring

**Sentry** (error tracking): Free for 5,000 errors/month
```bash
npm install @sentry/node
```
Add to `app.ts` before routes. Captures unhandled errors, stack traces, request context.

**Better Stack (Logtail)** or **Grafana Cloud** (free tier): structured logging, dashboards, alerting.

**Cost:** $0 (Sentry free, Grafana Cloud free, Better Stack free tier)

### 3.6 Phase 2 Architecture

```
Users
  │ HTTPS
  ▼
Cloudflare DNS + CDN
  │
  ├── Static /  → Cloudflare Pages (Angular SPA, global CDN)
  │
  └── /api/* → Hetzner VPS (CX22, 2 vCPU, 4GB RAM, $5/mo)
                  │
                  ├── systemd: yardly Node.js API (port 3000)
                  ├── nginx: reverse proxy :80/:443 → :3000
                  ├── Litestream: SQLite → Cloudflare R2 (continuous backup)
                  └── cron: weekly integrity checks, log rotation
```

**Phase 2 Monthly Cost:**
| Item | Cost |
|---|---|
| Hetzner CX22 VPS | ~$5 |
| Cloudflare Pages | $0 |
| Cloudflare R2 (backups, <10GB) | $0 |
| Litestream | $0 (open source) |
| Domain (amortized) | ~$1 |
| Sentry (free tier) | $0 |
| Resend email (free tier: 3,000/mo) | $0 |
| **Total** | **~$6/month** |

---

## 4. Phase 3 — Multi-Region Scale (1,000–10,000 users)

**Goal:** Handle thousands of concurrent users with real uptime SLAs, proper database, job queue, and scraper infrastructure.  
**Timeline:** 1–3 months  
**Monthly Cost:** $80–400/month

### 4.1 Database: Migrate to Managed PostgreSQL

At this scale, SQLite file locking becomes a real bottleneck under concurrent writes. Migrate to managed PostgreSQL.

**Recommendation: Neon or Supabase**
- **Neon** ($19/mo for Pro): serverless, auto-scales, excellent cold start, branching for staging
- **Supabase** ($25/mo Pro): adds Row-Level Security, Realtime, Storage, and a dashboard

**Schema changes needed:**
- `users.created_at`: `INTEGER` (Unix ms) → `TIMESTAMPTZ DEFAULT NOW()`
- `geocode_cache`: add expiry column (`expires_at TIMESTAMPTZ`) and background cleanup
- Add indexes:
  ```sql
  CREATE INDEX idx_submitted_sales_user ON submitted_sales(user_id);
  CREATE INDEX idx_submitted_sales_geo ON submitted_sales(lat, lng);
  CREATE INDEX idx_saved_searches_user ON saved_searches(user_id);
  CREATE INDEX idx_user_sale_data_user ON user_sale_data(user_id);
  ```

### 4.2 Background Job Queue (Scraper Isolation)

The biggest architectural problem at scale: **scrapers run inside the HTTP request handler**. If scraping takes 30s, users wait 30s. A slow scraper blocks an Express worker thread slot.

**Solution:** Move scrapers to a background job queue.

**Recommended: BullMQ + Redis**
- Redis (Upstash managed, free tier: 10K commands/day, or $10/mo for 100MB): job queue storage
- BullMQ: job scheduler, retries, priorities, rate limiting built-in

**Architecture:**
```
HTTP Request → GET /api/sales
  │
  ├── Check merged cache (Redis) → HIT: return immediately (< 50ms)
  │
  └── MISS: Enqueue scrape job → return job ID immediately
            │
            Background workers (separate Node.js processes):
              Worker 1: fast scrapers (submitted, gsalr, yardsalesearch)
              Worker 2: medium scrapers (estatesalesorg, craigslist, maxsold)
              Worker 3: slow scrapers (facebook, nextdoor, auctionzip)
            
            Workers write results to Redis as they complete
            
            Client polls: GET /api/sales/status/{jobId}
            OR: WebSocket push when results ready
```

**Cost:** Upstash Redis free tier works at 10K users/day. Paid: $10–20/month.

### 4.3 Scraper Infrastructure (IP Rotation)

At 1,000+ users, a single IP address making thousands of daily requests to Craigslist, Eventbrite, etc. will get blocked.

**Option A: Residential Proxy Service (recommended)**
Route scraper HTTP requests through a rotating residential proxy pool:
- **Bright Data (formerly Luminati):** $500/month minimum (enterprise)
- **Oxylabs:** $99/month entry
- **Smartproxy:** $75/month for 8GB residential
- **PacketStream:** $1/GB (pay as you go), cheapest option

At current scraping volume (12 scrapers × requests per search × N searches/day), estimate 2–5GB/month residential proxy traffic.

**Estimated cost:** $5–15/month at moderate scale on pay-as-you-go proxies.

**Option B: Scrape via Dedicated Worker VMs in Multiple Regions**
Deploy 3–4 small VMs (Hetzner VPS at $5/mo each) in different locations. Route each scraper to a different VM. IPs change naturally with each new VM.

**Cost:** $15–20/month for 4 VMs.

**Option C: Scraping-as-a-Service**
Use a managed scraping platform that handles headless browsers, CAPTCHAs, and IP rotation:
- **ScrapingBee:** $49/month (150K API calls)
- **Apify:** $49/month (500K compute units)
- **Zyte (Scrapy Cloud):** $25/month entry

This is the cleanest approach but costs most. Only warranted for scrapers that require JavaScript rendering (Facebook, Nextdoor).

**Recommendation at Phase 3:** 
- Use PacketStream ($1/GB pay-as-you-go) for most scrapers
- Use Apify specifically for Facebook and Nextdoor (these are the hardest)
- Estimated: $30–50/month for proxy + headless browser scraping

### 4.4 Caching Layer: Redis

Replace NodeCache (in-memory, lost on restart) with Redis:
- Shared across multiple server instances
- Survives server restarts
- Better eviction policies (LRU, LFU)
- Pub/sub for real-time features

**Recommended: Upstash Redis** (serverless, per-command billing)
- Free: 10,000 commands/day
- Pay as you go: $0.2/100K commands
- Fixed: $10/month for 100MB

At 1,000 users with a 15-minute cache TTL, Redis command volume stays well within the $10/month tier.

### 4.5 Horizontal Scaling

With Redis cache and PostgreSQL:
- Deploy 2–3 instances of the Node.js API
- Use a load balancer (nginx upstream, Hetzner Load Balancer at $6/mo, or Cloudflare Load Balancing at $5/mo)
- No session affinity needed (sessions are in JWT cookies, not server memory)

### 4.6 Phase 3 Architecture

```
Users
  │ HTTPS
  ▼
Cloudflare (DNS, CDN, DDoS)
  │
  ├── Static → Cloudflare Pages (Angular SPA)
  │
  └── /api/* → Cloudflare Load Balancer ($5/mo)
                  │
         ┌────────┴──────────┐
         ▼                    ▼
  Hetzner CX32           Hetzner CX32
  (API Instance 1)       (API Instance 2)
  2 vCPU, 8GB, $10/mo    2 vCPU, 8GB, $10/mo
         │                    │
         └─────────┬──────────┘
                   │
         ┌─────────┼─────────────┐
         ▼         ▼             ▼
  Neon PostgreSQL  Upstash Redis  Scraper Workers
  ($19/mo)         ($10/mo)       (3x Hetzner CX21
                                   + Proxy, $25/mo)
```

**Phase 3 Monthly Cost:**
| Item | Cost |
|---|---|
| 2x Hetzner CX32 API servers | $20 |
| Hetzner CX21 scraper workers (3x) | $12 |
| Cloudflare Load Balancing | $5 |
| Cloudflare Pages | $0 |
| Neon PostgreSQL (Pro) | $19 |
| Upstash Redis | $10 |
| Residential proxies (PacketStream, ~5GB) | $5 |
| Sentry (Team tier, if needed) | $26 |
| Resend email (if >3K/mo alerts) | $20 |
| Domain + R2 backups | $2 |
| **Total** | **~$119/month** |

---

## 5. Phase 4 — Enterprise (10,000+ users)

**Goal:** SOC 2 compliance, 99.9% SLA, zero-downtime deploys, advanced analytics, multi-region.  
**Timeline:** 3–6 months (with a team)  
**Monthly Cost:** $500–2,500/month

### 5.1 Infrastructure

**Compute:** AWS, GCP, or Azure rather than bare VPS for:
- Managed Kubernetes (EKS/GKE) or serverless (AWS Lambda + API Gateway)
- Auto-scaling based on load
- Multi-AZ (availability zone) redundancy
- Integrated IAM and secret management

**Recommended stack:**
- **AWS ECS Fargate** (serverless containers, no cluster management)
  - API service: 0.5 vCPU, 1GB RAM tasks, auto-scale 2–20 replicas
  - Scraper workers: 1 vCPU, 2GB tasks
  - ~$80–300/month depending on traffic

- **AWS RDS PostgreSQL** (Multi-AZ)
  - db.t4g.medium (2 vCPU, 4GB): ~$60/month
  - Multi-AZ standby for automatic failover: 2× price → $120/month
  - Read replicas for analytics queries: additional $60/month

- **AWS ElastiCache Redis** (cluster mode)
  - cache.t4g.small: $25/month
  - Multi-AZ with auto-failover

- **AWS CloudFront CDN** (for static assets, API caching)
  - First 1TB/month: $0.085/GB → ~$10–50/month

### 5.2 Auth: Add OAuth + MFA

Current invite-code auth is not enterprise-ready. Add:
- **OAuth providers:** Google, Apple, Facebook Login
- **TOTP-based 2FA** (using `speakeasy` or `otplib`)
- **Magic link email auth** (via Resend)
- **Session management dashboard** (view/revoke active sessions)

Or delegate entirely to **Auth0** or **Clerk**:
- Auth0: Free up to 7,500 MAU, $23/month for 10K MAU
- Clerk: Free up to 10K MAU, $25/month for 100K MAU

This is worth doing at 1,000+ users to avoid building auth from scratch.

### 5.3 Scraping at Enterprise Scale

Facebook Marketplace and Nextdoor become legally and technically problematic at scale:
- **Legal:** CFAA (Computer Fraud and Abuse Act), terms of service violations. At scale, platforms file cease-and-desist letters and lawsuits (LinkedIn vs. hiQ precedent).
- **Technical:** Both platforms use anti-scraping at the infrastructure level (fingerprinting, CAPTCHA, IP blocks, rate limiting per account).

**Enterprise-grade alternatives:**
1. **Official APIs:** Both Meta and Nextdoor have official APIs but require business partnerships and approval.
2. **Data partnerships:** Buy access to listing data from providers like SafeGraph, Precisely, or data brokers.
3. **Community sourcing:** Double down on user-submitted sales (Phase C) — legally clean, growing data set.
4. **Remove Facebook/Nextdoor scrapers entirely** and document this risk in the product.

**For remaining scrapers (GSALR, Craigslist, etc.):**
- Use a commercial scraping service: **Zyte** ($500+/month for enterprise) or **Apify** Enterprise
- Or maintain your own scraping infrastructure with IP rotation at 30+ residential IPs

### 5.4 Observability Stack

For enterprise-grade monitoring:
- **Application metrics:** Prometheus + Grafana (self-hosted on $5 VPS, or Grafana Cloud free tier)
- **Error tracking:** Sentry (Team plan, $26/month)
- **Log management:** Datadog ($15/host/month) or Loki+Grafana (free, self-hosted)
- **Uptime SLA monitoring:** Better Stack ($20/month for 20 monitors)
- **APM (Application Performance Monitoring):** Datadog APM ($23/host/month) or New Relic (free tier)
- **Real User Monitoring:** Sentry Performance or Cloudflare Web Analytics (free)

**Full enterprise observability cost:** $60–200/month

### 5.5 SOC 2 Compliance Requirements

If you want enterprise customers or handle sensitive personal data:

**Technical controls needed:**
- Encryption at rest: database encryption (RDS encrypted at rest: free), S3 encryption
- Encryption in transit: TLS 1.2+ everywhere (already done via Cloudflare)
- Access control: IAM roles, least privilege, no shared credentials
- Audit logging: all data access logged (AWS CloudTrail: $2/100K events)
- Vulnerability scanning: AWS Inspector or Snyk ($25/month)
- Penetration testing: annual external pentest ($5,000–20,000 one-time)
- Incident response plan: documented process
- Business continuity plan: documented RTO/RPO targets

**Non-technical requirements:**
- Privacy policy (required for any public app)
- Terms of service
- GDPR compliance (if serving EU users): data deletion requests, DPA agreements
- CCPA compliance (if serving California users): opt-out of data sale
- Security questionnaires (for enterprise customers)

**SOC 2 audit cost:** $30,000–80,000 for initial Type 2 audit + $10,000–20,000/year for renewals.
This is only worth pursuing when closing $100K+/year enterprise contracts.

### 5.6 Phase 4 Monthly Cost (AWS, Mid-Scale)

| Item | Cost |
|---|---|
| AWS ECS Fargate (API, auto-scale 2–10 tasks) | $80–200 |
| AWS ECS Fargate (scraper workers) | $40–100 |
| AWS RDS PostgreSQL Multi-AZ (t4g.medium) | $120 |
| AWS ElastiCache Redis (t4g.small, Multi-AZ) | $50 |
| AWS CloudFront CDN | $20–50 |
| AWS S3 (backups, assets) | $5 |
| AWS ALB (Application Load Balancer) | $20 |
| Zyte / Apify scraping (moderate volume) | $100–200 |
| Sentry Team | $26 |
| Auth0 or Clerk (10K MAU) | $25 |
| Resend email | $20 |
| Grafana Cloud Pro | $29 |
| Better Stack uptime | $20 |
| Domain, R2, misc | $5 |
| **Total** | **$560–870/month** |

---

## 6. Cost Summary by Phase

| Phase | Users | Monthly Cost | Key Additions |
|---|---|---|---|
| **Current** | 1–10 | ~$0 | Pi + free Cloudflare tunnel |
| **Phase 1 (Hardening)** | 1–100 | ~$1–2/mo + $15/yr | Backups, named tunnel, monitoring |
| **Phase 2 (Cloud)** | 100–1,000 | **~$6/month** | Hetzner VPS, Cloudflare Pages, Litestream |
| **Phase 3 (Scale)** | 1,000–10,000 | **~$119/month** | Load balancer, managed DB, Redis, proxies |
| **Phase 4 (Enterprise)** | 10,000+ | **$560–870/month** | AWS/GCP, multi-AZ, SOC 2 path |

**Break-even for monetization:** At $5/month subscription, you need 24 paying users to cover Phase 3 costs. At $10/month, 12 paying users. This is achievable.

---

## 7. Legal & Compliance

### 7.1 Required Before Any Public Launch

**Privacy Policy** (required by law in most jurisdictions):
- What data is collected (email, location, browsing behavior)
- How it's stored and protected
- User rights (access, deletion, portability)
- Cookie policy (JWT cookies count)
- Third-party data sharing (none currently)
- Contact email for privacy requests

**Terms of Service:**
- Acceptable use (no commercial reselling of scraped data)
- No warranty on listing accuracy
- Limitation of liability
- DMCA takedown process

**Cost:** $0 using templates (TermsFeed, Termly) or $300–500 for attorney review.

### 7.2 GDPR (EU Users)

If you accept EU users:
- **Data processing**: disclose all third-party processors (Resend, Cloudflare)
- **Right to deletion**: implement `DELETE /api/user/account` endpoint that removes all user data
- **Data export**: implement `GET /api/user/export` that returns user's data as JSON
- **Cookie consent**: banner for analytics cookies (JWT session cookies exempt as strictly necessary)
- **Data Processing Agreement (DPA)**: sign DPAs with Resend, Cloudflare

**Cost:** $0–200 (free DPA templates + attorney review)

### 7.3 Scraping Legality

**Important:** Web scraping legality varies by jurisdiction and target site. Current risk profile:

| Scraper | ToS Status | Legal Risk | Mitigation |
|---|---|---|---|
| Craigslist | ToS prohibits scraping | **High** — filed lawsuits historically | Respect `robots.txt`; limit frequency |
| Facebook | ToS prohibits scraping | **High** — active CFAA enforcement | Remove or get official API access |
| Nextdoor | ToS prohibits scraping | **High** | Remove or get official API access |
| GSALR | Not specified | Low | Honor rate limits |
| YardSaleSearch | Not specified | Low | Honor rate limits |
| Eventbrite | ToS prohibits automated access | Medium | Consider official API |
| EstateSales.net | Has official API | **Low** (use the API) | Switch to API (already supported) |
| Community submitted | Your own data | None | — |

**At small scale:** The risk is low — platforms typically pursue only commercial competitors. At enterprise scale, this changes.

**Recommendation:** Before Phase 3, consult an IP attorney ($300–600 consultation) on scraping ToS exposure in your jurisdiction.

---

## 8. Scraper-Specific Concerns at Scale

### 8.1 Geocoding Rate Limits

**Current:** Nominatim (1 req/s, enforced client-side). At 100 searches/day with cache misses, this is fine.

**At 1,000 searches/day:** If 20% of searches include new addresses needing geocoding, that's 200 geocode calls/day. Nominatim handles this fine if the 1 req/s rate is respected and the persistent cache is working.

**At 10,000 searches/day with low cache hit rate:** Nominatim will throttle you. Options:
- **Google Maps Geocoding API:** $5 per 1,000 requests. At 10K/day → $50/month.
- **Mapbox Geocoding:** $0.75 per 1,000 requests after 100K free/month → $0 up to 100K/day.
- **Pelias:** self-hosted geocoder using OpenStreetMap data, unlimited, $20–40/month to run on Hetzner.

**Recommendation:** Mapbox geocoding API at Phase 3 (free tier covers most needs), or self-hosted Pelias at Phase 4.

### 8.2 Map Tiles

**Current:** OpenFreeMap (openfreemap.org) — completely free, community-hosted.

**At scale:** OpenFreeMap asks heavy users to self-host or donate. At 10,000+ users, serve your own tiles:
- **Protomaps:** Download the planet PMTiles file (~100GB), serve from Cloudflare R2. One-time $100 download + $0.015/GB R2 storage. Extremely cost-effective.
- **Mapbox:** $0.50 per 1,000 map loads after 50,000 free/month. At 100K loads/month → $25/month.
- **Maptiler Cloud:** $20/month for 100,000 map loads.

**Recommendation:** Protomaps (self-hosted PMTiles via R2) is the most cost-effective enterprise solution at $5–10/month.

### 8.3 OSRM Routing

**Current:** `router.project-osrm.org` — public demo server, no SLA, may be slow.

**At scale:** Host your own OSRM instance:
- Download US road network (~8GB)
- Process with OSRM (2–4 hours, 8GB+ RAM needed)
- Serve on a dedicated $20/month Hetzner CX32

**Or use a commercial routing API:**
- **Mapbox Directions:** $1 per 1,000 requests after 100K free/month
- **GraphHopper:** $49/month for 100K/month
- **HERE Routing:** $1 per 1,000 after 250K free/month

At current volume (route planning used by a small % of users), the public OSRM demo is fine through Phase 3.

---

## 9. Cost Reduction Opportunities

### 9.1 Compute Savings

- **Hetzner vs. AWS:** Hetzner is 3–5× cheaper than AWS for equivalent compute. An AWS t3.medium ($30/mo) equals a Hetzner CX22 ($5/mo). Use Hetzner for most workloads; only use AWS if you need specific managed services.
- **ARM instances:** Hetzner ARM (CAX11) at $4/mo for 2 vCPU, 4GB is 15–20% cheaper than x86 equivalent. Node.js runs fine on ARM.
- **Spot/preemptible instances:** For scraper workers that can be restarted, use Hetzner's spot pricing (when available) or AWS Spot instances (~70% discount).

### 9.2 Database Savings

- **Litestream + SQLite on VPS** avoids managed database costs entirely through Phase 2 (~$19–25/month savings vs. Neon/Supabase).
- **PgBouncer connection pooler:** Free, reduces PostgreSQL connection overhead by 50%+, allowing smaller DB instance tier.
- **Read replicas only for analytics:** Don't add read replicas until you have heavy reporting queries.

### 9.3 Bandwidth Savings

- **Cloudflare CDN caching:** Angular SPA files (JS/CSS) are cache-forever (hashed filenames). Cloudflare serves them from edge — zero egress from your server. Saves $10–40/month at scale.
- **API response compression:** `express.compression()` with gzip reduces JSON response size by 60–70%. Add this before Phase 2.
- **Image optimization:** Sale thumbnails from scraped sources are external URLs (no egress from your server). If you add user-uploaded images, serve via Cloudflare Images ($5/month for 100K transformations).

### 9.4 Scraping Cost Savings

- **Cache aggressively:** Increase scraper TTLs during off-peak hours (yard sales are weekends; Tuesday night scraping can use 4-hour TTLs instead of 30 minutes).
- **Only scrape in-demand areas:** Implement a "demand heatmap" — only proactively refresh scrapers for locations users have actually searched in the past 7 days. Cold areas can have 12-hour TTLs.
- **Reduce scraper count:** Eliminate the 3–4 scrapers that rarely return results (YSTM, AuctionZip, Nextdoor) and focus resources on the reliable ones (GSALR, YardSaleSearch, Craigslist, EstateSales.net API).

### 9.5 Email Savings

- **Resend free tier:** 3,000 emails/month free. At 1 alert/user/week for 500 users → 2,000/month. Free until ~750 users with weekly alerts.
- **Batch alerts:** Instead of 1 email per saved search, batch into a weekly digest per user. Reduces email volume 7×.

### 9.6 Summary of Key Cost Reductions

| Action | Monthly Savings | Effort |
|---|---|---|
| Use Hetzner instead of AWS/DO | $15–50 | Low |
| Cloudflare CDN for static assets | $5–20 | Low |
| gzip compression on API | $5–15 | Very low |
| Litestream instead of managed DB | $19–25 | Medium |
| Demand-based cache TTLs | $10–30 (proxy costs) | Medium |
| Weekly digest emails | $0–20 | Low |
| Remove low-yield scrapers | $5–15 (proxy costs) | Very low |

---

## 10. Recommended Stack Decision Tree

```
Users < 50?
  └── Stay on Pi, add Phase 1 hardening ($0–15/yr)
      ├── Daily SQLite backup to R2 (free)
      ├── Named Cloudflare Tunnel + custom domain ($15/yr)
      └── UptimeRobot monitoring (free)

Users 50–500?
  └── Phase 2: Hetzner CX22 VPS ($5/mo)
      ├── Litestream → R2 (free)
      ├── Cloudflare Pages for frontend (free)
      ├── Sentry error tracking (free)
      └── systemd service management
      Total: ~$6/month

Users 500–2,000?
  └── Phase 3A: Hetzner CX32 × 2 + Nginx LB ($20/mo compute)
      ├── Neon PostgreSQL ($19/mo)
      ├── Upstash Redis ($10/mo)
      ├── PacketStream proxy for scrapers ($5–15/mo)
      └── Cloudflare Load Balancing ($5/mo)
      Total: ~$60–70/month

Users 2,000–10,000?
  └── Phase 3B: Full Phase 3 architecture
      ├── Add BullMQ job queue for scraper isolation
      ├── Separate scraper worker processes
      ├── Consider Auth0/Clerk ($25/mo) for OAuth
      └── Grafana Cloud monitoring (free tier)
      Total: ~$120–200/month

Users 10,000+?
  └── Phase 4: AWS ECS Fargate
      ├── RDS PostgreSQL Multi-AZ
      ├── ElastiCache Redis Multi-AZ
      ├── CloudFront CDN
      ├── Professional scraping service (Zyte/Apify)
      └── SOC 2 path if enterprise customers needed
      Total: $600–1,200/month

      At this scale, monetization is necessary:
      $9.99/month subscription × 10,000 users = $99,900 MRR
      Infrastructure is <2% of revenue
```

---

## Appendix A: Recommended Immediate Actions (Before Any Paid Infrastructure)

These actions cost nothing and should be done now regardless of scale:

1. **Set up automated Pi backups** — `cron` job to copy SQLite DB to a USB drive or Cloudflare R2 every night
2. **Upgrade to named Cloudflare Tunnel** — stable URL for users; $15/yr for domain
3. **Add `express-compression`** — `npm install compression` + one line in `app.ts`; reduces response sizes 60–70%
4. **Implement `DELETE /api/user/account`** — required for GDPR if any EU users; delete all rows by `user_id`
5. **Generate proper production secrets** — ensure `JWT_SECRET` and `ENCRYPTION_KEY` are real 64-char hex values, not dev defaults
6. **Write a Privacy Policy** — required before public launch; use TermsFeed free generator
7. **Add Sentry** — `npm install @sentry/node`; free tier, catches silent errors immediately

**Total cost of Appendix A:** $15/year

---

## Appendix B: Monitoring Dashboard KPIs to Track

Once you have logging/metrics in place, these are the critical numbers to watch:

| KPI | Target | Alert Threshold |
|---|---|---|
| API P95 latency | < 500ms | > 2,000ms |
| Search P95 latency (including scraping) | < 35s | > 50s |
| Scraper success rate per source | > 70% | < 40% |
| Cache hit rate (merged results) | > 60% | < 30% |
| Error rate (5xx responses) | < 0.5% | > 2% |
| Daily active users (DAU) | growing | -20% week-over-week |
| Alert job success rate | 100% | < 95% |
| DB query P99 latency | < 50ms | > 500ms |
| Geocoding failure rate | < 5% | > 15% |
