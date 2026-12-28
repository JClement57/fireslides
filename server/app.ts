import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { RoomInfo } from '../shared/room.ts';
import { ApiError, apiRoutes } from './api.ts';
import { authRoutes, userFor } from './auth.ts';
import { openDb } from './db.ts';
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

export function createApp(opts: { dbPath: string; publicUrl?: string; now?: () => number }) {
  const db = openDb(opts.dbPath);
  const rooms = createRooms(db, opts.now);
  const app = express();
  const server = createServer(app);
  app.disable('x-powered-by');
  if (opts.publicUrl) app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    next();
  });
  app.use('/api', express.json({ limit: '2mb' }));
  app.use('/api', authRoutes(db, !!opts.publicUrl?.startsWith('https:')));

  app.get('/api/rooms/:code', (req, res) => {
    const l = rooms.find(req.params.code);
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
  app.use('/api', apiRoutes(db));
  app.use('/api', () => { throw new ApiError(404, 'Not found.'); });
  const onError = (err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(err); return; }
    const status = err instanceof ApiError || err.type?.startsWith?.('entity.') ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err instanceof ApiError ? err.message : status === 413 ? 'That is too large.' : 'Something went wrong.' });
  };
  app.use('/api', onError);

  const detach = rooms.attach(server);
  return { app, server, db, rooms, close: () => { detach(); server.close(); server.closeAllConnections(); db.raw.close(); } };
}
