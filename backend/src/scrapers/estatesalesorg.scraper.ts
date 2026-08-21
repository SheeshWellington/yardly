import axios from 'axios';
import https from 'https';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';

const httpsAgent = new https.Agent({ keepAlive: true });

const STATE_NAME_TO_ABBR: Record<string, string> = {
  'alabama': 'al', 'alaska': 'ak', 'arizona': 'az', 'arkansas': 'ar',
  'california': 'ca', 'colorado': 'co', 'connecticut': 'ct', 'delaware': 'de',
  'florida': 'fl', 'georgia': 'ga', 'hawaii': 'hi', 'idaho': 'id',
  'illinois': 'il', 'indiana': 'in', 'iowa': 'ia', 'kansas': 'ks',
  'kentucky': 'ky', 'louisiana': 'la', 'maine': 'me', 'maryland': 'md',
  'massachusetts': 'ma', 'michigan': 'mi', 'minnesota': 'mn', 'mississippi': 'ms',
  'missouri': 'mo', 'montana': 'mt', 'nebraska': 'ne', 'nevada': 'nv',
  'new hampshire': 'nh', 'new jersey': 'nj', 'new mexico': 'nm', 'new york': 'ny',
  'north carolina': 'nc', 'north dakota': 'nd', 'ohio': 'oh', 'oklahoma': 'ok',
  'oregon': 'or', 'pennsylvania': 'pa', 'rhode island': 'ri', 'south carolina': 'sc',
  'south dakota': 'sd', 'tennessee': 'tn', 'texas': 'tx', 'utah': 'ut',
  'vermont': 'vt', 'virginia': 'va', 'washington': 'wa', 'west virginia': 'wv',
  'wisconsin': 'wi', 'wyoming': 'wy', 'district of columbia': 'dc',
};
const STATE_ABBR_SET = new Set(Object.values(STATE_NAME_TO_ABBR));

function stateToAbbr(state: string): string {
  const lower = state.toLowerCase().trim();
  if (lower.length === 2 && STATE_ABBR_SET.has(lower)) return lower;
  return STATE_NAME_TO_ABBR[lower] || lower.substring(0, 2);
}

function citySlug(city: string): string {
  return city.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function detectSaleType(title: string): RawSale['saleType'] {
  const lower = title.toLowerCase();
  if (lower.includes('moving')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'estate';
}

interface ESOListing {
  id: number;
  title: string;
  url: string;
  descr?: string;
  date_from?: string;
  date_to?: string;
  address?: string | null;
  city?: string;
  state?: string;
  zip?: string;
  lat?: string | number;
  lon?: string | number;
  hide_address?: number;
  preview_photo?: string;
}

export const estatesalesOrgScraper: Scraper = {
  name: 'estatesalesorg',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const stateAbbr = stateToAbbr(geo.state);
    const city = citySlug(geo.city);
    const cacheKey = `estatesalesorg:${stateAbbr}:${city}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    const url = `https://www.estatesales.org/estate-sales/${stateAbbr}/${city}`;
    const { data: html } = await axios.get(url, {
      headers: {
        'User-Agent': config.scraper.userAgent,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeout: config.scraper.axiosTimeoutMs,
      httpsAgent,
    });

    // Extract embedded JSON listings — no geocoding needed, real coords are included
    const match = (html as string).match(/window\.pageData\.listings\s*=\s*(\[[\s\S]*?\]);/);
    if (!match) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    let listings: ESOListing[];
    try {
      listings = JSON.parse(match[1]) as ESOListing[];
    } catch {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    const today = new Date().toISOString().substring(0, 10);
    const results: RawSale[] = [];

    for (const l of listings) {
      const lat = parseFloat(String(l.lat));
      const lng = parseFloat(String(l.lon));
      if (!lat || !lng || isNaN(lat) || isNaN(lng)) continue;

      const streetAddress = l.hide_address ? null : l.address;
      const address = streetAddress
        ? `${streetAddress}, ${l.city}, ${l.state} ${l.zip}`.trim()
        : `${l.city}, ${l.state} ${l.zip}`.trim();

      const startDate = l.date_from
        ? l.date_from.substring(0, 10)
        : today;
      const endDate = l.date_to
        ? l.date_to.substring(0, 10)
        : undefined;

      const sourceUrl = l.url.startsWith('http')
        ? l.url
        : `https://www.estatesales.org${l.url}`;

      results.push({
        title: l.title.substring(0, 120),
        description: l.title.substring(0, 500),
        address,
        lat,
        lng,
        startDate,
        endDate,
        saleType: detectSaleType(l.title),
        source: 'estatesalesorg',
        sourceUrl,
        images: l.preview_photo ? [l.preview_photo] : [],
      });
    }

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
