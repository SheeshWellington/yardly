import { Router, Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { db } from '../db';
import { encrypt, decrypt } from '../utils/crypto';
import { validateFacebookCookie } from '../utils/facebook-validator';
import { requireAuth, AuthRequest } from '../middleware/auth.middleware';
import { config } from '../config';

const router = Router();

router.use(requireAuth);

router.get('/me', (req: AuthRequest, res: Response) => {
  const user = db.prepare('SELECT id, email, fb_cookie_status FROM users WHERE id = ?')
    .get(req.userId) as { id: string; email: string; fb_cookie_status: string } | undefined;

  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ id: user.id, email: user.email, fbCookieStatus: user.fb_cookie_status });
});

const cookieSchema = z.object({
  cookie: z.string()
    .min(10)
    .max(2000)
    .refine(v => v.includes('c_user='), { message: 'Cookie must contain c_user= field.' }),
});

router.put('/facebook-cookie', (req: AuthRequest, res: Response) => {
  const parsed = cookieSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Invalid cookie format.' });
    return;
  }

  const { cookie } = parsed.data;
  const status = validateFacebookCookie(cookie);
  const encrypted = encrypt(cookie);

  db.prepare('UPDATE users SET facebook_cookie_enc = ?, fb_cookie_status = ? WHERE id = ?')
    .run(encrypted, status, req.userId);

  res.json({ status });
});

router.get('/facebook-cookie/status', (req: AuthRequest, res: Response) => {
  const row = db.prepare('SELECT fb_cookie_status FROM users WHERE id = ?')
    .get(req.userId) as { fb_cookie_status: string } | undefined;

  res.json({ status: row?.fb_cookie_status ?? 'none' });
});

// ── User sale data ────────────────────────────────────────────────────────────

interface SaleDataRow { sale_id: string; notes: string; going: number; attended: number; updated_at: number; }

router.get('/sale-data', (req: AuthRequest, res: Response) => {
  const rows = db.prepare('SELECT sale_id, notes, going, attended FROM user_sale_data WHERE user_id = ?')
    .all(req.userId!) as SaleDataRow[];
  res.json({ items: rows.map(r => ({ saleId: r.sale_id, notes: r.notes, going: !!r.going, attended: !!r.attended })) });
});

const saleDataSchema = z.object({
  notes:    z.string().max(2000).optional(),
  going:    z.boolean().optional(),
  attended: z.boolean().optional(),
});

router.put('/sale-data/:saleId', (req: AuthRequest, res: Response) => {
  const parsed = saleDataSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid data.' }); return; }

  const { saleId } = req.params;
  const existing = db.prepare('SELECT * FROM user_sale_data WHERE user_id = ? AND sale_id = ?')
    .get(req.userId!, saleId) as SaleDataRow | undefined;

  const notes    = parsed.data.notes    ?? existing?.notes    ?? '';
  const going    = parsed.data.going    ?? !!existing?.going;
  const attended = parsed.data.attended ?? !!existing?.attended;

  db.prepare(`
    INSERT INTO user_sale_data (user_id, sale_id, notes, going, attended, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, sale_id) DO UPDATE SET notes=excluded.notes, going=excluded.going, attended=excluded.attended, updated_at=excluded.updated_at
  `).run(req.userId!, saleId, notes, going ? 1 : 0, attended ? 1 : 0, Date.now());

  res.json({ ok: true });
});

// ── Saved searches ────────────────────────────────────────────────────────────

interface SavedSearchRow { id: string; label: string; lat: number; lng: number; radius: number; last_notified_at: number | null; created_at: number; }

