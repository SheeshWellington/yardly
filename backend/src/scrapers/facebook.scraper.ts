import axios from 'axios';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

// ── Setup ──────────────────────────────────────────────────────────────────────
//
// Facebook Marketplace requires a valid browser session cookie.
// Set FACEBOOK_COOKIE in your .env file.
//
// How to get your cookies (Chrome):
//  1. Log in to Facebook at facebook.com
//  2. Open DevTools → Application → Cookies → https://www.facebook.com
//  3. Copy the values for: c_user, xs, datr, sb
//  4. In .env set:  FACEBOOK_COOKIE=c_user=XXXXXX; xs=XXXXXX; datr=XXXXXX; sb=XXXXXX
//
// Session cookies typically last 30–90 days. If this scraper returns 0 results and
// the server log shows "[facebook] session expired", refresh them using the steps above.
//
// ──────────────────────────────────────────────────────────────────────────────

const UA = config.scraper.userAgent;
const FB = 'https://www.facebook.com';

// Facebook ignores lat/lng URL params and uses the account's location.
// The location-slug URL format (/marketplace/{city-state}/search/) DOES respect geography.
const STATE_SLUGS: Record<string, string> = {
  AL:'alabama', AK:'alaska', AZ:'arizona', AR:'arkansas', CA:'california',
  CO:'colorado', CT:'connecticut', DE:'delaware', FL:'florida', GA:'georgia',
  HI:'hawaii', ID:'idaho', IL:'illinois', IN:'indiana', IA:'iowa', KS:'kansas',
  KY:'kentucky', LA:'louisiana', ME:'maine', MD:'maryland', MA:'massachusetts',
  MI:'michigan', MN:'minnesota', MS:'mississippi', MO:'missouri', MT:'montana',
  NE:'nebraska', NV:'nevada', NH:'new-hampshire', NJ:'new-jersey', NM:'new-mexico',
  NY:'new-york', NC:'north-carolina', ND:'north-dakota', OH:'ohio', OK:'oklahoma',
  OR:'oregon', PA:'pennsylvania', RI:'rhode-island', SC:'south-carolina',
  SD:'south-dakota', TN:'tennessee', TX:'texas', UT:'utah', VT:'vermont',
  VA:'virginia', WA:'washington', WV:'west-virginia', WI:'wisconsin', WY:'wyoming',
  DC:'district-of-columbia',
};

