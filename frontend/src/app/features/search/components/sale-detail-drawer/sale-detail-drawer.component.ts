import { Component, Input, Output, EventEmitter, inject, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { Sale, SALE_TYPE_LABELS } from '../../../../core/models/sale.model';
import { DistancePipe } from '../../../../shared/pipes/distance.pipe';
import { UserSaleDataService } from '../../../../core/services/user-sale-data.service';
import { drawerAnimation, backdropAnimation } from '../../../../shared/animations';

const SOURCE_LABELS: Record<string, string> = {
  craigslist:    'Craigslist',
  estatesales:   'EstateSales.net',
  gsalr:         'GSALR',
  estatesalesorg:'EstateSales.org',
  maxsold:       'MaxSold',
  yardsalesearch:'YardSaleSearch',
  facebook:      'Facebook Marketplace',
  eventbrite:    'Eventbrite',
  auctionzip:    'AuctionZip',
  ystm:          'Yard Sale Treasure Map',
  nextdoor:      'Nextdoor',
  community:     'Community Submission',
};

@Component({
  selector: 'app-sale-detail-drawer',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, MatButtonModule, MatChipsModule, DistancePipe],
  templateUrl: './sale-detail-drawer.component.html',
  styleUrls: ['./sale-detail-drawer.component.scss'],
  animations: [drawerAnimation, backdropAnimation],
})
export class SaleDetailDrawerComponent implements OnChanges {
  @Input() sale!: Sale;
  @Input() isFavorite = false;
  @Input() isInRoute = false;
  @Output() closed = new EventEmitter<void>();
  @Output() favoriteToggled = new EventEmitter<string>();
  @Output() routeToggled = new EventEmitter<string>();

  readonly saleDataSvc = inject(UserSaleDataService);
  readonly typeLabels = SALE_TYPE_LABELS;

  notesValue = '';
  private notesTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnChanges(): void {
    this.notesValue = this.saleDataSvc.getData(this.sale.id).notes;
  }

  get saleData() { return this.saleDataSvc.getData(this.sale.id); }
  get typeLabel() { return this.typeLabels[this.sale.saleType]; }

  get directionsUrl(): string {
    return `https://maps.google.com/maps?daddr=${encodeURIComponent(this.sale.address)}`;
  }

  get dateDisplay(): string {
    const opts: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' };
    const start = new Date(this.sale.startDate + 'T12:00:00').toLocaleDateString('en-US', opts);
    if (!this.sale.endDate || this.sale.endDate === this.sale.startDate) return start;
    const end = new Date(this.sale.endDate + 'T12:00:00').toLocaleDateString('en-US', opts);
    return `${start} – ${end}`;
  }

  get timeDisplay(): string | null {
    if (!this.sale.startTime) return null;
    return this.sale.endTime
      ? `${this.sale.startTime} – ${this.sale.endTime}`
      : this.sale.startTime;
  }

  get isPast(): boolean {
    const today = new Date().toISOString().substring(0, 10);
    return (this.sale.endDate ?? this.sale.startDate) < today;
  }

  currentImageIndex = 0;

  prevImage(): void {
    if (this.currentImageIndex > 0) this.currentImageIndex--;
  }

  nextImage(): void {
    if (this.sale.images && this.currentImageIndex < this.sale.images.length - 1) {
      this.currentImageIndex++;
    }
  }

  toggleGoing(): void {
    this.saleDataSvc.setGoing(this.sale.id, !this.saleData.going);
  }

  toggleAttended(): void {
    this.saleDataSvc.setAttended(this.sale.id, !this.saleData.attended);
  }

  onNotesChange(): void {
    if (this.notesTimer) clearTimeout(this.notesTimer);
    this.notesTimer = setTimeout(() => {
      this.saleDataSvc.setNotes(this.sale.id, this.notesValue);
    }, 600);
  }

  sourceLabel(src: string): string {
    return SOURCE_LABELS[src] || src;
  }
}
