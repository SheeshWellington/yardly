import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap, catchError, of } from 'rxjs';

export interface User {
  id: string;
  email: string;
  fbCookieStatus: 'none' | 'valid' | 'expired' | 'invalid';
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);

  readonly currentUser = signal<User | null>(null);
  readonly isLoggedIn = computed(() => this.currentUser() !== null);
  readonly isChecked = signal(false);

  checkAuth(): Observable<User | null> {
    return this.http.get<User>('/api/user/me').pipe(
      tap(user => {
        this.currentUser.set(user);
        this.isChecked.set(true);
      }),
      catchError(() => {
        this.currentUser.set(null);
        this.isChecked.set(true);
        return of(null);
      }),
    );
  }

  login(email: string, password: string): Observable<{ user: User }> {
    return this.http.post<{ user: User }>('/api/auth/login', { email, password }).pipe(
      tap(res => this.currentUser.set({ ...res.user, fbCookieStatus: 'none' })),
    );
  }

  register(email: string, password: string, inviteCode?: string): Observable<{ user: User }> {
    return this.http.post<{ user: User }>('/api/auth/register', { email, password, inviteCode }).pipe(
      tap(res => this.currentUser.set({ ...res.user, fbCookieStatus: 'none' })),
    );
  }

  logout(): void {
    this.http.post('/api/auth/logout', {}).subscribe();
    this.currentUser.set(null);
    this.router.navigate(['/login']);
  }

  refreshUser(): void {
    this.http.get<User>('/api/user/me').subscribe({
      next: user => this.currentUser.set(user),
    });
  }

  updateFbCookieStatus(status: User['fbCookieStatus']): void {
    const u = this.currentUser();
    if (u) this.currentUser.set({ ...u, fbCookieStatus: status });
  }
}
