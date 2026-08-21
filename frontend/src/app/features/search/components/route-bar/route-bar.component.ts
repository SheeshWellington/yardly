import { Component, Input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { SearchStore } from '../../state/search.store';

@Component({
  selector: 'app-route-bar',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  templateUrl: './route-bar.component.html',
  styleUrls: ['./route-bar.component.scss'],
})
export class RouteBarComponent {
  @Input() store!: SearchStore;

  copied = signal(false);

  get stopCount(): number {
    return this.store.routeSaleIds().length;
  }

  get routeStats() {
    return this.store.routeStats();
  }

  planRoute(): void {
    const sales = this.store.routeSales();
    if (sales.length === 0) return;
    const stops = sales.map(s => encodeURIComponent(s.address)).join('/');
    window.open(`https://www.google.com/maps/dir/${stops}/`, '_blank', 'noopener');
  }

  shareRoute(): void {
    const sales = this.store.routeSales();
    if (sales.length === 0) return;
    const stops = sales.map(s => encodeURIComponent(s.address)).join('/');
    const url = `https://www.google.com/maps/dir/${stops}/`;

    if (navigator.share) {
      navigator.share({
        title: `Yard sale route — ${sales.length} ${sales.length === 1 ? 'stop' : 'stops'}`,
        text: sales.map((s, i) => `Stop ${i + 1}: ${s.address}`).join('\n'),
        url,
      }).catch(() => {});
      return;
    }

    navigator.clipboard.writeText(url).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    });
  }

  clearRoute(): void {
    this.store.clearRoute();
  }
}
