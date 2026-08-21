import { Component, inject, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SourcePreferencesService } from '../../../core/services/source-preferences.service';
import { modalAnimation, backdropAnimation } from '../../../shared/animations';

interface ScraperDef {
  name: string;
  label: string;
  description: string;
  requiresCookie?: boolean;
  limited?: boolean;
}

const STANDARD_SOURCES: ScraperDef[] = [
  { name: 'gsalr',          label: 'GarageSalr',            description: 'gsalr.com — garage & estate sales' },
  { name: 'yardsalesearch', label: 'YardSaleSearch',         description: 'yardsalesearch.com — garage sales' },
  { name: 'estatesalesorg', label: 'EstateSales.net',        description: 'estatesales.net — estate sales' },
  { name: 'craigslist',     label: 'Craigslist',             description: 'Listings typically appear Fri–Sat' },
  { name: 'maxsold',        label: 'MaxSold',                description: 'maxsold.com — online estate auctions' },
  { name: 'eventbrite',     label: 'Eventbrite',             description: 'Community sale events' },
  { name: 'auctionzip',     label: 'AuctionZip',             description: 'Coverage varies by region', limited: true },
  { name: 'ystm',           label: 'Yard Sale Treasure Map', description: 'Coverage varies by region', limited: true },
  { name: 'community',      label: 'Community',              description: 'User-submitted sales' },
];

const COOKIE_SOURCES: ScraperDef[] = [
  { name: 'facebook', label: 'Facebook Marketplace', description: 'Requires a Facebook session cookie', requiresCookie: true },
  { name: 'nextdoor', label: 'Nextdoor',             description: 'Requires a Nextdoor session cookie', requiresCookie: true },
];

@Component({
  selector: 'app-data-sources',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './data-sources.component.html',
  styleUrls: ['./data-sources.component.scss'],
  animations: [modalAnimation, backdropAnimation],
})
export class DataSourcesComponent {
  readonly prefs = inject(SourcePreferencesService);

  @Output() closed = new EventEmitter<boolean>();

  readonly standardSources = STANDARD_SOURCES;
  readonly cookieSources = COOKIE_SOURCES;

  private changed = false;

  toggle(name: string): void {
    this.prefs.toggle(name);
    this.changed = true;
  }

  close(): void {
    this.closed.emit(this.changed);
  }
}
