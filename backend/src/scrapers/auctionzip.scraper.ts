import axios from 'axios';
import * as cheerio from 'cheerio';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

const UA = config.scraper.userAgent;
const BASE = 'https://www.auctionzip.com';

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('moving') || lower.includes('liquidat')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

interface ApiListing {
  id?: number | string;
  title?: string;
  auction_date?: string;
  start_date?: string;
  end_date?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  url?: string;
  image_url?: string;
  lat?: number | string;
  lng?: number | string;
  latitude?: number | string;
  longitude?: number | string;
}

async function tryJsonApi(zip: string, radius: number): Promise<RawSale[] | null> {
  try {
    const r = await axios.get(`${BASE}/api/listings/upcoming/`, {
      params: { zipcode: zip, radius, category: 'estate-sale', limit: 50 },
      headers: { 'User-Agent': UA, 'Accept': 'application/json' },
      timeout: config.scraper.axiosTimeoutMs,
    });
    const data = r.data as { listings?: ApiListing[] } | ApiListing[];
    const listings: ApiListing[] = Array.isArray(data) ? data : (data.listings ?? []);
    if (!listings.length) return null;

    const coordsCache = new Map<string, { lat: number; lng: number } | null>();
    const results: RawSale[] = [];
    for (const l of listings) {
      const rawLat = l.lat ?? l.latitude;
      const rawLng = l.lng ?? l.longitude;
      let lat = rawLat != null ? parseFloat(String(rawLat)) : NaN;
      let lng = rawLng != null ? parseFloat(String(rawLng)) : NaN;

      if (isNaN(lat) || isNaN(lng)) {
        const addrStr = [l.address, l.city, l.state, l.zip].filter(Boolean).join(', ');
        if (!addrStr) continue;
        if (!coordsCache.has(addrStr)) coordsCache.set(addrStr, await forwardGeocode(addrStr));
        const c = coordsCache.get(addrStr);
        if (!c) continue;
        lat = c.lat; lng = c.lng;
      }

      const address = [l.address, l.city, l.state].filter(Boolean).join(', ');
      const startDate = (l.auction_date || l.start_date || new Date().toISOString().substring(0, 10)).substring(0, 10);

      results.push({
        title: (l.title || 'Auction').substring(0, 120),
        description: '',
        address: address || `${zip}`,
        lat, lng,
        startDate,
        endDate: l.end_date ? l.end_date.substring(0, 10) : undefined,
        saleType: detectSaleType(l.title || ''),
        source: 'auctionzip',
        sourceUrl: l.url ? (l.url.startsWith('http') ? l.url : `${BASE}${l.url}`) : BASE,
        images: l.image_url ? [l.image_url] : [],
      });
    }
    return results.length ? results : null;
  } catch {
    return null;
  }
}

async function scrapeHtml(zip: string): Promise<RawSale[]> {
  let html: string;
  try {
    const r = await axios.get(`${BASE}/ZIP-Code-Auctions/${zip}.html`, {
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml',
        'Referer': BASE + '/',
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

  // AuctionZip listing cards use .listing-card or .auction-listing class patterns
  $('.listing-card, .auction-listing, [class*="listing"]').each((_: number, el: cheerio.Element) => {
    try {
      const item = $(el);
      const title = item.find('h2, h3, .title, [class*="title"]').first().text().trim();
      if (!title) return;
      if (!detectSaleType(title) && !title.toLowerCase().includes('sale') && !title.toLowerCase().includes('auction')) return;

      const relHref = item.find('a').first().attr('href') || '';
      const sourceUrl = relHref.startsWith('http') ? relHref : (relHref ? `${BASE}${relHref}` : BASE);

      const dateText = item.find('[class*="date"], time').first().text().trim();
      const dateMatch = dateText.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
      let startDate = new Date().toISOString().substring(0, 10);
      if (dateMatch) {
        const y = dateMatch[3].length === 2 ? '20' + dateMatch[3] : dateMatch[3];
        startDate = `${y}-${dateMatch[1].padStart(2, '0')}-${dateMatch[2].padStart(2, '0')}`;
      }

      const addrText = item.find('[class*="address"], [class*="location"], address').first().text().replace(/\s+/g, ' ').trim();
      if (!addrText) return;

      const imgSrc = item.find('img').first().attr('src') || '';

      (async () => {
        if (!coordsCache.has(addrText)) coordsCache.set(addrText, await forwardGeocode(addrText));
        const coords = coordsCache.get(addrText);
        if (!coords) return;
        results.push({
          title: title.substring(0, 120),
          description: '',
          address: addrText,
          lat: coords.lat, lng: coords.lng,
          startDate,
          saleType: detectSaleType(title),
          source: 'auctionzip',
          sourceUrl,
          images: imgSrc.startsWith('http') ? [imgSrc] : [],
        });
      })();
    } catch { /* skip */ }
  });

  // Wait for all geocoding (fire-and-forget above is intentional — we return after small delay)
  await new Promise(r => setTimeout(r, 100));
  return results;
}

export const auctionzipScraper: Scraper = {
  name: 'auctionzip',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const cacheKey = `auctionzip:${geo.zip}:${params.radius}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    if (!geo.zip) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    // JSON API is 403-blocked on most residential/cloud IPs; skip directly to HTML fallback.
    const results = await scrapeHtml(geo.zip);

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
