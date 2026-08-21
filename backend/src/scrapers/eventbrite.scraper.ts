import axios from 'axios';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

const UA = config.scraper.userAgent;

function stateSlug(state: string): string {
  return state.toLowerCase().replace(/\s+/g, '-');
}

function citySlug(city: string): string {
  return city.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('moving')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

interface LdJsonEvent {
  '@type'?: string;
  name?: string;
  startDate?: string;
  endDate?: string;
  url?: string;
  image?: string | string[];
  location?: {
    address?: {
      streetAddress?: string;
      addressLocality?: string;
      addressRegion?: string;
      postalCode?: string;
    };
    geo?: { latitude?: number; longitude?: number };
  };
}

function extractEvents(html: string): LdJsonEvent[] {
  const events: LdJsonEvent[] = [];
  const scriptRe = /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = scriptRe.exec(html)) !== null) {
    try {
      const data = JSON.parse(m[1]);
      const items: unknown[] = Array.isArray(data) ? data : [data];
      for (const item of items) {
        const ev = item as LdJsonEvent;
        if (ev['@type'] === 'Event' && ev.name) events.push(ev);
      }
    } catch { /* skip malformed */ }
  }
  return events;
}

export const eventbriteScraper: Scraper = {
  name: 'eventbrite',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const today = new Date().toISOString().substring(0, 10);
    const cacheKey = `eventbrite:${geo.city.toLowerCase()}:${geo.state.toLowerCase()}:${today}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    const locationSlug = `${stateSlug(geo.state)}--${citySlug(geo.city)}`;
    const urls = [
      `https://www.eventbrite.com/d/${locationSlug}/garage-sale--yard-sale/?start_date=${today}`,
      `https://www.eventbrite.com/d/${locationSlug}/estate-sale/?start_date=${today}`,
    ];

    const htmlPages = await Promise.all(urls.map(async url => {
      try {
        const r = await axios.get(url, {
          headers: {
            'User-Agent': UA,
            'Accept': 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          timeout: config.scraper.axiosTimeoutMs,
          maxRedirects: 3,
        });
        return r.data as string;
      } catch {
        return null;
      }
    }));

    const seen = new Set<string>();
    const allEvents: LdJsonEvent[] = [];
    for (const html of htmlPages) {
      if (!html) continue;
      for (const ev of extractEvents(html)) {
        const key = ev.url || ev.name || '';
        if (!seen.has(key)) {
          seen.add(key);
          allEvents.push(ev);
        }
      }
    }

    if (allEvents.length === 0) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    const coordsCache = new Map<string, { lat: number; lng: number } | null>();
    const results: RawSale[] = [];

    for (const ev of allEvents) {
      const addr = ev.location?.address;
      const geo2 = ev.location?.geo;

      let lat = geo2?.latitude ?? null;
      let lng = geo2?.longitude ?? null;

      if (lat === null || lng === null) {
        const addrStr = addr
          ? [addr.streetAddress, addr.addressLocality, addr.addressRegion, addr.postalCode]
              .filter(Boolean).join(', ')
          : `${geo.city}, ${geo.state}`;
        if (!coordsCache.has(addrStr)) coordsCache.set(addrStr, await forwardGeocode(addrStr));
        const coords = coordsCache.get(addrStr);
        if (!coords) continue;
        lat = coords.lat;
        lng = coords.lng;
      }

      const address = addr
        ? [addr.streetAddress, addr.addressLocality, addr.addressRegion].filter(Boolean).join(', ')
        : `${geo.city}, ${geo.state}`;

      const images = ev.image
        ? (Array.isArray(ev.image) ? ev.image : [ev.image]).slice(0, 3)
        : [];

      results.push({
        title: (ev.name || 'Eventbrite Sale').substring(0, 120),
        description: '',
        address,
        lat,
        lng,
        startDate: ev.startDate ? ev.startDate.substring(0, 10) : today,
        endDate: ev.endDate ? ev.endDate.substring(0, 10) : undefined,
        saleType: detectSaleType(ev.name || ''),
        source: 'eventbrite',
        sourceUrl: ev.url || 'https://www.eventbrite.com',
        images,
      });
    }

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
