import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatChipsModule } from '@angular/material/chips';
import { MatSelectModule } from '@angular/material/select';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { SearchStore } from '../../state/search.store';
import { SaleType, SOURCE_LABELS } from '../../../../core/models/sale.model';

const SALE_TYPES: { value: SaleType; label: string }[] = [
  { value: 'garage', label: 'Garage Sale' },
  { value: 'estate', label: 'Estate Sale' },
  { value: 'moving', label: 'Moving Sale' },
  { value: 'multi-family', label: 'Multi-Family' },
  { value: 'other', label: 'Other' },
];

@Component({
  selector: 'app-filter-panel',
  standalone: true,
  imports: [
    CommonModule, FormsModule,
    MatChipsModule,
    MatSelectModule, MatDividerModule, MatIconModule,
  ],
  templateUrl: './filter-panel.component.html',
  styleUrls: ['./filter-panel.component.scss'],
})
export class FilterPanelComponent {
  @Input() store!: SearchStore;
  @Output() filterChanged = new EventEmitter<void>();

  readonly saleTypes = SALE_TYPES;
  readonly sourceLabels = SOURCE_LABELS;

  get keywords() { return this.store.searchParams().keywords || ''; }
  get selectedType() { return this.store.searchParams().type; }
  get sortBy() { return this.store.searchParams().sortBy; }
  get showFavoritesOnly() { return this.store.showFavoritesOnly(); }
  get showGoingOnly() { return this.store.showGoingOnly(); }
  get showAttendedOnly() { return this.store.showAttendedOnly(); }
  get excludedSources() { return this.store.searchParams().excludedSources || []; }
  get availableSources() { return this.store.availableSources(); }

  private localDateStr(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  get todayStr(): string { return this.localDateStr(new Date()); }
  get weekendStart(): string {
    const d = new Date(); d.setDate(d.getDate() + (6 - d.getDay())); return this.localDateStr(d);
  }
  get weekendEnd(): string {
    const d = new Date(); d.setDate(d.getDate() + (7 - d.getDay())); return this.localDateStr(d);
  }
  get nextWeekStr(): string {
    const d = new Date(); d.setDate(d.getDate() + 7); return this.localDateStr(d);
  }

  onTypeSelect(type: SaleType): void {
    const current = this.store.searchParams().type;
    this.store.updateParams({ type: current === type ? undefined : type });
    this.filterChanged.emit();
  }

  onKeywords(value: string): void {
    this.store.updateParams({ keywords: value || undefined });
  }

  onStartDate(value: string): void {
    this.store.updateParams({ startDate: value || undefined });
    this.filterChanged.emit();
  }

  onEndDate(value: string): void {
    this.store.updateParams({ endDate: value || undefined });
    this.filterChanged.emit();
  }

  onSortChange(value: 'distance' | 'date'): void {
    this.store.updateParams({ sortBy: value });
  }

  onToggleFavoritesOnly(): void {
    this.store.showFavoritesOnly.update(v => !v);
  }

  onToggleGoingOnly(): void {
    this.store.showGoingOnly.update(v => !v);
  }

  onToggleAttendedOnly(): void {
    this.store.showAttendedOnly.update(v => !v);
  }

  onToggleSource(src: string): void {
    const current = this.excludedSources;
    const next = current.includes(src)
      ? current.filter(s => s !== src)
      : [...current, src];
    this.store.updateParams({ excludedSources: next });
  }

  clearAll(): void {
    this.store.clearAllFilters();
    this.filterChanged.emit();
  }

  get hasActiveFilters(): boolean {
    const p = this.store.searchParams();
    return !!(p.type || p.keywords || p.startDate || p.endDate || p.excludedSources?.length
      || this.store.showFavoritesOnly() || this.store.showGoingOnly() || this.store.showAttendedOnly()
      || this.store.selectedCalendarDate());
  }

  sourceLabel(src: string): string {
    return this.sourceLabels[src] || src.toUpperCase();
  }
}
