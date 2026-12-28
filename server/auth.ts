import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { DB, User } from './db.ts';
import { checkPassword, hashPassword, limiter, sameText } from './guard.ts';

const COOKIE = 'fs_session';
const LIFETIME = 60 * 24 * 60 * 60 * 1000;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

type HasCookie = { headers: { cookie?: string } };
function token(req: HasCookie): string | null {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]+)`).exec(req.headers.cookie ?? '');
  return m && m[1];
}

export function userFor(db: DB, req: HasCookie): User | null {
  const t = token(req);
  if (!t) return null;
  const r = db.raw.prepare(`SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.hash = ? AND s.expires > ?`).get(sha(t), Date.now()) as User | undefined;
  return r ? { ...r } : null;
}

type Options = { secureCookies: boolean; inviteCode?: string; who: (req: Request) => string };
export function authRoutes(db: DB, { secureCookies, inviteCode, who }: Options) {
  const router = Router();
  const MINUTE = 60_000;
  const perAccount = limiter(8, 5 * MINUTE), perVisitor = limiter(60, 10 * MINUTE); // failed sign-ins
  const signups = limiter(20, 60 * MINUTE), badInvites = limiter(10, 10 * MINUTE);
  const tooMany = (res: Response) => { res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' }); };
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
    if (signups.full(who(req)) || badInvites.full(who(req))) { tooMany(res); return; }
    if (inviteCode && !sameText(field(req.body?.invite, 200), inviteCode)) {
      badInvites.hit(who(req));
      res.status(403).json({ error: 'That invite code isn’t right.' }); return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) { res.status(400).json({ error: 'Enter a valid email address.' }); return; }
    if (!name) { res.status(400).json({ error: 'Enter your name.' }); return; }
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      res.status(400).json({ error: 'Use a password of at least 8 characters.' }); return;
    }
    signups.hit(who(req));
    const pass = await hashPassword(password);
    const added = db.raw.prepare('INSERT OR IGNORE INTO users (email, name, pass) VALUES (?,?,?) RETURNING id').get(email, name, pass) as { id: number } | undefined;
    if (!added) { res.status(409).json({ error: 'An account with that email already exists. Sign in instead.' }); return; }
    start(req, res, { id: added.id, email, name });
  });

  router.post('/login', async (req, res) => {
    const email = field(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
    const slot = `${who(req)}|${email}`;
    if (perAccount.full(slot) || perVisitor.full(who(req))) { tooMany(res); return; }
    const row = db.raw.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
    dummy ??= hashPassword('x');
    const ok = await checkPassword(password, row?.pass ?? (await dummy));
    if (!row || !ok) {
      perAccount.hit(slot); perVisitor.hit(who(req));
      res.status(401).json({ error: 'That email and password do not match.' }); return;
    }
    perAccount.clear(slot);
    start(req, res, { id: row.id, email: row.email, name: row.name });
  });

  router.post('/logout', (req, res) => {
    const t = token(req);
    if (t) db.raw.prepare('DELETE FROM sessions WHERE hash = ?').run(sha(t));
    res.clearCookie(COOKIE, cookie(req)).json({});
  });
  return router;
}
