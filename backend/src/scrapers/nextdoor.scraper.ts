import axios from 'axios';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';
import { forwardGeocode } from '../services/geocoding.service';

// ── Setup ──────────────────────────────────────────────────────────────────────
//
// Nextdoor requires a logged-in session cookie.
// Set NEXTDOOR_COOKIE in /home/pi/yardly/.env:
//   NEXTDOOR_COOKIE=session=XXXXXX; ...
//
// How to get your cookie (Chrome):
//  1. Log in to nextdoor.com
//  2. Open DevTools → Application → Cookies → https://nextdoor.com
//  3. Copy the full cookie string
//  4. In .env set: NEXTDOOR_COOKIE=<paste here>
//
// ──────────────────────────────────────────────────────────────────────────────

const UA = config.scraper.userAgent;
const ND = 'https://nextdoor.com';

const SALE_KEYWORDS = [
  'garage sale', 'yard sale', 'estate sale', 'moving sale', 'tag sale',
  'rummage', 'cleanout', 'liquidat', 'declutter', 'everything must go',
  'multi-family sale', 'neighborhood sale',
];

function isSalePost(text: string): boolean {
  const lower = text.toLowerCase();
  return SALE_KEYWORDS.some(kw => lower.includes(kw));
}

function detectSaleType(text: string): RawSale['saleType'] {
  const lower = text.toLowerCase();
  if (lower.includes('estate')) return 'estate';
  if (lower.includes('moving')) return 'moving';
  if (lower.includes('multi') || lower.includes('neighborhood')) return 'multi-family';
  return 'garage';
}

interface NDPost {
  id?: string;
  title?: string;
  body?: string;
  content?: string;
  created_at?: string;
  post_url?: string;
  url?: string;
  image_url?: string;
  location?: { city?: string; state?: string };
  address?: string;
}

function extractPosts(html: string): NDPost[] {
  const posts: NDPost[] = [];

  // Nextdoor embeds __NEXT_DATA__ or __APP_STATE__ JSON in the HTML
  const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (nextDataMatch) {
    try {
      const data = JSON.parse(nextDataMatch[1]);
      // Walk the object tree looking for post arrays
      const queue: unknown[] = [data];
      while (queue.length) {
        const node = queue.shift();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node)) {
          for (const item of node) {
            if (item && typeof item === 'object') {
              const p = item as NDPost;
              const text = p.title || p.body || p.content || '';
              if (text && isSalePost(text)) posts.push(p);
              else queue.push(item);
            }
          }
        } else {
          for (const v of Object.values(node as object)) queue.push(v);
        }
      }
    } catch { /* ignore */ }
  }

  return posts;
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
        'Referer': ND + '/',
        'Cache-Control': 'no-cache',
      },
      timeout: 15000,
      maxRedirects: 2,
    });
    return r.data as string;
  } catch {
    return null;
  }
}

function isSessionExpired(html: string): boolean {
  return (
    html.includes('"loginRequired"') ||
    html.includes('id="login-form"') ||
    html.includes('"logged_out"') ||
    html.includes('/login?') ||
    !html.includes('nextdoor')
  );
}

export const nextdoorScraper: Scraper = {
  name: 'nextdoor',

  async scrape(params: SearchParams, geo: GeoLocation, cookie?: string): Promise<RawSale[]> {
    const effectiveCookie = cookie || process.env.NEXTDOOR_COOKIE || '';
    if (!effectiveCookie) return [];

    const cacheKey = `nextdoor:${geo.city.toLowerCase()}:${geo.state.toLowerCase()}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    // Search for garage/yard sale posts in the neighborhood feed
    const searchUrl = `${ND}/search/?query=garage+sale+yard+sale&type=posts`;
    const html = await fetchPage(searchUrl, effectiveCookie);

    if (!html) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    if (isSessionExpired(html)) {
      console.warn('[nextdoor] Session expired — update NEXTDOOR_COOKIE in .env');
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    const posts = extractPosts(html);
    if (posts.length === 0) {
      cacheService.set(cacheKey, [], config.cache.scraperTtl);
      return [];
    }

    const cityCache = new Map<string, { lat: number; lng: number } | null>();
    const results: RawSale[] = [];
    const today = new Date().toISOString().substring(0, 10);

    for (const post of posts) {
      const text = post.title || post.body || post.content || '';
      const addrStr = post.address
        || (post.location?.city && post.location?.state
          ? `${post.location.city}, ${post.location.state}`
          : `${geo.city}, ${geo.state}`);

      if (!cityCache.has(addrStr)) cityCache.set(addrStr, await forwardGeocode(addrStr));
      const coords = cityCache.get(addrStr);
      if (!coords) continue;

      const postUrl = post.post_url || post.url || ND;
      const sourceUrl = postUrl.startsWith('http') ? postUrl : `${ND}${postUrl}`;

      results.push({
        title: (post.title || 'Nextdoor Sale').substring(0, 120),
        description: (post.body || post.content || '').substring(0, 500),
        address: addrStr,
        lat: coords.lat, lng: coords.lng,
        startDate: today,
        saleType: detectSaleType(text),
        source: 'nextdoor',
        sourceUrl,
        images: post.image_url ? [post.image_url] : [],
      });
    }

    cacheService.set(cacheKey, results, config.cache.scraperTtl);
    return results;
  },
};