router.get('/saved-searches', (req: AuthRequest, res: Response) => {
  const rows = db.prepare('SELECT id, label, lat, lng, radius, last_notified_at, created_at FROM saved_searches WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.userId!) as SavedSearchRow[];
  res.json({ searches: rows });
});

const savedSearchSchema = z.object({
  label:  z.string().min(1).max(80),
  lat:    z.number().min(-90).max(90),
  lng:    z.number().min(-180).max(180),
  radius: z.number().int().min(1).max(100).default(25),
});

router.post('/saved-searches', (req: AuthRequest, res: Response) => {
  const parsed = savedSearchSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Invalid data.' }); return; }

  const count = (db.prepare('SELECT COUNT(*) as cnt FROM saved_searches WHERE user_id = ?')
    .get(req.userId!) as { cnt: number }).cnt;
  if (count >= 10) { res.status(400).json({ error: 'Maximum 10 saved searches.' }); return; }

  const { label, lat, lng, radius } = parsed.data;
  const id = randomUUID();
  db.prepare('INSERT INTO saved_searches (id, user_id, label, lat, lng, radius, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.userId!, label, lat, lng, radius, Date.now());

  res.json({ id, label, lat, lng, radius });
});

router.delete('/saved-searches/:id', (req: AuthRequest, res: Response) => {
  db.prepare('DELETE FROM saved_searches WHERE id = ? AND user_id = ?').run(req.params.id, req.userId!);
  res.json({ ok: true });
});

// ── User's submitted sales management ────────────────────────────────────────

interface SubmittedRow {
  id: string; title: string; address: string; lat: number; lng: number;
  start_date: string; end_date: string | null; sale_type: string;
  description: string; image_url: string | null; created_at: number;
}

router.get('/submissions', (req: AuthRequest, res: Response) => {
  const rows = db.prepare(`
    SELECT id, title, address, lat, lng, start_date, end_date, sale_type, description, image_url, created_at
    FROM submitted_sales WHERE user_id = ? ORDER BY created_at DESC
  `).all(req.userId!) as SubmittedRow[];
  res.json({ submissions: rows.map(r => ({
    id: r.id, title: r.title, address: r.address, lat: r.lat, lng: r.lng,
    startDate: r.start_date, endDate: r.end_date ?? undefined,
    saleType: r.sale_type, description: r.description, imageUrl: r.image_url ?? undefined,
    createdAt: r.created_at,
  })) });
});

const updateSubmissionSchema = z.object({
  title:       z.string().min(3).max(120),
  address:     z.string().min(5).max(200),
  startDate:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  saleType:    z.enum(['garage', 'estate', 'moving', 'multi-family', 'other']),
  description: z.string().max(1000).optional(),
  imageUrl:    z.string().url().max(500).optional().or(z.literal('')),
});

router.put('/submissions/:id', async (req: AuthRequest, res: Response) => {
  const parsed = updateSubmissionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Invalid data.' });
    return;
  }

  const existing = db.prepare('SELECT id, address, lat, lng FROM submitted_sales WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.userId!) as { id: string; address: string; lat: number; lng: number } | undefined;
  if (!existing) { res.status(404).json({ error: 'Submission not found.' }); return; }

  const { title, address, startDate, endDate, saleType, description, imageUrl } = parsed.data;

  // Re-geocode only if address changed
  let { lat, lng } = existing;
  if (address !== existing.address) {
    const { forwardGeocode } = await import('../services/geocoding.service');
    const coords = await forwardGeocode(address);
    if (!coords) { res.status(422).json({ error: 'Could not geocode that address.' }); return; }
    lat = coords.lat; lng = coords.lng;
  }

  db.prepare(`
    UPDATE submitted_sales
    SET title=?, address=?, lat=?, lng=?, start_date=?, end_date=?, sale_type=?, description=?, image_url=?
    WHERE id=? AND user_id=?
  `).run(title, address, lat, lng, startDate, endDate ?? null, saleType, description ?? '', imageUrl || null, req.params.id, req.userId!);

  res.json({ ok: true });
});

router.delete('/submissions/:id', (req: AuthRequest, res: Response) => {
  const result = db.prepare('DELETE FROM submitted_sales WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.userId!);
  if (result.changes === 0) { res.status(404).json({ error: 'Submission not found.' }); return; }
  res.json({ ok: true });
});

// ── Push subscriptions ────────────────────────────────────────────────────────

const pushSubSchema = z.object({
  endpoint: z.string().url().max(500),
  p256dh:   z.string().max(200),
  auth:     z.string().max(100),
});

router.post('/push-subscription', (req: AuthRequest, res: Response) => {
  const parsed = pushSubSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid subscription.' }); return; }

  const { endpoint, p256dh, auth } = parsed.data;
  const id = randomUUID();
  db.prepare(`
    INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth
  `).run(id, req.userId!, endpoint, p256dh, auth, Date.now());

  res.json({ ok: true });
});

router.delete('/push-subscription', (req: AuthRequest, res: Response) => {
  const { endpoint } = req.body as { endpoint?: string };
  if (endpoint) db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(endpoint, req.userId!);
  res.json({ ok: true });
});

// ── VAPID public key (no auth required) ──────────────────────────────────────

const publicRouter = Router();
publicRouter.get('/vapid-public-key', (_req, res: Response) => {
  res.json({ key: config.vapid.publicKey });
});
export { publicRouter };

// ── Internal helper used by the orchestrator — not an HTTP endpoint ───────────
export function getUserFacebookCookie(userId: string): string | null {
  const row = db.prepare('SELECT facebook_cookie_enc, fb_cookie_status FROM users WHERE id = ?')
    .get(userId) as { facebook_cookie_enc: string | null; fb_cookie_status: string } | undefined;

  if (!row?.facebook_cookie_enc || row.fb_cookie_status === 'none') return null;
  try {
    return decrypt(row.facebook_cookie_enc);
  } catch {
    return null;
  }
}

export default router;
