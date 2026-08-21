import axios from 'axios';
import https from 'https';
import { config } from '../config';
import { cacheService } from './cache.service';
import { db } from '../db';
import { GeoLocation } from '../types/sale.types';

// Persistent HTTPS agent so Photon connections are reused (avoids 5s TLS handshake per call)
const photonAgent = new https.Agent({ keepAlive: true, maxSockets: 20 });

class NominatimQueue {
  private queue: Array<() => void> = [];
  private processing = false;
  private lastCallTime = 0;
  private backoffUntil = 0;

  async enqueue<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push(async () => {
        try {
          const result = await fn();
          resolve(result);
        } catch (err) {
          reject(err);
        }
      });
      this.processQueue();
    });
  }

  setBackoff(ms: number) {
    this.backoffUntil = Date.now() + ms;
  }

  isBackingOff(): boolean {
    return Date.now() < this.backoffUntil;
  }

  private async processQueue() {
    if (this.processing) return;
    this.processing = true;
    while (this.queue.length > 0) {
      if (this.isBackingOff()) {
        await new Promise(r => setTimeout(r, this.backoffUntil - Date.now()));
      }
      const now = Date.now();
      const elapsed = now - this.lastCallTime;
      if (elapsed < config.nominatim.minIntervalMs) {
        await new Promise(r => setTimeout(r, config.nominatim.minIntervalMs - elapsed));
      }
      const task = this.queue.shift();
      if (task) {
        this.lastCallTime = Date.now();
        await task();
      }
    }
    this.processing = false;
  }
}

const queue = new NominatimQueue();
const nominatimHeaders = {
  'User-Agent': config.nominatim.userAgent,
  'Accept': 'application/json',
};

const dbGet = db.prepare('SELECT value FROM geocode_cache WHERE cache_key = ?');
const dbSet = db.prepare(
  'INSERT OR REPLACE INTO geocode_cache (cache_key, value, cached_at) VALUES (?, ?, ?)'
);

function dbCacheGet<T>(key: string): T | null {
  const row = dbGet.get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : null;
}

function dbCacheSet(key: string, value: unknown): void {
  dbSet.run(key, JSON.stringify(value), Date.now());
}

async function reverseGeoPhoton(lat: number, lng: number): Promise<GeoLocation | null> {
  try {
    // Request multiple results so we can find one with a postcode
    const { data } = await axios.get('https://photon.komoot.io/reverse', {
      params: { lat, lon: lng, limit: 5 },
      headers: { 'User-Agent': config.nominatim.userAgent },
      timeout: 10000,
      httpsAgent: photonAgent,
    });
    const features: Array<{ properties: Record<string, string> }> = data?.features || [];
    if (!features.length) return null;

    // Prefer the result that has city + state + postcode; fall back gracefully
    const best = features.find(f => f.properties.city && f.properties.postcode)
      || features.find(f => f.properties.city)
      || features[0];
    const props = best.properties;
    return {
      zip: props.postcode || '',
      city: props.city || props.locality || props.district || props.county || '',
      state: props.state || '',
      displayName: [props.name, props.city, props.state, props.country].filter(Boolean).join(', '),
    };
  } catch {
    return null;
  }
}

// Limit concurrent Photon requests so we don't fire 200 simultaneous connections on cold cache
const MAX_PHOTON_CONCURRENT = 5;
let photonActive = 0;
const photonQueue: Array<() => void> = [];
function photonSlot(): Promise<void> {
  return new Promise(resolve => {
    if (photonActive < MAX_PHOTON_CONCURRENT) { photonActive++; resolve(); }
    else { photonQueue.push(() => { photonActive++; resolve(); }); }
  });
}
function photonRelease() {
  photonActive--;
  const next = photonQueue.shift();
  if (next) next();
}

async function forwardGeoPhoton(address: string, biasLat?: number, biasLng?: number): Promise<{ lat: number; lng: number } | null> {
  await photonSlot();
  try {
    // Default bias: geographic center of the contiguous US so ambiguous addresses
    // resolve to the US rather than a foreign country with the same street name.
    const lat = biasLat ?? 39.5;
    const lon = biasLng ?? -98.35;
    const { data } = await axios.get('https://photon.komoot.io/api/', {
      params: { q: address, limit: 1, lat, lon },
      headers: { 'User-Agent': config.nominatim.userAgent },
      timeout: 10000,
      httpsAgent: photonAgent,
    });
    const feat = data?.features?.[0];
    if (!feat?.geometry?.coordinates) return null;
    const [lng2, lat2] = feat.geometry.coordinates as [number, number];
    return { lat: lat2, lng: lng2 };
  } catch {
    return null;
  } finally {
    photonRelease();
  }
}

