import axios from 'axios';
import * as cheerio from 'cheerio';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

const UA = config.scraper.userAgent;
const BASE = 'https://www.yardsalesearch.com';

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('moving')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

export const yardsalesearchScraper: Scraper = {
  name: 'yardsalesearch',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const cacheKey = `yardsalesearch:${geo.zip}:${params.radius}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    let html: string;
    try {
      const r = await axios.get(`${BASE}/yss_events.jsp`, {
        params: { zip: geo.zip, distance: params.radius },
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
          'Referer': BASE + '/',
        },
        timeout: config.scraper.axiosTimeoutMs,
        maxRedirects: 5,
      });
      html = r.data as string;
    } catch {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    const $ = cheerio.load(html);
    const results: RawSale[] = [];
    const geocodeQueue: Array<{ idx: number; address: string }> = [];

    $('[itemtype*="Event"]').each((_: number, el: cheerio.Element) => {
      try {
        const item = $(el);

        const title = item.find('[itemprop="name"]').first().text().trim();
        if (!title) return;

        const relUrl = item.find('[itemprop="url"]').first().attr('href') || '';
        const sourceUrl = relUrl.startsWith('http') ? relUrl : BASE + relUrl;

        const image = item.find('[itemprop="image"]').first().attr('data-src')
          || item.find('[itemprop="image"]').first().attr('content') || '';

        const startDate = item.find('[itemprop="startDate"]').first().attr('content') || '';
        const endDate = item.find('[itemprop="endDate"]').first().attr('content') || undefined;

        const rawLat = item.find('[itemprop="latitude"]').first().attr('content') || '';
        const rawLng = item.find('[itemprop="longitude"]').first().attr('content') || '';
        const lat = parseFloat(rawLat);
        const lng = parseFloat(rawLng);

        const street   = item.find('[itemprop="streetAddress"]').first().text().trim();
        const locality = item.find('[itemprop="addressLocality"]').first().text().trim();
        // addressRegion appears twice: first = state abbreviation, second = zip code
        const regionSpans = item.find('[itemprop="addressRegion"]');
        const state = regionSpans.eq(0).text().trim();
        const zip   = regionSpans.eq(1).text().trim();

        const address = street && locality && state
          ? `${street}, ${locality}, ${state}${zip ? ' ' + zip : ''}`
          : locality && state
            ? `${locality}, ${state}${zip ? ' ' + zip : ''}`
            : '';
        if (!address) return;

        const desc = item.find('[itemprop="description"]').first().text().trim();

        const idx = results.length;
        results.push({
          title: title.substring(0, 120),
          description: desc.substring(0, 500),
          address,
          lat: isNaN(lat) ? 0 : lat,
          lng: isNaN(lng) ? 0 : lng,
          startDate: startDate || new Date().toISOString().substring(0, 10),
          endDate: endDate?.substring(0, 10),
          saleType: detectSaleType(title),
          source: 'yardsalesearch',
          sourceUrl,
          images: image.startsWith('http') ? [image] : [],
        });

        if (isNaN(lat) || isNaN(lng)) geocodeQueue.push({ idx, address });
      } catch { /* skip malformed */ }
    });

    // Geocode only listings that lack embedded coordinates
    if (geocodeQueue.length > 0) {
      const uniqueAddresses = [...new Set(geocodeQueue.map(q => q.address))];
      const resolved = await Promise.all(
        uniqueAddresses.map(async addr => ({ addr, coords: await forwardGeocode(addr) }))
      );
      const addrMap = new Map(resolved.map(r => [r.addr, r.coords]));
      for (const { idx, address } of geocodeQueue) {
        const coords = addrMap.get(address);
        if (coords) { results[idx].lat = coords.lat; results[idx].lng = coords.lng; }
        else results[idx].lat = NaN;
      }
    }

    const valid = results.filter(r => !isNaN(r.lat) && !isNaN(r.lng));
    cacheService.set(cacheKey, valid, config.cache.scraperTtl);
    return valid;
  },
};
