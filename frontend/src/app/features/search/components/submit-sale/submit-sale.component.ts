import { Component, inject, signal, Output, EventEmitter, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { GeocodingService, GeoSuggestion } from '../../../../core/services/geocoding.service';
import { modalAnimation, backdropAnimation } from '../../../../shared/animations';

type SaleType = 'garage' | 'estate' | 'moving' | 'multi-family' | 'other';

const SALE_TYPES: { value: SaleType; label: string }[] = [
  { value: 'garage',       label: 'Garage Sale' },
  { value: 'estate',       label: 'Estate Sale' },
  { value: 'moving',       label: 'Moving Sale' },
  { value: 'multi-family', label: 'Multi-Family' },
  { value: 'other',        label: 'Other' },
];

@Component({
  selector: 'app-submit-sale',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './submit-sale.component.html',
  styleUrls: ['./submit-sale.component.scss'],
  animations: [modalAnimation, backdropAnimation],
})
export class SubmitSaleComponent implements OnDestroy {
  private http = inject(HttpClient);
  private geocoding = inject(GeocodingService);

  @Output() closed = new EventEmitter<void>();
  @Output() submitted = new EventEmitter<void>();

  readonly saleTypes = SALE_TYPES;

  title = '';
  address = '';
  startDate = '';
  endDate = '';
  saleType: SaleType = 'garage';
  description = '';
  imageUrl = '';

  loading = signal(false);
  error = signal('');
  success = signal(false);

  addressSuggestions: GeoSuggestion[] = [];
  showAddressSuggestions = false;
  addressActiveIndex = -1;

  private addressSubject = new Subject<string>();
  private sub: Subscription;

  constructor() {
    this.sub = this.addressSubject.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(q => this.geocoding.suggest(q)),
    ).subscribe(results => {
      this.addressSuggestions = results;
      this.showAddressSuggestions = results.length > 0;
      this.addressActiveIndex = -1;
    });
  }

  get today(): string {
    return new Date().toISOString().substring(0, 10);
  }

  get canSubmit(): boolean {
    return !!this.title.trim() && !!this.address.trim() && !!this.startDate && !this.loading();
  }

  onAddressInput(value: string): void {
    if (!value.trim()) {
      this.addressSuggestions = [];
      this.showAddressSuggestions = false;
    }
    this.addressSubject.next(value);
  }

  selectAddressSuggestion(s: GeoSuggestion): void {
    this.address = s.label;
    this.addressSuggestions = [];
    this.showAddressSuggestions = false;
  }

  onAddressKeydown(event: KeyboardEvent): void {
    if (!this.showAddressSuggestions) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.addressActiveIndex = Math.min(this.addressActiveIndex + 1, this.addressSuggestions.length - 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.addressActiveIndex = Math.max(this.addressActiveIndex - 1, -1);
        break;
      case 'Enter':
        event.preventDefault();
        if (this.addressActiveIndex >= 0) this.selectAddressSuggestion(this.addressSuggestions[this.addressActiveIndex]);
        break;
      case 'Escape':
        this.showAddressSuggestions = false;
        this.addressActiveIndex = -1;
        break;
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!(event.target as Element).closest('.address-autocomplete')) {
      this.showAddressSuggestions = false;
    }
  }

  submit(): void {
    if (!this.canSubmit) return;
    this.loading.set(true);
    this.error.set('');

    this.http.post<{ id: string; message: string }>('/api/sales/submit', {
      title:       this.title.trim(),
      address:     this.address.trim(),
      startDate:   this.startDate,
      endDate:     this.endDate || undefined,
      saleType:    this.saleType,
      description: this.description.trim() || undefined,
      imageUrl:    this.imageUrl.trim() || undefined,
    }).subscribe({
      next: () => {
        this.loading.set(false);
        this.success.set(true);
        setTimeout(() => this.submitted.emit(), 1200);
      },
      error: err => {
        this.error.set(err?.error?.error ?? 'Failed to submit. Please try again.');
        this.loading.set(false);
      },
    });
  }

  close(): void {
    this.closed.emit();
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }
}
