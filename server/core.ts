import { networkInterfaces } from 'node:os';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { RoomInfo } from '../shared/room.ts';
import type { Status } from '../shared/sync.ts';
import { ApiError, apiRoutes } from './api.ts';
import { authRoutes, userFor } from './auth.ts';
import { openDb, type Engine } from './db.ts';
import { limiter } from './guard.ts';
import { createRooms } from './rooms.ts';

/** On localhost, phones need this computer's network address instead. */
function joinBase(req: Request, publicUrl?: string) {
  if (publicUrl) return publicUrl.replace(/\/+$/, '');
  const host = req.headers.host ?? 'localhost';
  const m = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.exec(host);
  if (!m) return `${req.protocol}://${host}`;
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'));
  return `http://${lan?.address ?? 'localhost'}${m[2] ?? ''}`;
}

export type CoreOptions = { publicUrl?: string; inviteCode?: string; version?: string; now?: () => number;
  /** Which proxies may say how the visitor connected. */
  trust?: string | boolean; who: (req: Request) => string; more?: (app: express.Express, db: ReturnType<typeof openDb>) => void };
/** Everything except how it is hosted: see app.ts for Node and worker.ts for Cloudflare. */
export function createCore(engine: Engine, opts: CoreOptions) {
  const db = openDb(engine), { who } = opts;
  const https = !!opts.publicUrl?.startsWith('https:');
  // Guessing room codes gets nowhere. Generous, because a whole group can share one address.
  const wrongCodes = limiter(60, 10 * 60_000);
  const rooms = createRooms(db, { now: opts.now, wrongCodes });
  const app = express();
  app.disable('x-powered-by');
  if (opts.trust) app.set('trust proxy', opts.trust);
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    if (https) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.use('/api', express.json({ limit: '2mb' }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/api/status', (_req, res) => { res.json({ version: opts.version ?? 'development', inviteOnly: !!opts.inviteCode } satisfies Status); });
  app.use('/api', authRoutes(db, { secureCookies: https, inviteCode: opts.inviteCode, who }));

  app.get('/api/rooms/:code', (req, res) => {
    if (wrongCodes.full(who(req))) throw new ApiError(429, 'Too many wrong codes. Try again in a few minutes.');
    const l = rooms.find(req.params.code);
    if (!l) wrongCodes.hit(who(req));
    if (!l) throw new ApiError(404, 'There is no room with that code.');
    const { code, name, hostName, hostId } = l.room;
    const info: RoomInfo = { status: l.endedAt ? 'ended' : 'open', code, name, host: hostName,
      isHost: userFor(db, req)?.id === hostId, joinUrl: `${joinBase(req, opts.publicUrl)}/room/${code}` };
    res.json(info);
  });
  app.post('/api/rooms', (req, res) => {
    const user = userFor(db, req);
    if (!user) throw new ApiError(401, 'Please sign in.');
    res.json({ code: rooms.create(user, req.body?.setlistId === undefined ? undefined : Number(req.body.setlistId)) });
  });
  app.post('/api/rooms/:code/setlist', (req, res) => {
    const user = userFor(db, req), l = rooms.find(req.params.code);
    if (!user || !l || l.room.hostId !== user.id) throw new ApiError(403, 'Only the host can save this room.');
    res.json(rooms.saveSetlist(l, user));
  });
  opts.more?.(app, db);
  app.use('/api', apiRoutes(db));
  app.use('/api', () => { throw new ApiError(404, 'Not found.'); });
  const onError = (err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(err); return; }
    const status = err instanceof ApiError || err.type?.startsWith?.('entity.') ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err instanceof ApiError ? err.message : status === 413 ? 'That is too large.' : 'Something went wrong.' });
  };
  app.use('/api', onError);

  return { app, db, rooms };
}
