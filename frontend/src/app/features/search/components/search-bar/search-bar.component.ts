import { Component, Input, Output, EventEmitter, inject, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSliderModule } from '@angular/material/slider';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { SearchStore } from '../../state/search.store';
import { GeocodingService, GeoSuggestion } from '../../../../core/services/geocoding.service';
import { GeolocationService } from '../../../../core/services/geolocation.service';
import { dropdownAnimation } from '../../../../shared/animations';

@Component({
  selector: 'app-search-bar',
  standalone: true,
  imports: [
    CommonModule, FormsModule,
    MatInputModule, MatButtonModule, MatIconModule,
    MatSliderModule, MatProgressSpinnerModule, MatTooltipModule,
  ],
  templateUrl: './search-bar.component.html',
  styleUrls: ['./search-bar.component.scss'],
  animations: [dropdownAnimation],
})
export class SearchBarComponent implements OnDestroy {
  @Input() store!: SearchStore;
  @Output() searchTriggered = new EventEmitter<void>();

  private geocoding = inject(GeocodingService);
  private geolocation = inject(GeolocationService);

  addressInput = '';
  geocoding$ = false;
  gpsLoading = false;
  suggestions: GeoSuggestion[] = [];
  showSuggestions = false;
  activeIndex = -1;

  private inputSubject = new Subject<string>();
  private sub: Subscription;

  constructor() {
    this.sub = this.inputSubject.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(q => this.geocoding.suggest(q)),
    ).subscribe(results => {
      this.suggestions = results;
      this.showSuggestions = results.length > 0;
      this.activeIndex = -1;
    });
  }

  get radius() { return this.store.searchParams().radius; }

  onInputChange(value: string): void {
    if (!value.trim()) {
      this.suggestions = [];
      this.showSuggestions = false;
    }
    this.inputSubject.next(value);
  }

  selectSuggestion(s: GeoSuggestion): void {
    this.addressInput = s.label;
    this.suggestions = [];
    this.showSuggestions = false;
    this.store.setLocation(s.lat, s.lng);
    this.searchTriggered.emit();
  }

  onAddressSearch(): void {
    this.showSuggestions = false;
    if (!this.addressInput.trim()) return;
    this.geocoding$ = true;
    this.geocoding.search(this.addressInput).subscribe(coords => {
      this.geocoding$ = false;
      if (coords) {
        this.store.setLocation(coords.lat, coords.lng);
        this.searchTriggered.emit();
      }
    });
  }

  onGpsClick(): void {
    this.gpsLoading = true;
    this.geolocation.getCurrentPosition().subscribe({
      next: coords => {
        this.gpsLoading = false;
        this.addressInput = '';
        this.showSuggestions = false;
        this.store.setLocation(coords.lat, coords.lng);
        this.searchTriggered.emit();
      },
      error: () => {
        this.gpsLoading = false;
      },
    });
  }

  onRadiusChange(value: number): void {
    this.store.updateParams({ radius: value });
    this.searchTriggered.emit();
  }

  onKeydown(event: KeyboardEvent): void {
    if (!this.showSuggestions) {
      if (event.key === 'Enter') this.onAddressSearch();
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.activeIndex = Math.min(this.activeIndex + 1, this.suggestions.length - 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.activeIndex = Math.max(this.activeIndex - 1, -1);
        break;
      case 'Enter':
        event.preventDefault();
        if (this.activeIndex >= 0) this.selectSuggestion(this.suggestions[this.activeIndex]);
        else this.onAddressSearch();
        break;
      case 'Escape':
        this.showSuggestions = false;
        this.activeIndex = -1;
        break;
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!(event.target as Element).closest('.input-wrap')) {
      this.showSuggestions = false;
    }
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }
}
