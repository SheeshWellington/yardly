import { Component, inject, signal, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../../core/services/auth.service';
import { modalAnimation, backdropAnimation } from '../../../shared/animations';

@Component({
  selector: 'app-fb-cookie',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './fb-cookie.component.html',
  styleUrls: ['./fb-cookie.component.scss'],
  animations: [modalAnimation, backdropAnimation],
})
export class FbCookieComponent {
  private http = inject(HttpClient);
  readonly auth = inject(AuthService);

  @Output() closed = new EventEmitter<void>();

  cookieText = '';
  loading = signal(false);
  error = signal('');
  instructionsOpen = signal(false);

  get status() {
    return this.auth.currentUser()?.fbCookieStatus ?? 'none';
  }

  toggleInstructions(): void {
    this.instructionsOpen.update(v => !v);
  }

  save(): void {
    if (!this.cookieText.trim()) return;
    this.loading.set(true);
    this.error.set('');

    this.http.put<{ status: string }>('/api/user/facebook-cookie', { cookie: this.cookieText.trim() })
      .subscribe({
        next: (res) => {
          this.auth.updateFbCookieStatus(res.status as 'valid' | 'expired' | 'invalid');
          this.loading.set(false);
          this.cookieText = '';
        },
        error: (err) => {
          this.error.set(err?.error?.error ?? 'Failed to save cookie.');
          this.loading.set(false);
        },
      });
  }

  close(): void {
    this.closed.emit();
  }
}
