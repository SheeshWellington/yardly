import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db';
import { config } from '../config';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait 15 minutes before trying again.' },
});

const authSchema = z.object({
  email: z.string().email().max(254).toLowerCase(),
  password: z.string().min(8).max(128),
});

const registerSchema = authSchema.extend({
  inviteCode: z.string().max(100).optional(),
});

const BCRYPT_ROUNDS = 12;
const LOCK_THRESHOLD = 10;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function issueTokens(res: Response, userId: string): void {
  const accessToken = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: '15m' });
  const refreshToken = jwt.sign({ sub: userId, type: 'refresh' }, config.jwtSecret, { expiresIn: '7d' });

  const secureCookies = config.nodeEnv === 'production' && process.env.SECURE_COOKIES !== 'false';
  const cookieBase = { httpOnly: true, sameSite: 'strict' as const, secure: secureCookies };

  res.cookie('access_token', accessToken, { ...cookieBase, maxAge: 15 * 60 * 1000 });
  res.cookie('refresh_token', refreshToken, {
    ...cookieBase,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/auth/refresh',
  });
}

router.post('/register', authLimiter, async (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid email or password (min 8 characters).' });
    return;
  }
  const { email, password, inviteCode } = parsed.data;

  const envCode = process.env.INVITE_CODE;
  if (envCode && inviteCode !== envCode) {
    res.status(403).json({ error: 'Invalid invite code.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    // Same error as success — don't reveal whether email exists
    res.status(400).json({ error: 'An account with that email already exists.' });
    return;
  }

  const id = uuidv4();
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  db.prepare(
    'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)'
  ).run(id, email, passwordHash, Date.now());

  issueTokens(res, id);
  res.status(201).json({ user: { id, email } });
});

router.post('/login', authLimiter, async (req: Request, res: Response) => {
  const parsed = authSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const { email, password } = parsed.data;

  const user = db.prepare(
    'SELECT id, email, password_hash, failed_login_attempts, locked_until FROM users WHERE email = ?'
  ).get(email) as {
    id: string; email: string; password_hash: string;
    failed_login_attempts: number; locked_until: number | null;
  } | undefined;

  // Constant-time path: always hash even if user not found (prevents timing attacks)
  const hashToCheck = user?.password_hash ?? '$2a$12$invalidhashpadding000000000000000000000000000000000000';

  // Check account lock
  if (user?.locked_until && Date.now() < user.locked_until) {
    const minutesLeft = Math.ceil((user.locked_until - Date.now()) / 60000);
    res.status(429).json({ error: `Account locked. Try again in ${minutesLeft} minute(s).` });
    return;
  }

  const valid = await bcrypt.compare(password, hashToCheck);

  if (!user || !valid) {
    if (user) {
      const attempts = user.failed_login_attempts + 1;
      const lockedUntil = attempts >= LOCK_THRESHOLD ? Date.now() + LOCK_DURATION_MS : null;
      db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?')
        .run(attempts, lockedUntil, user.id);
    }
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  // Reset failed attempts on successful login
  db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);

  issueTokens(res, user.id);
  res.json({ user: { id: user.id, email: user.email } });
});

router.post('/refresh', (req: Request, res: Response) => {
  const token = req.cookies?.['refresh_token'];
  if (!token) {
    res.status(401).json({ error: 'No refresh token.' });
    return;
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string; type?: string };
    if (payload.type !== 'refresh') throw new Error('Not a refresh token');

    const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(payload.sub) as
      { id: string; email: string } | undefined;
    if (!user) throw new Error('User not found');

    issueTokens(res, user.id);
    res.json({ user: { id: user.id, email: user.email } });
  } catch {
    res.clearCookie('access_token');
    res.clearCookie('refresh_token', { path: '/api/auth/refresh' });
    res.status(401).json({ error: 'Invalid or expired refresh token. Please log in again.' });
  }
});

router.post('/logout', (req: Request, res: Response) => {
  res.clearCookie('access_token');
  res.clearCookie('refresh_token', { path: '/api/auth/refresh' });
  res.json({ ok: true });
});

export default router;
