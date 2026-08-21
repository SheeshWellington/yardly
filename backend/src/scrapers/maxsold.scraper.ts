import axios from 'axios';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';

const STATE_ABBR_TO_FULL: Record<string, string> = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california',
  CO: 'colorado', CT: 'connecticut', DE: 'delaware', FL: 'florida', GA: 'georgia',
  HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa',
  KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine', MD: 'maryland',
  MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi',
  MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new-hampshire',
  NJ: 'new-jersey', NM: 'new-mexico', NY: 'new-york', NC: 'north-carolina',
  ND: 'north-dakota', OH: 'ohio', OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania',
  RI: 'rhode-island', SC: 'south-carolina', SD: 'south-dakota', TN: 'tennessee',
  TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia', WA: 'washington',
  WV: 'west-virginia', WI: 'wisconsin', WY: 'wyoming', DC: 'district-of-columbia',
};

function stateToFull(state: string): string {
  const upper = state.toUpperCase().trim();
  if (upper.length === 2 && STATE_ABBR_TO_FULL[upper]) return STATE_ABBR_TO_FULL[upper];
  return state.toLowerCase().trim().replace(/\s+/g, '-');
}

function citySlug(city: string): string {
  return city.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function detectSaleType(category: string): RawSale['saleType'] {
  const lower = (category || '').toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('downsiz') || lower.includes('moving')) return 'moving';
  if (lower.includes('business') || lower.includes('commercial')) return 'other';
  return 'estate';
}

interface MaxSoldSale {
  saleEntityId: string;
  amAuctionId: number;
  title: string;
  displayRegion?: string;
  distanceMeters?: number;
  saleType?: string;
  saleCategory?: string;
  openTime?: string;
  closeTime?: string;
  numberLots?: number;
  images?: string[];
  appendImgURL?: string;
  address?: {
    city?: string;
    province?: string;
    postalCode?: string;
    lat?: number;
    lng?: number;
  };
}

async function getBuildId(): Promise<string | null> {
  const cacheKey = 'maxsold:buildId';
  const cached = cacheService.get<string>(cacheKey);
  if (cached) return cached;
  try {
    const r = await axios.get('https://maxsold.com/', {
      headers: { 'User-Agent': config.scraper.userAgent },
      timeout: 8000,
    });
    const match = (r.data as string).match(/"buildId":"([^"]+)"/);
    if (!match) return null;
    cacheService.set(cacheKey, match[1], 3600); // cache for 1 hour
    return match[1];
  } catch {
    return null;
  }
}

export const maxsoldScraper: Scraper = {
  name: 'maxsold',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const stateFull = stateToFull(geo.state);
    const city = citySlug(geo.city);
    const cacheKey = `maxsold:${stateFull}:${city}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    const buildId = await getBuildId();
    if (!buildId) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    let sales: MaxSoldSale[] = [];
    try {
      const r = await axios.get(
        `https://maxsold.com/_next/data/${buildId}/usa/${stateFull}/${city}.json`,
        {
          headers: { 'User-Agent': config.scraper.userAgent, 'Accept': 'application/json' },
          timeout: config.scraper.axiosTimeoutMs,
          validateStatus: s => s < 500,
        }
      );
      if (r.status === 200) {
        sales = (r.data?.pageProps?.sales?.data as MaxSoldSale[]) || [];
      }
    } catch {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    const today = new Date().toISOString().substring(0, 10);
    const results: RawSale[] = [];

    for (const s of sales) {
      const addr = s.address;
      if (!addr?.lat || !addr?.lng) continue;

      const lat = addr.lat;
      const lng = addr.lng;
      const addressStr = [addr.city, addr.province, addr.postalCode]
        .filter(Boolean).join(', ');

      const startDate = s.openTime ? s.openTime.substring(0, 10) : today;
      const endDate = s.closeTime ? s.closeTime.substring(0, 10) : undefined;

      const images: string[] = (s.images || [])
        .filter(Boolean)
        .map(img => img.startsWith('http') ? img : `${s.appendImgURL || ''}${img}`)
        .filter(img => img.startsWith('http'))
        .slice(0, 3);

      const sourceUrl = `https://maxsold.com/auction/${s.amAuctionId}`;

      results.push({
        title: s.title.substring(0, 120),
        description: s.title.substring(0, 500),
        address: addressStr,
        lat,
        lng,
        startDate,
        endDate,
        saleType: detectSaleType(s.saleCategory || s.saleType || ''),
        source: 'maxsold',
        sourceUrl,
        images,
      });
    }

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
