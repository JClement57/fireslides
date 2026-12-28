import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.ts';
import { parseSheet } from '../shared/parse.ts';
import type { EntrySong, RoomState } from '../shared/room.ts';

export async function startApp(opts: Partial<Parameters<typeof createApp>[0]> = {}) {
  const clock = { offset: 0 };
  // Runs the same tests against a server that is already up, such as Cloudflare's: TEST_URL=127.0.0.1:8787
  if (process.env.TEST_URL) return { close() { for (const w of sockets) w.terminate(); }, clock, browser: browsers(process.env.TEST_URL) };
  const a = createApp({ dbPath: ':memory:', ...opts, now: () => Date.now() + clock.offset });
  await new Promise<void>((r) => a.server.listen(0, '127.0.0.1', r));
  const base = `127.0.0.1:${(a.server.address() as AddressInfo).port}`;
  return { ...a, clock, browser: browsers(base) };
}

const sockets = new Set<WebSocket>();
export function browsers(base: string) {

  return function browser(headers: Record<string, string> = {}) {
    let cookie = '';
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`http://${base}/api${path}`, { method, headers: { ...headers, cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: res.status, data: await res.json() as any };
    };
    const room = async (code: string, name: string, role: string, token?: string) => {
      const ws = new WebSocket(`ws://${base}/ws`, { headers: { cookie } });
      sockets.add(ws);
      const r = { ws, token: '', state: null as RoomState | null, songs: {} as Record<string, EntrySong>, notices: [] as string[], closed: '',
        raw: [] as string[], n: 0, replies: new Map<number, (m: any) => void>(),
        async act(type: string, a: object = {}): Promise<any> {
          const re = ++r.n;
          const reply = await new Promise<any>((ok) => { r.replies.set(re, ok); ws.send(JSON.stringify({ ...a, type, re })); });
          await settle();
          if (reply.error) throw new Error(reply.error);
          return reply.data;
        } };
      ws.on('message', (m) => {
        const d = JSON.parse(String(m));
        r.raw.push(String(m));
        if (d.type === 'joined') r.token = d.token;
        if (d.type === 'state') { r.state = d.state; r.songs = { ...(d.reset ? {} : r.songs), ...d.songs }; }
        if (d.type === 'notice') r.notices.push(d.text);
        if (d.type === 'closed') r.closed = d.reason;
        if (d.type === 'reply') r.replies.get(d.re)?.(d);
      });
      await new Promise((ok) => ws.on('open', ok));
      ws.send(JSON.stringify({ type: 'join', code, name, role, token }));
      await settle();
      return r;
    };
    return { call, room, signup: (n: string, extra = {}) => call('POST', '/signup', { ...extra, email: `${n}@example.com`, name: n, password: 'test-pass-123' }) };
  };
}
export const settle = () => new Promise((r) => setTimeout(r, 40));
export const song = (title: string, text = 'G    C    G\nHello there friend', extra = {}) => {
  const p = parseSheet(text);
  return { title, artist: '', key: p.key, playKey: null, playNotation: null, tempo: '', notes: '', sheet: p.sheet, original: text, ...extra };
};
