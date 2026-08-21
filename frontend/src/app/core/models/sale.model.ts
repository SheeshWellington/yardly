export type SaleType = 'garage' | 'estate' | 'moving' | 'multi-family' | 'other';

export interface Sale {
  id: string;
  title: string;
  description: string;
  address: string;
  lat: number;
  lng: number;
  distance: number;
  startDate: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  saleType: SaleType;
  sources: string[];
  sourceUrl: string;
  images: string[];
}

export const SALE_TYPE_LABELS: Record<SaleType, string> = {
  garage: 'Garage Sale',
  estate: 'Estate Sale',
  moving: 'Moving Sale',
  'multi-family': 'Multi-Family',
  other: 'Other',
};

export const SOURCE_LABELS: Record<string, string> = {
  craigslist:     'CL',
  estatesales:    'ES',
  gsalr:          'GSALR',
  estatesalesorg: 'ESO',
  maxsold:        'MAX',
  yardsalesearch: 'YSS',
  facebook:       'FB',
  eventbrite:     'EB',
  auctionzip:     'AZ',
  ystm:           'YSTM',
  nextdoor:       'ND',
  community:      'COMM',
};
