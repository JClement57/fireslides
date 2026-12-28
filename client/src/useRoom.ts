import { useCallback, useEffect, useRef, useState } from 'react';
import type { EntrySong, Role, RoomState, ServerMessage } from '../../shared/room.ts';

export type JoinAs = { name: string; role: Role };
type Pending = { ok: (v: any) => void; fail: (e: Error) => void };
const tokenKey = (code: string) => 'room-' + code;
export const savedToken = (code: string) => { try { return localStorage.getItem(tokenKey(code)); } catch { return null; } };

/** Keeps a live link to a room. If the link drops, the last known songs stay available while it reconnects. */
export function useRoom(code: string, as: JoinAs | null, onNotice: (text: string) => void) {
  const [state, setState] = useState<RoomState | null>(null);
  const [songs, setSongs] = useState<Record<string, EntrySong>>({});
  const [online, setOnline] = useState(false);
  const [closed, setClosed] = useState<'ended' | 'removed' | 'missing' | null>(null);
  const act = useRef<(type: string, a?: object) => Promise<any>>(() => Promise.reject(new Error('Not connected.')));
  const notice = useRef(onNotice);
  notice.current = onNotice;

  useEffect(() => {
    if (!as) return;
    let ws: WebSocket | null = null, stopped = false, tries = 0, n = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const pending = new Map<number, Pending>();

    const drop = () => {
      if (ws) { ws.onclose = ws.onmessage = ws.onopen = null; ws.close(); ws = null; }
      for (const p of pending.values()) p.fail(new Error('Connection lost. Try again in a moment.'));
      pending.clear();
      setOnline(false);
      if (stopped) return;
      clearTimeout(retry);
      retry = setTimeout(connect, Math.min(5000, 500 * 2 ** tries++));
    };
    const connect = () => {
      clearTimeout(retry);
      if (stopped || ws) return;
      const sock = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      const slow = setTimeout(() => { if (ws === sock && sock.readyState !== 1) drop(); }, 8000);
      sock.onopen = () => { clearTimeout(slow); sock.send(JSON.stringify({ type: 'join', code, ...as, token: savedToken(code) ?? undefined })); };
      sock.onclose = drop;
      sock.onmessage = (e) => {
        const m = JSON.parse(e.data) as ServerMessage;
        if (m.type === 'joined') { tries = 0; try { localStorage.setItem(tokenKey(code), m.token); } catch { /* storage unavailable */ } }
        if (m.type === 'state') { setSongs((s) => ({ ...(m.reset ? {} : s), ...m.songs })); setState(m.state); setOnline(true); }
        if (m.type === 'notice') notice.current(m.text);
        if (m.type === 'closed') { stopped = true; setClosed(m.reason); }
        if (m.type === 'reply') {
          const p = pending.get(m.re);
          pending.delete(m.re);
          if (m.error) p?.fail(new Error(m.error)); else p?.ok(m.data);
        }
      };
    };
    const send = (type: string, a: object = {}) => new Promise<any>((ok, fail) => {
      if (ws?.readyState !== 1) { fail(new Error('You’re offline. Reconnecting…')); return; }
      const re = ++n;
      pending.set(re, { ok, fail });
      ws.send(JSON.stringify({ ...a, type, re }));
    });
    act.current = send;
    const beat = setInterval(() => {
      if (ws?.readyState !== 1) return;
      const sock = ws, t = setTimeout(() => { if (ws === sock) drop(); }, 4000);
      send('ping').then(() => clearTimeout(t), () => clearTimeout(t));
    }, 8000);
    const wake = () => { if (document.visibilityState === 'visible' && !ws) { tries = 0; connect(); } };
    const gone = () => { if (ws) drop(); };
    addEventListener('online', wake);
    addEventListener('offline', gone);
    document.addEventListener('visibilitychange', wake);
    connect();
    return () => {
      stopped = true;
      clearInterval(beat); clearTimeout(retry);
      removeEventListener('online', wake); removeEventListener('offline', gone);
      document.removeEventListener('visibilitychange', wake);
      drop();
    };
  }, [code, as]);

  return { state, songs, online, closed, act: useCallback((type: string, a?: object) => act.current(type, a), []) };
}

/** Keep the screen on. Browsers allow this only on https or localhost. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, stopped = false;
    const get = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => { if (stopped) void l.release(); else lock = l; }, () => {});
    };
    get();
    document.addEventListener('visibilitychange', get);
    return () => { stopped = true; document.removeEventListener('visibilitychange', get); void lock?.release(); };
  }, [on]);
}
