import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

@Injectable({ providedIn: 'root' })
export class PushNotificationService {
  private http = inject(HttpClient);

  readonly supported = signal('serviceWorker' in navigator && 'PushManager' in window);
  readonly subscribed = signal(false);
  readonly loading = signal(false);

  private registration: ServiceWorkerRegistration | null = null;

  async init(): Promise<void> {
    if (!this.supported()) return;
    try {
      this.registration = await navigator.serviceWorker.register('/sw.js');
      const sub = await this.registration.pushManager.getSubscription();
      this.subscribed.set(!!sub);
    } catch { /* not critical */ }
  }

  async subscribe(): Promise<boolean> {
    if (!this.registration || this.loading()) return false;
    this.loading.set(true);

    try {
      const keyRes = await this.http.get<{ key: string }>('/api/vapid-public-key').toPromise();
      if (!keyRes?.key) return false;

      const appServerKey = urlBase64ToUint8Array(keyRes.key);
      const sub = await this.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });

      const json = sub.toJSON();
      await this.http.post('/api/user/push-subscription', {
        endpoint: sub.endpoint,
        p256dh: json.keys?.['p256dh'],
        auth: json.keys?.['auth'],
      }).toPromise();

      this.subscribed.set(true);
      return true;
    } catch {
      return false;
    } finally {
      this.loading.set(false);
    }
  }

  async unsubscribe(): Promise<void> {
    if (!this.registration) return;
    const sub = await this.registration.pushManager.getSubscription();
    if (!sub) return;
    await this.http.delete('/api/user/push-subscription', { body: { endpoint: sub.endpoint } }).toPromise();
    await sub.unsubscribe();
    this.subscribed.set(false);
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return new Uint8Array([...raw].map(c => c.charCodeAt(0)));
}
