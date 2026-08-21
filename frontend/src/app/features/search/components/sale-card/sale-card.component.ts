import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { Sale, SALE_TYPE_LABELS } from '../../../../core/models/sale.model';
import { DistancePipe } from '../../../../shared/pipes/distance.pipe';
import { HighlightPipe } from '../../../../shared/pipes/highlight.pipe';
import { UserSaleDataService } from '../../../../core/services/user-sale-data.service';
import { WeatherService } from '../../../../core/services/weather.service';

const SOURCE_LABELS: Record<string, string> = {
  craigslist:    'CL',
  estatesales:   'ES',
  gsalr:         'GSALR',
  estatesalesorg:'ESO',
  maxsold:       'MAX',
  yardsalesearch:'YSS',
  facebook:      'FB',
  eventbrite:    'EB',
  auctionzip:    'AZ',
  ystm:          'YSTM',
  nextdoor:      'ND',
  community:     'Community',
};

@Component({
  selector: 'app-sale-card',
  standalone: true,
  imports: [CommonModule, MatIconModule, DistancePipe, HighlightPipe],
  templateUrl: './sale-card.component.html',
  styleUrls: ['./sale-card.component.scss'],
})
export class SaleCardComponent {
  @Input() sale!: Sale;
  @Input() isHovered = false;
  @Input() isSelected = false;
  @Input() isFavorite = false;
  @Input() isInRoute = false;
  @Input() keyword = '';
  @Output() clicked = new EventEmitter<Sale>();
  @Output() hovered = new EventEmitter<string | null>();
  @Output() favoriteToggled = new EventEmitter<string>();
  @Output() routeToggled = new EventEmitter<string>();

  readonly saleDataSvc = inject(UserSaleDataService);
  readonly weather = inject(WeatherService);
  readonly typeLabels = SALE_TYPE_LABELS;
  readonly sourceLabels = SOURCE_LABELS;

  get typeLabel() { return this.typeLabels[this.sale.saleType]; }
  get thumbnail() { return this.sale.images?.[0] || null; }
  get saleData() { return this.saleDataSvc.getData(this.sale.id); }
  get weatherForecast() { return this.weather.getDay(this.sale.startDate); }
  get isPast(): boolean {
    return (this.sale.endDate ?? this.sale.startDate) < new Date().toISOString().substring(0, 10);
  }

  formatDate(start: string, end?: string): string {
    const opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' };
    const startStr = new Date(start + 'T12:00:00').toLocaleDateString('en-US', opts);
    if (!end || end === start) return startStr;
    const endStr = new Date(end + 'T12:00:00').toLocaleDateString('en-US', opts);
    return `${startStr} – ${endStr}`;
  }

  getTimeRange(): string | null {
    if (!this.sale.startTime) return null;
    return this.sale.endTime
      ? `${this.sale.startTime} – ${this.sale.endTime}`
      : this.sale.startTime;
  }

  onFavoriteClick(e: Event): void {
    e.stopPropagation();
    this.favoriteToggled.emit(this.sale.id);
  }

  onRouteClick(e: Event): void {
    e.stopPropagation();
    this.routeToggled.emit(this.sale.id);
  }
}
