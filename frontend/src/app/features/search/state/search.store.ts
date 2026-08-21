import { Injectable, computed, signal, inject } from '@angular/core';
import { Sale } from '../../../core/models/sale.model';
import { SearchParams, defaultParams } from '../../../core/models/search-params.model';
import { SalesApiService } from '../../../core/services/sales-api.service';
import { FavoritesService } from '../../../core/services/favorites.service';
import { UserSaleDataService } from '../../../core/services/user-sale-data.service';
import { SourcePreferencesService } from '../../../core/services/source-preferences.service';

@Injectable({ providedIn: 'root' })
export class SearchStore {
  private readonly favorites = inject(FavoritesService);
  private readonly saleData = inject(UserSaleDataService);
  readonly sourcePrefs = inject(SourcePreferencesService);

  readonly searchParams = signal<SearchParams>(defaultParams());
  readonly sales = signal<Sale[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly sourceErrors = signal<string[]>([]);
  readonly selectedSaleId = signal<string | null>(null);
  readonly hoveredSaleId = signal<string | null>(null);
  readonly locationReady = signal(false);
  readonly showFavoritesOnly = signal(false);
  readonly showGoingOnly = signal(false);
  readonly showAttendedOnly = signal(false);
  readonly selectedCalendarDate = signal<string | null>(null);
  readonly routeSaleIds = signal<string[]>([]);
  readonly routeStats = signal<{ distance: string; duration: string } | null>(null);

  readonly filteredSales = computed(() => {
    const params = this.searchParams();
    let list = this.sales();

    if (this.showFavoritesOnly()) {
      // Build a lookup of current results so we can substitute fresher data
      // (updated distance, sources, images) where the same sale appears in both.
      const currentById = new Map(list.map(s => [s.id, s]));
      list = Array.from(this.favorites.sales().values())
        .map(saved => currentById.get(saved.id) ?? saved);
    }

    if (this.showGoingOnly()) {
      // reading saleData.data() makes this reactive to data changes
      const dataMap = this.saleData.data();
      list = list.filter(s => dataMap.get(s.id)?.going === true);
    }

    if (this.showAttendedOnly()) {
      const today = new Date().toISOString().substring(0, 10);
      const dataMap = this.saleData.data();
      list = list.filter(s => dataMap.get(s.id)?.attended === true && (s.endDate ?? s.startDate) < today);
    }

    if (params.excludedSources?.length) {
      list = list.filter(s => s.sources.every(src => !params.excludedSources!.includes(src)));
    }

    if (params.keywords) {
      const kw = params.keywords.toLowerCase();
      list = list.filter(s =>
        s.title.toLowerCase().includes(kw) ||
        s.description.toLowerCase().includes(kw) ||
        s.address.toLowerCase().includes(kw)
      );
    }

    if (params.type) {
      list = list.filter(s => s.saleType === params.type);
    }

    const calDate = this.selectedCalendarDate();
    if (calDate) {
      list = list.filter(s => {
        const end = s.endDate ?? s.startDate;
        return s.startDate <= calDate && calDate <= end;
      });
    } else if (params.startDate || params.endDate) {
      list = list.filter(s => {
        const saleEnd = s.endDate ?? s.startDate;
        if (params.startDate && saleEnd     < params.startDate) return false;
        if (params.endDate   && s.startDate > params.endDate)   return false;
        return true;
      });
    }

    if (params.sortBy === 'date') {
      list = [...list].sort((a, b) => a.startDate.localeCompare(b.startDate));
    }

    return list;
  });

  readonly selectedSale = computed(() => {
    const id = this.selectedSaleId();
    if (!id) return null;
    return this.sales().find(s => s.id === id) || null;
  });

  readonly routeSales = computed(() => {
    const ids = this.routeSaleIds();
    return ids.map(id => this.sales().find(s => s.id === id)).filter((s): s is Sale => !!s);
  });

  readonly availableSources = computed(() =>
    [...new Set(this.sales().flatMap(s => s.sources))].sort()
  );

  constructor(private api: SalesApiService) {}

  isFavorite(id: string): boolean {
    return this.favorites.isFavorite(id);
  }

  toggleFavorite(id: string): void {
    const sale = this.sales().find(s => s.id === id);
    this.favorites.toggle(id, sale);
  }

  isInRoute(id: string): boolean {
    return this.routeSaleIds().includes(id);
  }

  toggleRoute(id: string): void {
    this.routeSaleIds.update(ids =>
      ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
    );
  }

  clearRoute(): void {
    this.routeSaleIds.set([]);
    this.routeStats.set(null);
  }

  clearAllFilters(): void {
    this.updateParams({ type: undefined, keywords: undefined, startDate: undefined, endDate: undefined, sortBy: 'distance', excludedSources: [] });
    this.showFavoritesOnly.set(false);
    this.showGoingOnly.set(false);
    this.showAttendedOnly.set(false);
    this.selectedCalendarDate.set(null);
  }

  setRouteStats(stats: { distance: string; duration: string } | null): void {
    this.routeStats.set(stats);
  }

  setLocation(lat: number, lng: number): void {
    this.searchParams.update(p => ({ ...p, lat, lng }));
    this.locationReady.set(true);
  }

  updateParams(partial: Partial<SearchParams>): void {
    this.searchParams.update(p => ({ ...p, ...partial }));
  }

  selectSale(id: string | null): void {
    this.selectedSaleId.set(id);
  }

  hoverSale(id: string | null): void {
    this.hoveredSaleId.set(id);
  }

  async search(noCache = false): Promise<void> {
    const params = this.searchParams();
    if (!params.lat || !params.lng) return;

    this.loading.set(true);
    this.error.set(null);
    this.sourceErrors.set([]);
    this.selectedSaleId.set(null);

    const disabled = this.sourcePrefs.disabledSources();
    this.api.getSales(params, disabled.length ? disabled : undefined, noCache).subscribe({
      next: response => {
        this.sales.set(response.sales);
        this.sourceErrors.set(response.errors || []);
        this.loading.set(false);
      },
      error: err => {
        this.error.set(err.message || 'Failed to load sales. Please try again.');
        this.loading.set(false);
      },
    });
  }
}