function locationSlug(city: string, state: string): string {
  const stateSlug = STATE_SLUGS[state.toUpperCase()] ?? state.toLowerCase().replace(/\s+/g, '-');
  const citySlug  = city.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${citySlug}-${stateSlug}`;
}

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('moving')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

// The Relay store contains ALL cached listing nodes — filter to sale events only.
const SALE_KEYWORDS = [
  'garage sale', 'yard sale', 'estate sale', 'moving sale', 'tag sale',
  'rummage', 'cleanout', 'clean out', 'liquidat', 'declutter',
  'everything must go', 'multi-family sale', 'neighborhood sale',
];
// Exclude real-estate and other non-sale-event titles that contain "sale"
const EXCLUDE_KEYWORDS = [
  'house for sale', 'home for sale', 'property for sale', 'land for sale',
  'lot for sale', 'condo for sale', 'apartment for sale', 'car for sale',
  'truck for sale', 'vehicle for sale', 'boat for sale', 'rv for sale',
  'sq ft', 'bed ', 'bath ', 'bedroom', 'bathroom', 'sqft',
];
function isGarageSaleTitle(title: string): boolean {
  const lower = title.toLowerCase();
  if (EXCLUDE_KEYWORDS.some(kw => lower.includes(kw))) return false;
  return SALE_KEYWORDS.some(kw => lower.includes(kw));
}

interface FBListing {
  id: string;
  title: string;
  city: string;
  state: string;
  lat: number | null;
  lng: number | null;
  image: string;
}

// Facebook embeds all Relay/GraphQL store data as JSON in <script> tags.
// We extract listing objects by finding "marketplace_listing_title" keys and
// pulling the surrounding city/state/coordinates context.
function extractListings(html: string): FBListing[] {
  const results: FBListing[] = [];
  const seen = new Set<string>();

  // Each marketplace listing node contains "marketplace_listing_title":"..."
  const titleRe = /"marketplace_listing_title"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;

  while ((m = titleRe.exec(html)) !== null) {
    const rawTitle = m[1];
    const titlePos = m.index;

    // Dedup by title
    if (seen.has(rawTitle)) continue;
    seen.add(rawTitle);

    // Search a window around the title for related fields
    const before = html.substring(Math.max(0, titlePos - 3000), titlePos);
    const after  = html.substring(titlePos, titlePos + 3000);

    // Listing ID — 15–20 digit number in the JSON preceding this title
    const idMatch = before.match(/"id"\s*:\s*"(\d{15,20})"[^}]*$/);
    const id = idMatch ? idMatch[1] : '';

    // City / state — Facebook uses "reverse_geocode":{"city":"...","state":"..."}
    // or "location_text":{"text":"City, State"}
    let city = '';
    let state = '';
    const revGeoMatch = after.match(/"city"\s*:\s*"([^"]+)"[^}]*"state"\s*:\s*"([^"]+)"/);
    if (revGeoMatch) {
      city  = revGeoMatch[1];
      state = revGeoMatch[2];
    } else {
      // Fallback: "location_text":{"text":"City, ST"}
      const locTextMatch = after.match(/"location_text"\s*:\s*\{\s*"text"\s*:\s*"([^,]+),\s*([A-Z]{2})"/);
      if (locTextMatch) {
        city  = locTextMatch[1].trim();
        state = locTextMatch[2].trim();
      }
    }

    // Lat / lng — present when Facebook exposes approximate coordinates
    const latMatch = after.match(/"latitude"\s*:\s*([-\d.]+)/);
    const lngMatch = after.match(/"longitude"\s*:\s*([-\d.]+)/);
    const lat = latMatch ? parseFloat(latMatch[1]) : null;
    const lng = lngMatch ? parseFloat(lngMatch[1]) : null;

    // Primary image URL
    const imgMatch = after.match(/"uri"\s*:\s*"(https:\/\/[^"]*?scontent[^"]*?)"/);
    const image = imgMatch
      ? imgMatch[1].replace(/\\u0025/g, '%').replace(/\\\//g, '/')
      : '';

    // Require title + location signal + looks like a sale event (not a car/house/item listing)
    if (rawTitle && (city || lat)) {
      const title = rawTitle.replace(/\\u([\dA-Fa-f]{4})/g, (_, h) =>
        String.fromCharCode(parseInt(h, 16))
      );
      if (isGarageSaleTitle(title)) {
        results.push({ id, title, city, state, lat, lng, image });
      }
    }
  }

  return results;
}

async function fetchPage(url: string, cookie: string): Promise<string | null> {
  try {
    const r = await axios.get(url, {
      headers: {
        'User-Agent': UA,
        'Cookie': cookie,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Cache-Control': 'no-cache',
      },
      timeout: 15000,
      maxRedirects: 2,
    });
    return r.data as string;
  } catch (err: unknown) {
    const anyErr = err as { response?: { status?: number }; message?: string };
    const status = anyErr?.response?.status;
    if (status === 302 || status === 303) {
      console.warn('[facebook] Redirected to login — FACEBOOK_COOKIE may be expired');
    } else {
      console.warn('[facebook] Request failed:', anyErr?.message || status);
    }
    return null;
  }
}

function isSessionExpired(html: string): boolean {
  return (
    html.includes('"loginRequired"') ||
    html.includes('id="login_form"') ||
    html.includes('"login_page"') ||
    !html.includes('marketplace')
  );
}

export const facebookScraper: Scraper = {
  name: 'facebook',

  async scrape(params: SearchParams, geo: GeoLocation, cookie?: string): Promise<RawSale[]> {
    const effectiveCookie = cookie || process.env.FACEBOOK_COOKIE || '';
    if (!effectiveCookie) return []; // not configured — silently skip

    // FB results are anchored to the account's marketplace location, not the search lat/lng.
    // Cache per city so repeat searches for the same area hit the cache.
    const cacheKey = `facebook:${geo.city.toLowerCase()}:${geo.state.toLowerCase()}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    const slug        = locationSlug(geo.city, geo.state);
    const categoryUrl = `${FB}/marketplace/${slug}/search/?query=garage+sale+yard+sale&sortBy=creation_time_descend`;
    const estateUrl   = `${FB}/marketplace/${slug}/search/?query=estate+sale&sortBy=creation_time_descend`;

    // Fetch both pages in parallel
    const [catHtml, estateHtml] = await Promise.all([
      fetchPage(categoryUrl, effectiveCookie),
      fetchPage(estateUrl,   effectiveCookie),
    ]);

    // Check session validity on the first successful response
    const firstHtml = catHtml || estateHtml;
    if (!firstHtml) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }
    if (isSessionExpired(firstHtml)) {
      console.warn('[facebook] Session expired — update FACEBOOK_COOKIE in .env');
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    // Extract and deduplicate listings from both pages
    const seen = new Set<string>();
    const fbListings: FBListing[] = [];

    for (const html of [catHtml, estateHtml]) {
      if (!html) continue;
      for (const listing of extractListings(html)) {
        const key = listing.id || listing.title;
        if (!seen.has(key)) {
          seen.add(key);
          fbListings.push(listing);
        }
      }
    }

    if (fbListings.length === 0) {
      console.warn('[facebook] Parsed 0 listings — HTML structure may have changed or no sale listings in area');
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    // Geocode listings that have city+state but no lat/lng.
    // Deduplicate by city so all listings in the same city share one geocode call.
    const cityCache = new Map<string, { lat: number; lng: number } | null>();
    const results: RawSale[] = [];
    for (const listing of fbListings) {
      let lat = listing.lat;
      let lng = listing.lng;

      if (lat === null || lng === null) {
        if (listing.city && listing.state) {
          const key = `${listing.city}, ${listing.state}`;
          if (!cityCache.has(key)) {
            cityCache.set(key, await forwardGeocode(key));
          }
          const coords = cityCache.get(key);
          if (!coords) continue;
          lat = coords.lat;
          lng = coords.lng;
        } else {
          continue;
        }
      }

      const itemUrl = listing.id
        ? `${FB}/marketplace/item/${listing.id}/`
        : `${FB}/marketplace/`;

      const address = listing.city && listing.state
        ? `${listing.city}, ${listing.state}`
        : `${geo.city}, ${geo.state}`;

      results.push({
        title: listing.title.substring(0, 120),
        description: '',
        address,
        lat,
        lng,
        startDate: new Date().toISOString().substring(0, 10),
        saleType: detectSaleType(listing.title),
        source: 'facebook',
        sourceUrl: itemUrl,
        images: listing.image ? [listing.image] : [],
      });
    }

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
