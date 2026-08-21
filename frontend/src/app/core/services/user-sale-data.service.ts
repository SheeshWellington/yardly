import { Injectable, inject, signal, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthService } from './auth.service';

export interface SaleData {
  notes: string;
  going: boolean;
  attended: boolean;
}

const STORAGE_KEY = 'yardly_sale_data';
const DEFAULTS: SaleData = { notes: '', going: false, attended: false };

@Injectable({ providedIn: 'root' })
export class UserSaleDataService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  private _data = signal<Map<string, SaleData>>(new Map());
  readonly data = this._data.asReadonly();

  private pendingSync = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    this.loadFromStorage();

    effect(() => {
      const user = this.auth.currentUser();
      if (user) {
        this.http.get<{ items: { saleId: string; notes: string; going: boolean; attended: boolean }[] }>('/api/user/sale-data')
          .subscribe({
            next: ({ items }) => {
              this._data.update(map => {
                const next = new Map(map);
                for (const item of items) {
                  const existing = next.get(item.saleId) ?? { ...DEFAULTS };
                  next.set(item.saleId, {
                    notes: item.notes || existing.notes,
                    going: item.going || existing.going,
                    attended: item.attended || existing.attended,
                  });
                }
                return next;
              });
              this.saveToStorage();
            },
          });
      }
    });
  }

  getData(saleId: string): SaleData {
    return this._data().get(saleId) ?? { ...DEFAULTS };
  }

  setNotes(saleId: string, notes: string): void {
    this.updateField(saleId, { notes });
  }

  setGoing(saleId: string, going: boolean): void {
    this.updateField(saleId, { going });
  }

  setAttended(saleId: string, attended: boolean): void {
    this.updateField(saleId, { attended });
  }

  private updateField(saleId: string, patch: Partial<SaleData>): void {
    this._data.update(map => {
      const next = new Map(map);
      const existing = next.get(saleId) ?? { ...DEFAULTS };
      next.set(saleId, { ...existing, ...patch });
      return next;
    });
    this.saveToStorage();
    this.scheduleSyncDebounced(saleId);
  }

  private scheduleSyncDebounced(saleId: string): void {
    if (!this.auth.isLoggedIn()) return;
    if (this.pendingSync.has(saleId)) clearTimeout(this.pendingSync.get(saleId)!);
    this.pendingSync.set(saleId, setTimeout(() => {
      this.pendingSync.delete(saleId);
      const d = this.getData(saleId);
      this.http.put(`/api/user/sale-data/${encodeURIComponent(saleId)}`, {
        notes: d.notes, going: d.going, attended: d.attended,
      }).subscribe();
    }, 800));
  }

  private loadFromStorage(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw) as Record<string, SaleData>;
      this._data.set(new Map(Object.entries(obj)));
    } catch { /* ignore */ }
  }

  private saveToStorage(): void {
    try {
      const obj: Record<string, SaleData> = {};
      for (const [k, v] of this._data()) obj[k] = v;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch { /* ignore */ }
  }
}
