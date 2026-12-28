// The app on Cloudflare. One Durable Object runs everything and holds the database; Cloudflare serves the page files itself.
import { createServer, type RequestListener } from 'node:http';
import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import { ApiError } from './api.ts';
import { createCore } from './core.ts';
import { SCHEMA, type Engine } from './db.ts';
import { hashPassword, limiter, sameText } from './guard.ts';

type Env = { APP: DurableObjectNamespace; INVITE_CODE?: string; ADMIN_KEY?: string; APP_VERSION?: string };
const PORT = 8080;
// Cloudflare stops the app when nobody is using it and may start it again in the same process, where the port is still taken.
// So the port is opened once, and passes requests to whichever start is the latest.
let latest: RequestListener;
let listening = false;
/** What a backup holds. Parents before children, so that everything they refer to is already there. */
const TABLES = ['users', 'songs', 'setlists', 'rooms', 'deleted'];

export default {
  fetch(request: Request, env: Env) { return env.APP.get(env.APP.idFromName('main')).fetch(request); },
};

function engine(storage: DurableObjectStorage): Engine {
  const { sql } = storage;
  const all = (q: string, args: any[]) => sql.exec(q, ...args).toArray();
  sql.exec('CREATE TABLE IF NOT EXISTS schema_version (n INTEGER NOT NULL)');
  return {
    prepare: (q) => ({ all: (...a) => all(q, a), get: (...a) => all(q, a)[0], run: (...a) => { all(q, a); } }),
    exec: (q) => { sql.exec(q); },
    tx: (fn) => storage.transactionSync(fn),
    version: () => (all('SELECT n FROM schema_version', [])[0]?.n as number) ?? 0,
    setVersion: (n) => { sql.exec('DELETE FROM schema_version'); sql.exec('INSERT INTO schema_version VALUES (?)', n); },
    close: () => {},
  };
}

export class App extends DurableObject<Env> {
  core: ReturnType<typeof createCore>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const badKeys = limiter(20, 10 * 60_000), who = (r: { headers: any }) => String(r.headers['cf-connecting-ip'] ?? '');
    this.core = createCore(engine(ctx.storage), {
      inviteCode: env.INVITE_CODE, version: env.APP_VERSION, trust: true, who,
      // Used by scripts/cloud.ts, which has the key.
      more: (app, db) => {
        app.use('/api/admin', (req, _res, next) => {
          const key = req.headers['x-admin-key'];
          if (badKeys.full(who(req))) throw new ApiError(429, 'Too many attempts. Try again in a few minutes.');
          if (!env.ADMIN_KEY || typeof key !== 'string' || !sameText(key, env.ADMIN_KEY)) { badKeys.hit(who(req)); throw new ApiError(404, 'Not found.'); }
          next();
        });
        app.get('/api/admin/summary', (_req, res) => { res.json({ schema: SCHEMA, counts: Object.fromEntries(TABLES.map((t) => [t, (db.raw.prepare(`SELECT count(*) AS n FROM ${t}`).get() as any).n])) }); });
        // A page at a time, because one request can only be so large.
        app.get('/api/admin/rows/:table', (req, res) => {
          if (!TABLES.includes(req.params.table)) throw new ApiError(404, 'Not found.');
          res.json(db.raw.prepare(`SELECT rowid AS _row, * FROM ${req.params.table} WHERE rowid > ? ORDER BY rowid LIMIT 50`).all(Number(req.query.after) || 0));
        });
        app.post('/api/admin/rows/:table', (req, res) => {
          const { table } = req.params, rows = req.body?.rows;
          if (!TABLES.includes(table) || !Array.isArray(rows) || req.body.schema !== SCHEMA) throw new ApiError(400, 'That backup does not fit this version.');
          db.tx(() => { for (const r of rows) {
            const cols = Object.keys(r);
            if (!cols.every((c) => /^[a-z_]+$/.test(c))) throw new ApiError(400, 'That backup could not be read.');
            db.raw.prepare(`INSERT INTO ${table} (${cols}) VALUES (${cols.map(() => '?')})`).run(...cols.map((c) => r[c]));
          } });
          res.json({});
        });
        app.post('/api/admin/clear', (_req, res) => { db.raw.exec('DELETE FROM users'); res.json({}); }); // everything else belongs to a user
        app.post('/api/admin/password', async (req, res) => {
          const { email, password } = req.body ?? {};
          if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw new ApiError(400, 'Use at least 8 characters.');
          const user = db.raw.prepare('SELECT id FROM users WHERE email = ?').get(String(email).trim().toLowerCase()) as { id: number } | undefined;
          if (!user) throw new ApiError(404, 'There is no account with that email.');
          db.raw.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await hashPassword(password), user.id);
          db.raw.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
          res.json({});
        });
      },
    });
    latest = this.core.app;
    if (!listening) { createServer((req, res) => latest(req, res)).listen(PORT); listening = true; }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/ws') return this.live(request, url);
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-proto', url.protocol.slice(0, -1));
    headers.delete('x-forwarded-host');
    return handleAsNodeRequest(PORT, new Request(request, { headers }));
  }

  live(request: Request, url: URL): Response {
    if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a live connection.', { status: 426 });
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return new Response('Not allowed.', { status: 403 });
    const { 0: theirs, 1: ws } = new WebSocketPair();
    ws.accept();
    const link = this.core.rooms.connect(ws, { who: request.headers.get('cf-connecting-ip') ?? '', cookie: request.headers.get('cookie') ?? undefined });
    let heard = Date.now();
    const done = () => { clearInterval(beat); link.closed(); };
    // Phones send something every 8 seconds, or about once a minute in the background.
    const beat = setInterval(() => {
      link.check();
      if (Date.now() - heard > (link.joined() ? 90_000 : 10_000)) { done(); try { ws.close(4008); } catch { /* already closed */ } }
    }, 15_000);
    ws.addEventListener('message', (e) => { heard = Date.now(); if (typeof e.data === 'string' && e.data.length <= 64 * 1024) link.message(e.data); });
    ws.addEventListener('close', () => { done(); try { ws.close(); } catch { /* already closed */ } });
    ws.addEventListener('error', done);
    return new Response(null, { status: 101, webSocket: theirs } as ResponseInit);
  }
}
