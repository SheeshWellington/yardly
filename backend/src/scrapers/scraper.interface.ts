import { RawSale, SearchParams, GeoLocation } from '../types/sale.types';

export interface Scraper {
  name: string;
  scrape(params: SearchParams, geo: GeoLocation, cookie?: string): Promise<RawSale[]>;
}
