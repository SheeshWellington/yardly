import { Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { dropdownAnimation, sheetAnimation, backdropAnimation } from '../../shared/animations';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SearchStore } from './state/search.store';
import { GeolocationService } from '../../core/services/geolocation.service';
import { ThemeService } from '../../core/services/theme.service';
import { AuthService } from '../../core/services/auth.service';
import { WeatherService } from '../../core/services/weather.service';
import { SearchBarComponent } from './components/search-bar/search-bar.component';
import { FilterPanelComponent } from './components/filter-panel/filter-panel.component';
import { ResultsListComponent } from './components/results-list/results-list.component';
import { MapViewComponent } from './components/map-view/map-view.component';
import { SaleDetailDrawerComponent } from './components/sale-detail-drawer/sale-detail-drawer.component';
import { FbCookieComponent } from '../settings/fb-cookie/fb-cookie.component';
import { DataSourcesComponent } from '../settings/data-sources/data-sources.component';
import { CalendarViewComponent } from './components/calendar-view/calendar-view.component';
import { SubmitSaleComponent } from './components/submit-sale/submit-sale.component';
import { SavedSearchesComponent } from './components/saved-searches/saved-searches.component';
import { MyListingsComponent } from './components/my-listings/my-listings.component';

@Component({
  selector: 'app-search',
  standalone: true,
  imports: [
    CommonModule,
    MatSnackBarModule,
    MatTabsModule,
    MatIconModule,
    MatTooltipModule,
    SearchBarComponent,
    FilterPanelComponent,
    ResultsListComponent,
    MapViewComponent,
    SaleDetailDrawerComponent,
    FbCookieComponent,
    DataSourcesComponent,
    CalendarViewComponent,
    SubmitSaleComponent,
    SavedSearchesComponent,
    MyListingsComponent,
  ],
  templateUrl: './search.component.html',
  styleUrls: ['./search.component.scss'],
  animations: [dropdownAnimation, sheetAnimation, backdropAnimation],
})
export class SearchComponent implements OnInit {
  readonly store = inject(SearchStore);
  readonly theme = inject(ThemeService);
  readonly auth = inject(AuthService);
  readonly weather = inject(WeatherService);
  private geo = inject(GeolocationService);
  private snackBar = inject(MatSnackBar);

  filterPanelCollapsed = false;
  userMenuOpen = signal(false);
  fbCookieModalOpen = signal(false);
  dataSourcesModalOpen = signal(false);
  submitSaleModalOpen = signal(false);
  savedSearchesModalOpen = signal(false);
  myListingsModalOpen = signal(false);
  showCalendar = signal(false);
  mobileView = signal<'list' | 'map' | 'calendar'>('list');
  filterSheetOpen = signal(false);
  headerExpanded = signal(true);

  get userInitial(): string {
    const email = this.auth.currentUser()?.email ?? '';
    return email.charAt(0).toUpperCase();
  }

  get showCookieAlert(): boolean {
    const s = this.auth.currentUser()?.fbCookieStatus;
    return s === 'expired' || s === 'invalid';
  }

  @HostListener('document:click', ['$event.target'])
  onDocumentClick(target: HTMLElement): void {
    const wrap = document.querySelector('.user-menu-wrap');
    if (wrap && !wrap.contains(target)) {
      this.userMenuOpen.set(false);
    }
  }

  toggleUserMenu(): void {
    this.userMenuOpen.update(v => !v);
  }

  openFbCookieModal(): void {
    this.userMenuOpen.set(false);
    this.fbCookieModalOpen.set(true);
  }

  closeFbCookieModal(): void {
    this.fbCookieModalOpen.set(false);
  }

  openDataSourcesModal(): void {
    this.userMenuOpen.set(false);
    this.dataSourcesModalOpen.set(true);
  }

  closeDataSourcesModal(changed: boolean): void {
    this.dataSourcesModalOpen.set(false);
    if (changed) this.store.search();
  }

  openSubmitSaleModal(): void { this.submitSaleModalOpen.set(true); }
  closeSubmitSaleModal(): void { this.submitSaleModalOpen.set(false); }

  openSavedListings(): void {
    this.userMenuOpen.set(false);
    this.store.showFavoritesOnly.set(true);
    this.mobileView.set('list');
    this.filterSheetOpen.set(false);
  }

  openSavedSearchesModal(): void { this.userMenuOpen.set(false); this.savedSearchesModalOpen.set(true); }
  closeSavedSearchesModal(): void { this.savedSearchesModalOpen.set(false); }

  openMyListingsModal(): void { this.userMenuOpen.set(false); this.myListingsModalOpen.set(true); }
  closeMyListingsModal(): void { this.myListingsModalOpen.set(false); }

  toggleCalendar(): void { this.showCalendar.update(v => !v); }

  setMobileView(view: 'list' | 'map' | 'calendar'): void { this.mobileView.set(view); }
  openFilterSheet(): void { this.filterSheetOpen.set(true); }
  closeFilterSheet(): void { this.filterSheetOpen.set(false); }
  onMobileFilterChanged(): void { this.store.search(); this.filterSheetOpen.set(false); }
  toggleHeader(): void { this.headerExpanded.update(v => !v); }

  toggleFilterPanel(): void {
    this.filterPanelCollapsed = !this.filterPanelCollapsed;
  }

  ngOnInit(): void {
    this.geo.getCurrentPosition().subscribe({
      next: coords => {
        this.store.setLocation(coords.lat, coords.lng);
        this.store.search();
        this.weather.loadForecast(coords.lat, coords.lng);
      },
      error: () => {
        this.store.locationReady.set(true);
        this.snackBar.open(
          'Location access denied — please enter your address manually.',
          'OK',
          { duration: 6000 }
        );
      },
    });
  }

  onSearchTriggered(): void {
    this.store.search();
  }

  onSourceError(sources: string[]): void {
    if (sources.length > 0) {
      this.snackBar.open(
        `Some sources unavailable (${sources.join(', ')}) — showing remaining results.`,
        'Dismiss',
        { duration: 5000 }
      );
    }
  }
}
