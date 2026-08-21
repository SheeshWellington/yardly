import { createHash } from 'crypto';
import { Sale, RawSale, SearchParams } from '../types/sale.types';
import { reverseGeocode } from './geocoding.service';
import { deduplicateSales } from './dedup.service';
import { haversineDistanceMiles } from './distance.service';
import { cacheService } from './cache.service';
import { config } from '../config';
import { craigslistScraper } from '../scrapers/craigslist.scraper';
import { estatesalesScraper } from '../scrapers/estatesales.scraper';
import { gsalrScraper } from '../scrapers/gsalr.scraper';
import { estatesalesOrgScraper } from '../scrapers/estatesalesorg.scraper';
import { maxsoldScraper } from '../scrapers/maxsold.scraper';
import { yardsalesearchScraper } from '../scrapers/yardsalesearch.scraper';
import { facebookScraper } from '../scrapers/facebook.scraper';
import { eventbriteScraper } from '../scrapers/eventbrite.scraper';
import { auctionzipScraper } from '../scrapers/auctionzip.scraper';
import { ystmScraper } from '../scrapers/ystm.scraper';
import { nextdoorScraper } from '../scrapers/nextdoor.scraper';
import { submittedScraper } from '../scrapers/submitted.scraper';

// Order matters with the concurrency limit: fast/reliable scrapers first so they get
// initial slots. Instant-return scrapers (submitted, estatesales) free slots quickly
// for the next batch. Slow/unreliable scrapers go last.
const SCRAPERS = [
  submittedScraper,         // instant (DB query)
  estatesalesScraper,       // instant (no key, returns [])
  gsalrScraper,             // reliable, ~15s
  yardsalesearchScraper,    // reliable, ~15s
  estatesalesOrgScraper,    // sometimes works, ~10s
  craigslistScraper,        // sometimes works, ~5-25s
  maxsoldScraper,
  eventbriteScraper,
  auctionzipScraper,
  ystmScraper,
  facebookScraper,          // almost always times out
  nextdoorScraper,          // almost always times out
];

function cacheKey(params: SearchParams): string {
  const sorted = JSON.stringify(
    Object.keys(params).sort().reduce((acc, k) => {
      acc[k] = (params as unknown as Record<string, unknown>)[k];
      return acc;
    }, {} as Record<string, unknown>)
  );
  return 'merged:' + createHash('sha1').update(sorted).digest('hex').substring(0, 12);
}

export async function findSales(params: SearchParams, facebookCookie?: string, noCache = false): Promise<{
  sales: Sale[];
  errors: string[];
}> {
  const key = cacheKey(params);
  if (!noCache) {
    const cached = cacheService.get<{ sales: Sale[]; errors: string[] }>(key);
    if (cached) return cached;
  }

  // Reverse geocode to get zip/city for scrapers
  const geo = await reverseGeocode(params.lat, params.lng);
  if (!geo) {
    return { sales: [], errors: ['Unable to determine location from coordinates'] };
  }

  // Global deadline: return whatever partial results exist after this many ms.
  // Must be LESS than SCRAPER_TIMEOUT_MS so scrapers keep running until the deadline
  // rather than being killed before they can push results.
  const GLOBAL_DEADLINE_MS = 30_000;
  // Per-scraper timeout: long enough that scrapers aren't killed prematurely under load.
  const SCRAPER_TIMEOUT_MS = 45_000;
  // Concurrency limit reduces simultaneous TLS connections so each scraper's network
  // request completes before the global deadline.
  const MAX_CONCURRENT_SCRAPERS = 4;

  function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
      ),
    ]);
  }

  let scraperActive = 0;
  const scraperWaiters: Array<() => void> = [];
  function scraperSlot(): Promise<void> {
    return new Promise(resolve => {
      if (scraperActive < MAX_CONCURRENT_SCRAPERS) { scraperActive++; resolve(); }
      else { scraperWaiters.push(() => { scraperActive++; resolve(); }); }
    });
  }
  function scraperRelease() {
    scraperActive--;
    const next = scraperWaiters.shift();
    if (next) next();
  }

  function handleScrapeErr(name: string, err: { message?: string; response?: { status?: number } }): RawSale[] {
    const status = err?.response?.status;
    if (status === 403 || status === 401 || status === 404) {
      console.warn(`[${name}] blocked (${status}) — skipping`);
      return [];
    }
    if (err.message?.includes('timed out') || /timeout of \d+ms/i.test(err.message || '')) {
      console.warn(`[${name}] ${err.message} — skipping`);
      return [];
    }
    console.error(`[${name}] scrape error:`, err.message);
    return [];
  }

  // Accumulate results as scrapers complete; global deadline returns whatever is ready.
  const partialRaw: RawSale[] = [];

  const activeScrapers = params.disabledSources?.length
    ? SCRAPERS.filter(s => !params.disabledSources!.includes(s.name))
    : SCRAPERS;

  const allDone = Promise.allSettled(
    activeScrapers.map(async scraper => {
      await scraperSlot();
      const cookie = scraper.name === 'facebook' ? facebookCookie : undefined;
      try {
        const raw = await withTimeout(
          scraper.scrape(params, geo, cookie),
          SCRAPER_TIMEOUT_MS,
          scraper.name,
        ).catch(err => handleScrapeErr(scraper.name, err as { message?: string; response?: { status?: number } }));
        partialRaw.push(...raw);
        return raw;
      } finally {
        scraperRelease();
      }
    })
  );

  await Promise.race([
    allDone,
    new Promise<void>(resolve => setTimeout(resolve, GLOBAL_DEADLINE_MS)),
  ]);

  console.log(`[orchestrator] raw=${partialRaw.length}`);
  const errors: string[] = [];
  const allRaw = partialRaw;

  // Dedup, calculate distance, filter by radius, sort
  const deduped = deduplicateSales(allRaw);
  const withDistance = deduped
    .map(sale => ({
      ...sale,
      distance: Math.round(haversineDistanceMiles(params.lat, params.lng, sale.lat, sale.lng) * 10) / 10,
    }))
    .filter(sale => sale.distance <= params.radius)
    .sort((a, b) => a.distance - b.distance);

  const payload = { sales: withDistance, errors };
  // Cache longer when all scrapers succeeded; shorter TTL when some errored so they retry sooner
  const ttl = errors.length > 0 ? 3 * 60 : config.cache.mergedTtl;
  cacheService.set(key, payload, ttl);
  return payload;
}
