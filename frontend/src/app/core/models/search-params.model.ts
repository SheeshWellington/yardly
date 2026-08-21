import { SaleType } from './sale.model';

export interface SearchParams {
  lat: number;
  lng: number;
  radius: number;
  startDate?: string;
  endDate?: string;
  type?: SaleType;
  keywords?: string;
  sortBy: 'distance' | 'date';
  excludedSources?: string[];
}

export const DEFAULT_RADIUS = 25;

export function defaultParams(): SearchParams {
  return {
    lat: 0,
    lng: 0,
    radius: DEFAULT_RADIUS,
    sortBy: 'distance',
  };
}
