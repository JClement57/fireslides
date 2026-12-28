import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { promisify } from 'node:util';
import { Router, type Request, type Response } from 'express';
import type { DB, User } from './db.ts';

const scryptAsync = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const COOKIE = 'fs_session';
const LIFETIME = 60 * 24 * 60 * 60 * 1000;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(p, salt, 64)).toString('hex')}`;
}
async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scryptAsync(p, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

function token(req: IncomingMessage): string | null {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]+)`).exec(req.headers.cookie ?? '');
  return m && m[1];
}

export function userFor(db: DB, req: IncomingMessage): User | null {
  const t = token(req);
  if (!t) return null;
  const r = db.raw.prepare(`SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.hash = ? AND s.expires > ?`).get(sha(t), Date.now()) as User | undefined;
  return r ? { ...r } : null;
}

export function authRoutes(db: DB, secureCookies: boolean) {
  const router = Router();
  const failures = new Map<string, { n: number; until: number }>();
  let dummy: Promise<string> | undefined;

  const cookie = (req: Request) => ({ httpOnly: true, sameSite: 'lax' as const, secure: secureCookies || req.secure, path: '/' });
  const start = (req: Request, res: Response, user: User) => {
    const t = randomBytes(32).toString('hex');
    db.raw.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    db.raw.prepare('INSERT INTO sessions VALUES (?,?,?)').run(sha(t), user.id, Date.now() + LIFETIME);
    res.cookie(COOKIE, t, { ...cookie(req), maxAge: LIFETIME }).json(user);
  };
  const field = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  router.get('/me', (req, res) => { res.json(userFor(db, req)); });

  router.post('/signup', async (req, res) => {
    const email = field(req.body?.email, 200).toLowerCase(), name = field(req.body?.name, 60);
    const password = req.body?.password;
    if (!/^\S+@\S+\.\S+$/.test(email)) { res.status(400).json({ error: 'Enter a valid email address.' }); return; }
    if (!name) { res.status(400).json({ error: 'Enter your name.' }); return; }
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      res.status(400).json({ error: 'Use a password of at least 8 characters.' }); return;
    }
    const pass = await hashPassword(password);
    const { changes, lastInsertRowid } = db.raw.prepare('INSERT OR IGNORE INTO users (email, name, pass) VALUES (?,?,?)').run(email, name, pass);
    if (!changes) { res.status(409).json({ error: 'An account with that email already exists. Sign in instead.' }); return; }
    start(req, res, { id: Number(lastInsertRowid), email, name });
  });

  router.post('/login', async (req, res) => {
    const email = field(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
    const now = Date.now();
    if (failures.size > 5000) for (const [k, v] of failures) if (v.until < now) failures.delete(k);
    const slot = `${req.ip}|${email}`;
    const f = failures.get(slot);
    if (f && f.n >= 8 && f.until > now) { res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' }); return; }
    const row = db.raw.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
    dummy ??= hashPassword('x');
    const ok = await checkPassword(password, row?.pass ?? (await dummy));
    if (!row || !ok) {
      failures.set(slot, { n: f && f.until > now ? f.n + 1 : 1, until: now + 5 * 60_000 });
      res.status(401).json({ error: 'That email and password do not match.' }); return;
    }
    failures.delete(slot);
    start(req, res, { id: row.id, email: row.email, name: row.name });
  });

  router.post('/logout', (req, res) => {
    const t = token(req);
    if (t) db.raw.prepare('DELETE FROM sessions WHERE hash = ?').run(sha(t));
    res.clearCookie(COOKIE, cookie(req)).json({});
  });
  return router;
}
