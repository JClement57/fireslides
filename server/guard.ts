import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(p, salt, 64)).toString('hex')}`;
}
export async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scryptAsync(p, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}
export const sameText = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/** Counts events per visitor. `full` is true once there have been `max` within the time window. */
export function limiter(max: number, windowMs: number) {
  const seen = new Map<string, { n: number; until: number }>();
  return {
    full: (who: string) => { const s = seen.get(who); return !!s && s.until > Date.now() && s.n >= max; },
    hit(who: string) {
      const now = Date.now(), s = seen.get(who);
      if (seen.size > 5000) for (const [k, v] of seen) if (v.until < now) seen.delete(k);
      if (s && s.until > now) s.n++; else seen.set(who, { n: 1, until: now + windowMs });
    },
    clear: (who: string) => { seen.delete(who); },
  };
}

/** Who is really asking. The tunnel runs on this computer and adds the visitor's address as the last one in the list. */
export function visitor(req: IncomingMessage, behindProxy: boolean): string {
  const from = req.socket.remoteAddress ?? '';
  const list = String(req.headers['x-forwarded-for'] ?? '').split(',');
  return (behindProxy && /^(::1|(::ffff:)?127\.)/.test(from) && list.at(-1)!.trim()) || from;
}
