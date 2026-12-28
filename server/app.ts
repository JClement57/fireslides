import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { createCore, type CoreOptions } from './core.ts';
import { visitor } from './guard.ts';
import type { Rooms } from './rooms.ts';
import { sqliteFile } from './sqlite.ts';

type Options = { dbPath: string } & Pick<CoreOptions, 'publicUrl' | 'inviteCode' | 'version' | 'now'>;
/** The app on an ordinary computer. */
export function createApp({ dbPath, ...opts }: Options) {
  const who = (req: IncomingMessage) => visitor(req, !!opts.publicUrl);
  const { app, db, rooms } = createCore(sqliteFile(dbPath), { ...opts, who, trust: opts.publicUrl && 'loopback' });
  const server = createServer(app), detach = attach(server, rooms, who);
  return { app, server, db, rooms, close: () => { detach(); server.close(); server.closeAllConnections(); db.raw.close(); } };
}

function attach(server: Server, rooms: Rooms, who: (req: IncomingMessage) => string) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return;
    const origin = req.headers.origin;
    let sameHost = !origin;
    try { sameHost ||= new URL(origin!).host === req.headers.host; } catch { /* malformed origin */ }
    if (!sameHost) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const link = rooms.connect(ws, { who: who(req), cookie: req.headers.cookie });
      let alive = true;
      const slow = setTimeout(() => { if (!link.joined()) ws.terminate(); }, 15_000); // connected but never joined
      const beat = setInterval(() => { link.check(); if (!alive) ws.terminate(); else { alive = false; ws.ping(); } }, 15_000);
      ws.on('pong', () => { alive = true; });
      ws.on('error', () => ws.terminate());
      ws.on('close', () => { clearInterval(beat); clearTimeout(slow); link.closed(); });
      ws.on('message', (raw) => { alive = true; link.message(String(raw)); });
    });
  });
  return () => { for (const c of wss.clients) c.terminate(); };
}
