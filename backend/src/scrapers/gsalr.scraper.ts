import axios from 'axios';
import https from 'https';
import * as cheerio from 'cheerio';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

const UA = config.scraper.userAgent;
const httpsAgent = new https.Agent({ keepAlive: true });

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('moving')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

async function getSessionCookieAndUrl(location: string): Promise<{ cookie: string; listUrl: string } | null> {
  try {
    const r = await axios.get('https://gsalr.com/block/home.html', {
      params: { set: location, jump: 1 },
      headers: {
        'User-Agent': UA,
        'Accept': '*/*',
        'Referer': 'https://gsalr.com/',
      },
      timeout: 8000,
      maxRedirects: 5,
      httpsAgent,
    });
    const cookies = (r.headers['set-cookie'] as string[] | undefined) || [];
    const cookie = cookies.map(c => c.split(';')[0]).join('; ');
    const urlMatch = (r.data as string).match(/<url>([^<]+)<\/url>/);
    const listUrl = urlMatch?.[1] || '';
    if (!cookie || !listUrl) return null;
    return { cookie, listUrl };
  } catch {
    return null;
  }
}

export const gsalrScraper: Scraper = {
  name: 'gsalr',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const location = `${geo.city}, ${geo.state}`;
    const cacheKey = `gsalr:${location}:${params.radius}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    // ── Step 1: Set location session, get redirect URL ────────────────────────
    const session = await getSessionCookieAndUrl(location);
    if (!session) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    // ── Step 2: Fetch city listings page ──────────────────────────────────────
    let html: string;
    try {
      const r = await axios.get(session.listUrl, {
        headers: {
          'User-Agent': UA,
          'Cookie': session.cookie,
          'Accept': 'text/html,application/xhtml+xml',
          'Referer': 'https://gsalr.com/',
        },
        timeout: config.scraper.axiosTimeoutMs,
        maxRedirects: 5,
        httpsAgent,
      });
      html = r.data as string;
    } catch {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    // ── Step 3: Parse listings ─────────────────────────────────────────────────
    const $ = cheerio.load(html);
    const geocodeQueue: Array<{ i: number; address: string }> = [];
    type Draft = {
      title: string;
      sourceUrl: string;
      imgSrc: string;
      startDate: string;
      endDate?: string;
      saleTypeText: string;
      address: string;
    };
    const drafts: Draft[] = [];

    // Skip index 0 (the "Showing N of M sales" paragraph)
    $('.listing').slice(1).each((_: number, el: cheerio.Element) => {
      try {
        const item = $(el);

        const titleEl = item.find('a.sale-title').first();
        const title = titleEl.text().trim();
        const sourceUrl = (titleEl.attr('href') || '').split('?')[0]; // strip ?gallery=1
        if (!title || !sourceUrl) return;

        const imgEl = item.find('.thumb img').first();
        const imgSrc = imgEl.attr('src') || '';

        // Structured address from microdata
        const street = item.find('[itemprop="streetAddress"]').text().replace(/\s+/g, ' ').trim();
        const city   = item.find('[itemprop="addressLocality"]').text().trim();
        const state  = item.find('[itemprop="addressRegion"]').text().trim();
        const zip    = item.find('[itemprop="postalCode"]').text().trim();
        const address = street && city && state
          ? `${street}, ${city}, ${state}${zip ? ' ' + zip : ''}`
          : '';

        // ISO dates from <meta> tags
        const startDate = item.find('[itemprop="startDate"]').attr('content') || '';
        const endDate   = item.find('[itemprop="endDate"]').attr('content') || undefined;

        const saleTypeText = item.find('.sale-type,.type h4').first().text();

        drafts.push({ title, sourceUrl, imgSrc, startDate, endDate, saleTypeText, address });
        if (address) geocodeQueue.push({ i: drafts.length - 1, address });
      } catch {
        // skip malformed
      }
    });

    if (drafts.length === 0) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    // ── Step 4: Geocode addresses in parallel ─────────────────────────────────
    const uniqueAddresses = [...new Set(geocodeQueue.map(q => q.address))];
    const resolved = await Promise.all(
      uniqueAddresses.map(async addr => ({ addr, coords: await forwardGeocode(addr) }))
    );
    const addressCache = new Map(resolved.map(r => [r.addr, r.coords]));
    const coordsMap = new Map<number, { lat: number; lng: number }>();
    for (const { i, address } of geocodeQueue) {
      const coords = addressCache.get(address);
      if (coords) coordsMap.set(i, coords);
    }

    // ── Step 5: Build RawSale objects ─────────────────────────────────────────
    const results: RawSale[] = [];
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      const coords = coordsMap.get(i);
      if (!coords) continue; // skip if no coords

      results.push({
        title: d.title.substring(0, 120),
        description: d.title.substring(0, 500),
        address: d.address,
        lat: coords.lat,
        lng: coords.lng,
        startDate: d.startDate || new Date().toISOString().substring(0, 10),
        endDate: d.endDate,
        saleType: detectSaleType(d.saleTypeText || d.title),
        source: 'gsalr',
        sourceUrl: d.sourceUrl,
        images: d.imgSrc.startsWith('http') ? [d.imgSrc] : [],
      });
    }

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
