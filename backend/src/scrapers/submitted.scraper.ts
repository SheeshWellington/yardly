import { Scraper } from './scraper.interface';
import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';
import { db } from '../db';
import { haversineDistanceMiles } from '../services/distance.service';

interface SubmittedRow {
  title: string;
  description: string;
  address: string;
  lat: number;
  lng: number;
  start_date: string;
  end_date: string | null;
  sale_type: string;
  source_url: string | null;
  image_url: string | null;
}

export const submittedScraper: Scraper = {
  name: 'community',

  async scrape(params: SearchParams, _geo: GeoLocation): Promise<RawSale[]> {
    const today = new Date().toISOString().substring(0, 10);

    // Fetch all non-expired submitted sales (end_date >= today or start_date >= today)
    const rows = db.prepare(`
      SELECT title, description, address, lat, lng, start_date, end_date, sale_type, source_url, image_url
      FROM submitted_sales
      WHERE (end_date IS NULL AND start_date >= ?)
         OR (end_date IS NOT NULL AND end_date >= ?)
    `).all(today, today) as SubmittedRow[];

    return rows
      .filter(r => haversineDistanceMiles(params.lat, params.lng, r.lat, r.lng) <= params.radius)
      .map(r => ({
        title: r.title,
        description: r.description || '',
        address: r.address,
        lat: r.lat,
        lng: r.lng,
        startDate: r.start_date,
        endDate: r.end_date ?? undefined,
        saleType: (r.sale_type as RawSale['saleType']) || 'garage',
        source: 'community',
        sourceUrl: r.source_url || '',
        images: r.image_url ? [r.image_url] : [],
      }));
  },
};
