import axios from 'axios';
import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { config } from '../config';
import { cacheService } from '../services/cache.service';

export const estatesalesScraper: Scraper = {
  name: 'estatesales',

  async scrape(params: SearchParams, geo: GeoLocation): Promise<RawSale[]> {
    if (!config.estatesalesApiKey) {
      console.warn('[estatesales] No API key configured — skipping');
      return [];
    }

    const cacheKey = `estatesales:${geo.zip}:${params.radius}:${params.startDate || ''}`;
    const cached = cacheService.get<RawSale[]>(cacheKey);
    if (cached) return cached;

    const { data } = await axios.get('https://www.estatesales.net/api/sales', {
      params: {
        zip: geo.zip,
        miles: params.radius,
        startDate: params.startDate,
      },
      headers: {
        'X-API-Key': config.estatesalesApiKey,
        'Accept': 'application/json',
      },
      timeout: config.scraper.axiosTimeoutMs,
    });

    const sales: RawSale[] = (data || []).map((item: Record<string, unknown>) => {
      const address1 = (item['address1'] as string) || '';
      const city = (item['city'] as string) || geo.city;
      const state = (item['state'] as string) || geo.state;
      const zip = (item['zip'] as string) || geo.zip;
      const photos = (item['photos'] as Array<{ url: string }>) || [];

      return {
        title: (item['title'] as string) || 'Estate Sale',
        description: ((item['description'] as string) || '').substring(0, 500),
        address: `${address1}, ${city}, ${state} ${zip}`.trim(),
        lat: parseFloat((item['latitude'] as string) || '0'),
        lng: parseFloat((item['longitude'] as string) || '0'),
        startDate: ((item['startDate'] as string) || '').substring(0, 10),
        endDate: ((item['endDate'] as string) || '').substring(0, 10) || undefined,
        startTime: (item['startTime'] as string) || undefined,
        endTime: (item['endTime'] as string) || undefined,
        saleType: 'estate',
        source: 'estatesales',
        sourceUrl: (item['url'] as string) || 'https://www.estatesales.net',
        images: photos.slice(0, 3).map(p => p.url),
      };
    }).filter((s: RawSale) => s.lat !== 0 && s.lng !== 0);

    cacheService.set(cacheKey, sales, config.cache.scraperTtl);
    return sales;
  },
};
