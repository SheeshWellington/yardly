export type SaleType = 'garage' | 'estate' | 'moving' | 'multi-family' | 'other';

export interface Sale {
  id: string;
  title: string;
  description: string;
  address: string;
  lat: number;
  lng: number;
  distance: number; // miles from user
  startDate: string; // ISO date YYYY-MM-DD
  endDate?: string;
  startTime?: string;
  endTime?: string;
  saleType: SaleType;
  sources: string[];
  sourceUrl: string;
  images: string[];
}

export interface RawSale extends Omit<Sale, 'id' | 'distance' | 'sources'> {
  source: string;
  lat: number;
  lng: number;
}

export interface SearchParams {
  lat: number;
  lng: number;
  radius: number; // miles
  startDate?: string;
  endDate?: string;
  type?: SaleType;
  keywords?: string;
  disabledSources?: string[];
}

export interface GeoLocation {
  zip: string;
  city: string;
  state: string;
  displayName: string;
}
