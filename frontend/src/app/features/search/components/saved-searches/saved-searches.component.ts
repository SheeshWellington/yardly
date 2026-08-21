import { Component, Input, Output, EventEmitter, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../../../core/services/auth.service';
import { PushNotificationService } from '../../../../core/services/push-notification.service';
import { SearchStore } from '../../state/search.store';
import { modalAnimation, backdropAnimation } from '../../../../shared/animations';

interface SavedSearch {
  id: string;
  label: string;
  lat: number;
  lng: number;
  radius: number;
  last_notified_at: number | null;
  created_at: number;
}

@Component({
  selector: 'app-saved-searches',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule],
  templateUrl: './saved-searches.component.html',
  styleUrls: ['./saved-searches.component.scss'],
  animations: [modalAnimation, backdropAnimation],
})
export class SavedSearchesComponent implements OnInit {
  @Input() store!: SearchStore;
  @Output() closed = new EventEmitter<void>();

  private http = inject(HttpClient);
  readonly auth = inject(AuthService);
  readonly push = inject(PushNotificationService);

  searches = signal<SavedSearch[]>([]);
  loading = signal(false);
  saveLoading = signal(false);
  newLabel = '';
  error = signal('');

  ngOnInit(): void {
    this.loadSearches();
    this.push.init();
  }

  private loadSearches(): void {
    this.loading.set(true);
    this.http.get<{ searches: SavedSearch[] }>('/api/user/saved-searches').subscribe({
      next: res => { this.searches.set(res.searches); this.loading.set(false); },
      error: () => this.loading.set(false),
    });
  }

  saveCurrentSearch(): void {
    const label = this.newLabel.trim();
    if (!label) return;
    const params = this.store.searchParams();

    this.saveLoading.set(true);
    this.error.set('');

    this.http.post<{ id: string; label: string; lat: number; lng: number; radius: number }>(
      '/api/user/saved-searches',
      { label, lat: params.lat, lng: params.lng, radius: params.radius }
    ).subscribe({
      next: saved => {
        this.searches.update(list => [{ ...saved, last_notified_at: null, created_at: Date.now() }, ...list]);
        this.newLabel = '';
        this.saveLoading.set(false);
      },
      error: err => {
        this.error.set(err?.error?.error ?? 'Failed to save.');
        this.saveLoading.set(false);
      },
    });
  }

  delete(id: string): void {
    this.http.delete(`/api/user/saved-searches/${id}`).subscribe({
      next: () => this.searches.update(list => list.filter(s => s.id !== id)),
    });
  }

  runSearch(search: SavedSearch): void {
    this.store.setLocation(search.lat, search.lng);
    this.store.updateParams({ radius: search.radius });
    this.store.search();
    this.closed.emit();
  }

  async togglePush(): Promise<void> {
    if (this.push.subscribed()) {
      await this.push.unsubscribe();
    } else {
      await this.push.subscribe();
    }
  }

  close(): void {
    this.closed.emit();
  }
}
