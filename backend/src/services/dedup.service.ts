import { createHash } from 'crypto';
import { RawSale, Sale } from '../types/sale.types';

function normalizeAddress(address: string): string {
  return address.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function saleId(address: string, startDate: string): string {
  const key = normalizeAddress(address) + '|' + startDate.substring(0, 10);
  return createHash('sha1').update(key).digest('hex').substring(0, 16);
}

function areNearby(lat1: number, lng1: number, lat2: number, lng2: number): boolean {
  // ~100 meters — same property regardless of which scraper reported it
  return Math.abs(lat1 - lat2) < 0.001 && Math.abs(lng1 - lng2) < 0.001;
}

function mergeSales(primary: Sale, duplicate: RawSale): Sale {
  const description =
    duplicate.description.length > primary.description.length
      ? duplicate.description
      : primary.description;
  const images = Array.from(new Set([...primary.images, ...(duplicate.images || [])]));
  const sources = Array.from(new Set([...primary.sources, duplicate.source]));
  return { ...primary, description, images, sources };
}

export function deduplicateSales(rawSales: RawSale[]): Sale[] {
  const byId = new Map<string, Sale>();

  for (const raw of rawSales) {
    const id = saleId(raw.address, raw.startDate);
    const { source, ...rest } = raw;

    if (byId.has(id)) {
      byId.set(id, mergeSales(byId.get(id)!, raw));
      continue;
    }

    // Secondary: same property (within ~100m) — same sale regardless of reported date
    let merged = false;
    for (const [existingId, existing] of byId) {
      if (areNearby(existing.lat, existing.lng, raw.lat, raw.lng)) {
        byId.set(existingId, mergeSales(existing, raw));
        merged = true;
        break;
      }
    }

    if (!merged) {
      byId.set(id, {
        ...rest,
        id,
        distance: 0,
        sources: [source],
        images: rest.images || [],
      });
    }
  }

  return Array.from(byId.values());
}
