import axios from 'axios';
import * as cheerio from 'cheerio';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

const UA = config.scraper.userAgent;
const BASE = 'https://www.yardsaletreasuremap.com';

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('moving')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

// YSTM uses Firebase Realtime Database (requires auth) — no public REST API exists.

async function scrapeHtml(geo: GeoLocation, params: SearchParams): Promise<RawSale[]> {
  let html: string;
  try {
    const r = await axios.get(`${BASE}/`, {
      params: { zip: geo.zip || `${geo.city}, ${geo.state}`, radius: params.radius },
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml',
        'Referer': BASE,
      },
      timeout: config.scraper.axiosTimeoutMs,
      maxRedirects: 3,
    });
    html = r.data as string;
  } catch {
    return [];
  }

  const $ = cheerio.load(html);
  const coordsCache = new Map<string, { lat: number; lng: number } | null>();
  const results: RawSale[] = [];
  const today = new Date().toISOString().substring(0, 10);

  // Try common listing card selectors
  $('[class*="sale"], [class*="listing"], [class*="event"]').each((_: number, el: cheerio.Element) => {
    try {
      const item = $(el);
      const title = item.find('h2, h3, [class*="title"]').first().text().trim();
      if (!title || title.length < 5) return;

      const addrText = item.find('[class*="address"], [class*="location"], address').first().text().replace(/\s+/g, ' ').trim();
      if (!addrText) return;

      const relHref = item.find('a').first().attr('href') || '';
      const sourceUrl = relHref.startsWith('http') ? relHref : (relHref ? `${BASE}${relHref}` : BASE);
      const imgSrc = item.find('img').first().attr('src') || '';

      (async () => {
        if (!coordsCache.has(addrText)) coordsCache.set(addrText, await forwardGeocode(addrText));
        const coords = coordsCache.get(addrText);
        if (!coords) return;
        results.push({
          title: title.substring(0, 120), description: '',
          address: addrText, lat: coords.lat, lng: coords.lng,
          startDate: today, saleType: detectSaleType(title),
          source: 'ystm', sourceUrl,
          images: imgSrc.startsWith('http') ? [imgSrc] : [],
        });
      })();
    } catch { /* skip */ }
  });

  await new Promise(r => setTimeout(r, 200));
  return results;
}

export const ystmScraper: Scraper = {
  name: 'ystm',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const cacheKey = `ystm:${Math.round(params.lat * 100)}:${Math.round(params.lng * 100)}:${params.radius}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    const results = await scrapeHtml(geo, params);

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
