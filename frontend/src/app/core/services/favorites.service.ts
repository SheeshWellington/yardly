import { Injectable, signal } from '@angular/core';
import { Sale } from '../models/sale.model';

const IDS_KEY   = 'yardly_favorites';
const SALES_KEY = 'yardly_favorite_sales';

@Injectable({ providedIn: 'root' })
export class FavoritesService {
  private readonly _ids   = signal<Set<string>>(this.loadIds());
  private readonly _sales = signal<Map<string, Sale>>(this.loadSales());

  readonly ids   = this._ids.asReadonly();
  readonly sales = this._sales.asReadonly();

  isFavorite(id: string): boolean {
    return this._ids().has(id);
  }

  toggle(id: string, sale?: Sale): void {
    const nextIds   = new Set(this._ids());
    const nextSales = new Map(this._sales());

    if (nextIds.has(id)) {
      nextIds.delete(id);
      nextSales.delete(id);
    } else {
      nextIds.add(id);
      if (sale) nextSales.set(id, sale);
    }

    this._ids.set(nextIds);
    this._sales.set(nextSales);

    localStorage.setItem(IDS_KEY, JSON.stringify([...nextIds]));
    try {
      const obj: Record<string, Sale> = {};
      for (const [k, v] of nextSales) obj[k] = v;
      localStorage.setItem(SALES_KEY, JSON.stringify(obj));
    } catch { /* ignore storage quota errors */ }
  }

  private loadIds(): Set<string> {
    try {
      const raw = localStorage.getItem(IDS_KEY);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  }

  private loadSales(): Map<string, Sale> {
    try {
      const raw = localStorage.getItem(SALES_KEY);
      if (!raw) return new Map();
      const obj = JSON.parse(raw) as Record<string, Sale>;
      return new Map(Object.entries(obj));
    } catch {
      return new Map();
    }
  }
}
