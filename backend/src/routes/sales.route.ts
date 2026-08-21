import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { findSales } from '../services/sales.orchestrator';
import { optionalAuth, requireAuth, AuthRequest } from '../middleware/auth.middleware';
import { getUserFacebookCookie } from './user.route';
import { db } from '../db';
import { forwardGeocode } from '../services/geocoding.service';

const router = Router();

const querySchema = z.object({
  lat: z.string().transform(Number).pipe(z.number().min(-90).max(90)),
  lng: z.string().transform(Number).pipe(z.number().min(-180).max(180)),
  radius: z.string().transform(Number).pipe(z.number().int().min(1).max(100)).default('25'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  type: z.enum(['garage', 'estate', 'moving', 'multi-family', 'other']).optional(),
  keywords: z.string().max(200).optional(),
  disabledSources: z.string().optional().transform(v => v ? v.split(',').map(s => s.trim()).filter(Boolean) : undefined),
  noCache: z.string().optional().transform(v => v === '1'),
});

router.get('/', optionalAuth, async (req: AuthRequest, res: Response, next: NextFunction) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid query parameters', details: parsed.error.flatten() });
    return;
  }

  try {
    const fbCookie = req.userId ? getUserFacebookCookie(req.userId) : undefined;
    const result = await findSales(parsed.data, fbCookie ?? undefined, parsed.data.noCache);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const submitSchema = z.object({
  title:       z.string().min(3).max(120),
  address:     z.string().min(5).max(200),
  startDate:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  saleType:    z.enum(['garage', 'estate', 'moving', 'multi-family', 'other']).default('garage'),
  description: z.string().max(1000).optional(),
  imageUrl:    z.string().url().max(500).optional(),
});

router.post('/submit', requireAuth, async (req: AuthRequest, res: Response, next: NextFunction) => {
  const parsed = submitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Invalid data.' });
    return;
  }

  // Rate-limit: max 5 submissions per hour per user
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const recent = db.prepare('SELECT COUNT(*) as cnt FROM submitted_sales WHERE user_id = ? AND created_at > ?')
    .get(req.userId!, hourAgo) as { cnt: number };
  if (recent.cnt >= 5) {
    res.status(429).json({ error: 'You can submit up to 5 sales per hour.' });
    return;
  }

  try {
    const { title, address, startDate, endDate, saleType, description, imageUrl } = parsed.data;
    const coords = await forwardGeocode(address);
    if (!coords) {
      res.status(422).json({ error: 'Could not geocode that address. Please be more specific.' });
      return;
    }

    const id = randomUUID();
    db.prepare(`
      INSERT INTO submitted_sales (id, user_id, title, address, lat, lng, start_date, end_date, sale_type, description, image_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.userId!, title, address, coords.lat, coords.lng, startDate, endDate ?? null, saleType, description ?? '', imageUrl ?? null, Date.now());

    res.json({ id, message: 'Sale submitted successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;
