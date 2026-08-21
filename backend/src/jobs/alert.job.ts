import { db } from '../db';
import { findSales } from '../services/sales.orchestrator';
import { sendSaleAlert } from '../services/email.service';
import { config } from '../config';
import { Sale } from '../types/sale.types';

interface SavedSearchRow {
  id: string;
  user_id: string;
  label: string;
  lat: number;
  lng: number;
  radius: number;
  last_sale_ids: string;
}

interface UserRow {
  email: string;
}

interface PushSubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

async function sendPush(subs: PushSubRow[], payload: string): Promise<void> {
  if (!config.vapid.publicKey || !config.vapid.privateKey) return;
  try {
    const webpush = (await import('web-push')).default;
    webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);
    await Promise.allSettled(
      subs.map(sub =>
        webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
        )
      )
    );
  } catch (err) {
    console.error('[alert.job] push error:', (err as Error).message);
  }
}

async function runAlerts(): Promise<void> {
  const searches = db.prepare('SELECT id, user_id, label, lat, lng, radius, last_sale_ids FROM saved_searches')
    .all() as SavedSearchRow[];

  for (const search of searches) {
    try {
      const { sales } = await findSales({ lat: search.lat, lng: search.lng, radius: search.radius });
      const seenIds: string[] = JSON.parse(search.last_sale_ids || '[]');
      const newSales: Sale[] = sales.filter(s => !seenIds.includes(s.id));

      if (newSales.length === 0) continue;

      const user = db.prepare('SELECT email FROM users WHERE id = ?').get(search.user_id) as UserRow | undefined;
      if (!user) continue;

      // Email alert
      await sendSaleAlert(user.email, search, newSales);

      // Push notification
      const subs = db.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?')
        .all(search.user_id) as PushSubRow[];
      if (subs.length > 0) {
        const payload = JSON.stringify({
          title: `${newSales.length} new sale${newSales.length > 1 ? 's' : ''} near ${search.label}`,
          body: newSales.slice(0, 3).map(s => s.title).join(', '),
          url: '/',
        });
        await sendPush(subs, payload);
      }

      // Update seen IDs
      const allIds = [...new Set([...seenIds, ...sales.map(s => s.id)])].slice(-500);
      db.prepare('UPDATE saved_searches SET last_sale_ids = ?, last_notified_at = ? WHERE id = ?')
        .run(JSON.stringify(allIds), Date.now(), search.id);

      console.log(`[alert.job] Sent ${newSales.length} new sale alerts for "${search.label}" to ${user.email}`);
    } catch (err) {
      console.error(`[alert.job] Error processing search ${search.id}:`, (err as Error).message);
    }
  }
}

export function startAlertJob(): void {
  const INTERVAL_MS = 4 * 60 * 60 * 1000; // every 4 hours
  setTimeout(async () => {
    await runAlerts();
    setInterval(runAlerts, INTERVAL_MS);
  }, 5 * 60 * 1000); // initial delay: 5 min after startup
  console.log('[alert.job] Scheduled (runs every 4h, first run in 5 min)');
}
