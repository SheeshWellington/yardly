import axios from 'axios';
import https from 'https';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

const httpsAgent = new https.Agent({ keepAlive: true });

// Maps US state abbreviations / partial names to Craigslist subdomains
const STATE_TO_CL_REGION: Record<string, string> = {
  AL: 'bham', AK: 'anchorage', AZ: 'phoenix', AR: 'littlerock',
  CA: 'sfbay', CO: 'denver', CT: 'newlondon', DE: 'delaware',
  FL: 'miami', GA: 'atlanta', HI: 'honolulu', ID: 'boise',
  IL: 'chicago', IN: 'indianapolis', IA: 'desmoines', KS: 'wichita',
  KY: 'louisville', LA: 'neworleans', ME: 'maine', MD: 'baltimore',
  MA: 'boston', MI: 'detroit', MN: 'minneapolis', MS: 'gulfport',
  MO: 'stlouis', MT: 'montana', NE: 'omaha', NV: 'lasvegas',
  NH: 'newhampshire', NJ: 'newjersey', NM: 'albuquerque', NY: 'newyork',
  NC: 'charlotte', ND: 'fargo', OH: 'cleveland', OK: 'oklahomacity',
  OR: 'portland', PA: 'philadelphia', RI: 'providence', SC: 'charleston',
  SD: 'rapidcity', TN: 'nashville', TX: 'dallas', UT: 'saltlakecity',
  VT: 'vermont', VA: 'norfolk', WA: 'seattle', WV: 'charlestonwv',
  WI: 'milwaukee', WY: 'wyoming',
};

function getCraigslistRegion(geo: GeoLocation): string {
  const stateLower = geo.state.toLowerCase().trim();
  const displayUpper = (geo.displayName || '').toUpperCase();

  for (const [abbr, region] of Object.entries(STATE_TO_CL_REGION)) {
    if (
      stateLower === abbr.toLowerCase() ||
      displayUpper.includes(`, ${abbr},`) ||
      displayUpper.includes(`, ${abbr} `)
    ) {
      return region;
    }
  }

  const fullNameMap: Record<string, string> = {
    'kentucky': 'louisville', 'tennessee': 'nashville', 'ohio': 'cleveland',
    'indiana': 'indianapolis', 'illinois': 'chicago', 'michigan': 'detroit',
    'florida': 'miami', 'texas': 'dallas', 'california': 'sfbay',
    'new york': 'newyork', 'pennsylvania': 'philadelphia', 'georgia': 'atlanta',
    'north carolina': 'charlotte', 'virginia': 'norfolk', 'washington': 'seattle',
    'colorado': 'denver', 'arizona': 'phoenix', 'minnesota': 'minneapolis',
    'wisconsin': 'milwaukee', 'missouri': 'stlouis', 'oregon': 'portland',
    'louisiana': 'neworleans', 'alabama': 'bham', 'oklahoma': 'oklahomacity',
    'nevada': 'lasvegas', 'utah': 'saltlakecity', 'iowa': 'desmoines',
    'kansas': 'wichita', 'arkansas': 'littlerock', 'mississippi': 'gulfport',
    'south carolina': 'charleston', 'maryland': 'baltimore', 'massachusetts': 'boston',
    'connecticut': 'newlondon', 'nebraska': 'omaha', 'new mexico': 'albuquerque',
    'new jersey': 'newjersey', 'new hampshire': 'newhampshire',
  };
  return fullNameMap[stateLower] || 'chicago';
}

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate sale')) return 'estate';
  if (lower.includes('moving sale') || lower.includes('moving out')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

interface CLJsonLdItem {
  name?: string;
  url?: string;
  description?: string;
  image?: string[];
  offers?: {
    availabilityStarts?: string;
    availableAtOrFrom?: {
      geo?: { latitude?: number; longitude?: number };
      address?: {
        streetAddress?: string;
        addressLocality?: string;
        addressRegion?: string;
        postalCode?: string;
      };
    };
  };
}

export const craigslistScraper: Scraper = {
  name: 'craigslist',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    const region = getCraigslistRegion(geo);
    const cacheKey = `craigslist:${region}:${params.radius}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    // gms = "Garage & Moving Sales" — the current Craigslist category for yard/garage sales
    const { data: html } = await axios.get(
      `https://${region}.craigslist.org/search/gms`,
      {
        params: {
          postal: geo.zip || undefined,
          search_distance: params.radius,
        },
        headers: {
          'User-Agent': config.scraper.userAgent,
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
          'Referer': `https://${region}.craigslist.org/`,
        },
        timeout: config.scraper.axiosTimeoutMs,
        httpsAgent,
      }
    );

    // Craigslist's React app embeds listings as JSON-LD when results exist
    const match = (html as string).match(/id="ld_searchpage_results"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) {
      cacheService.set(cacheKey, [], config.cache.craigslistTtl);
      return [];
    }

    let itemList: { item?: CLJsonLdItem }[] = [];
    try {
      const parsed = JSON.parse(match[1]);
      itemList = parsed.itemListElement || [];
    } catch {
      cacheService.set(cacheKey, [], config.cache.craigslistTtl);
      return [];
    }

    if (itemList.length === 0) {
      cacheService.set(cacheKey, [], config.cache.craigslistTtl);
      return [];
    }

    const today = new Date().toISOString().substring(0, 10);
    const results: RawSale[] = [];

    for (const entry of itemList) {
      const item = entry.item;
      if (!item?.name) continue;

      const geo2 = item.offers?.availableAtOrFrom;
      const lat = geo2?.geo?.latitude;
      const lng = geo2?.geo?.longitude;
      if (!lat || !lng) continue;

      const addrObj = geo2?.address;
      const streetAddress = addrObj?.streetAddress;
      const addressStr = streetAddress
        ? `${streetAddress}, ${addrObj?.addressLocality}, ${addrObj?.addressRegion} ${addrObj?.postalCode}`.trim()
        : `${addrObj?.addressLocality || geo.city}, ${addrObj?.addressRegion || geo.state}`;

      // Try geocoding if we only have city-level
      let finalLat = lat;
      let finalLng = lng;
      if (!streetAddress && addressStr) {
        const coords = await forwardGeocode(addressStr);
        if (coords) { finalLat = coords.lat; finalLng = coords.lng; }
      }

      const startDate = item.offers?.availabilityStarts
        ? item.offers.availabilityStarts.substring(0, 10)
        : today;

      const images = (item.image || []).filter(u => u.startsWith('http')).slice(0, 3);

      results.push({
        title: item.name.substring(0, 120),
        description: (item.description || item.name).substring(0, 500),
        address: addressStr,
        lat: finalLat,
        lng: finalLng,
        startDate: isNaN(new Date(startDate).getTime()) ? today : startDate,
        saleType: detectSaleType(item.name + ' ' + (item.description || '')),
        source: 'craigslist',
        sourceUrl: item.url || '',
        images,
      });
    }

    cacheService.set(cacheKey, results, config.cache.craigslistTtl);
    return results;
  },
};