export async function reverseGeocode(lat: number, lng: number): Promise<GeoLocation | null> {
  const roundedLat = Math.round(lat * 100) / 100;
  const roundedLng = Math.round(lng * 100) / 100;
  const key = `reverse:${roundedLat}:${roundedLng}`;

  // 1. In-memory cache
  const mem = cacheService.get<GeoLocation>(key);
  if (mem) return mem;

  // 2. SQLite persistent cache (survives restarts)
  const persisted = dbCacheGet<GeoLocation>(key);
  if (persisted) {
    cacheService.set(key, persisted, config.cache.geocodeTtl);
    return persisted;
  }

  // 3. Photon first — same reasoning as forwardGeocode: avoids Nominatim rate-limit cascades
  const photon = await reverseGeoPhoton(lat, lng);
  if (photon) {
    cacheService.set(key, photon, config.cache.geocodeTtl);
    dbCacheSet(key, photon);
    return photon;
  }

  // 4. Nominatim fallback (only if Photon failed and not backing off)
  if (queue.isBackingOff()) return null;
  const result = await queue.enqueue(async () => {
    try {
      const { data } = await axios.get(`${config.nominatim.baseUrl}/reverse`, {
        params: { lat, lon: lng, format: 'json', addressdetails: 1 },
        headers: nominatimHeaders,
        timeout: 8000,
      });
      const addr = data.address || {};
      return {
        zip: addr.postcode || '',
        city: addr.city || addr.town || addr.village || addr.county || '',
        state: addr.state || '',
        displayName: data.display_name || '',
      } as GeoLocation;
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 429) {
        console.warn('[geocoding] Nominatim 429 — backing off 10 minutes');
        queue.setBackoff(10 * 60 * 1000);
      }
      return null;
    }
  });

  if (result) {
    cacheService.set(key, result, config.cache.geocodeTtl);
    dbCacheSet(key, result);
  }
  return result;
}

export interface GeoSuggestion {
  label: string;
  lat: number;
  lng: number;
}

function formatPhotonProps(p: Record<string, string>): string {
  const parts: string[] = [];
  if (p['housenumber'] && p['street']) parts.push(`${p['housenumber']} ${p['street']}`);
  else if (p['street']) parts.push(p['street']);
  else if (p['name']) parts.push(p['name']);
  if (p['city']) parts.push(p['city']);
  if (p['state']) parts.push(p['state']);
  if (p['postcode']) parts.push(p['postcode']);
  return parts.join(', ');
}

export async function suggestPlaces(query: string): Promise<GeoSuggestion[]> {
  if (!query || query.trim().length < 2) return [];
  try {
    const { data } = await axios.get('https://photon.komoot.io/api/', {
      params: { q: query.trim(), limit: 6, lat: 39.5, lon: -98.35 },
      headers: { 'User-Agent': config.nominatim.userAgent },
      timeout: 5000,
      httpsAgent: photonAgent,
    });
    return (data?.features || [])
      .map((f: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }) => ({
        label: formatPhotonProps(f.properties),
        lat: f.geometry.coordinates[1],
        lng: f.geometry.coordinates[0],
      }))
      .filter((s: GeoSuggestion) => s.label);
  } catch {
    return [];
  }
}

export async function forwardGeocode(address: string): Promise<{ lat: number; lng: number } | null> {
  const key = `forward:${address.toLowerCase().trim()}`;

  // 1. In-memory cache
  const mem = cacheService.get<{ lat: number; lng: number }>(key);
  if (mem) return mem;

  // 2. SQLite persistent cache
  const persisted = dbCacheGet<{ lat: number; lng: number }>(key);
  if (persisted) {
    cacheService.set(key, persisted, config.cache.geocodeTtl);
    return persisted;
  }

  // 3. Photon first — no rate limits, keep-alive makes repeat requests fast (~200ms warm)
  //    Scrapers geocode many addresses in parallel; Nominatim's 500ms queue would serialize them.
  const photon = await forwardGeoPhoton(address);
  if (photon) {
    cacheService.set(key, photon, config.cache.geocodeTtl);
    dbCacheSet(key, photon);
    return photon;
  }

  // 4. Nominatim fallback — only if Photon failed and we're not in backoff
  if (queue.isBackingOff()) return null;
  return queue.enqueue(async () => {
    try {
      const { data } = await axios.get(`${config.nominatim.baseUrl}/search`, {
        params: { q: address, format: 'json', limit: 1, countrycodes: 'us' },
        headers: nominatimHeaders,
        timeout: 8000,
      });
      if (!data || data.length === 0) return null;
      const result = { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
      cacheService.set(key, result, config.cache.geocodeTtl);
      dbCacheSet(key, result);
      return result;
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 429) {
        console.warn('[geocoding] Nominatim 429 — backing off 10 minutes');
        queue.setBackoff(10 * 60 * 1000);
      }
      return null;
    }
  });
}
