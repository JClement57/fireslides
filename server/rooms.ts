import { randomBytes, randomInt } from 'node:crypto';
import { normalizeKey } from '../shared/music.ts';
import type { EntrySong, LibrarySong, Person, Role, RoomState, ServerMessage } from '../shared/room.ts';
import { sameSuggestion, sameTitle } from '../shared/suggest.ts';
import { effectiveKey, lyricsOnly, type SetlistItem, type SongData } from '../shared/sheet.ts';
import { ApiError } from './api.ts';
import { userFor } from './auth.ts';
import type { DB, User } from './db.ts';
import type { limiter } from './guard.ts';

type Member = { id: string; token: string; name: string; role: Role; userId: number | null; coLeader: boolean; removed: boolean };
type Entry = { id: string; ownerId: number; songId: number; addedBy: string; addedByName: string; key: string | null; song: SongData };
type Wish = { id: string; title: string; artist: string; by: { id: string; name: string }[] };
type Room = { code: string; name: string; hostId: number; hostName: string; queue: Entry[]; currentId: string | null; members: Member[]; suggestions: Wish[] };
export type Socket = { readyState: number; send(text: string): void; close(code?: number): void };
export type Visitor = { who: string; cookie?: string };
export type Rooms = ReturnType<typeof createRooms>;
type Conn = { ws: Socket; member: Member; room: Live; sent: Set<string>; user: User | null };
type Live = { room: Room; conns: Set<Conn>; lastActivity: number; endedAt: number | null };

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const IDLE_LIMIT = 12 * 60 * 60 * 1000;
const id = () => randomBytes(8).toString('hex');
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const cleanName = (v: unknown) => clean(v, 40);
const MAX_SUGGESTIONS = 100, MAX_EACH = 10;

type Options = { now?: () => number; wrongCodes: ReturnType<typeof limiter> };
export function createRooms(db: DB, { now = Date.now, wrongCodes }: Options) {
  const live = new Map<string, Live>();

  function save(l: Live) {
    db.raw.prepare(`INSERT INTO rooms (code, host_id, state, last_activity, ended_at) VALUES (?,?,?,?,?)
      ON CONFLICT (code) DO UPDATE SET state=excluded.state, last_activity=excluded.last_activity, ended_at=excluded.ended_at`)
      .run(l.room.code, l.room.hostId, JSON.stringify(l.room), l.lastActivity, l.endedAt);
  }
  function find(code: string): Live | null {
    code = code.toUpperCase();
    let l = live.get(code);
    if (!l) {
      const r = db.raw.prepare('SELECT * FROM rooms WHERE code = ?').get(code) as any;
      if (!r) return null;
      // Rooms opened before suggestions existed have none saved.
      l = { room: { suggestions: [], ...JSON.parse(r.state) }, conns: new Set(), lastActivity: r.last_activity, endedAt: r.ended_at };
      if (!l.endedAt) live.set(code, l);
    }
    if (!l.endedAt && now() - l.lastActivity > IDLE_LIMIT) end(l);
    return l;
  }
  function end(l: Live) {
    l.endedAt = now();
    save(l);
    for (const c of [...l.conns]) { send(c.ws, { type: 'closed', reason: 'ended' }); c.ws.close(4001); }
    l.conns.clear();
    live.delete(l.room.code);
  }
  const touch = (l: Live) => { l.lastActivity = now(); save(l); };

  const entryFrom = (song: SongData & { id: number }, ownerId: number, key: string | null, by: { id: string; name: string }): Entry => {
    const { title, artist, tempo, notes, credits, sheet, key: k, playKey, playNotation } = song;
    return { id: id(), ownerId, songId: song.id, addedBy: by.id, addedByName: by.name, key: key ?? effectiveKey(song),
      song: { title, artist, tempo, notes, ...(credits && { credits }), sheet, key: k, playKey, playNotation, original: '' } };
  };

  function create(user: User, setlistId?: number): string {
    const setlist = setlistId === undefined ? null : db.setlist(setlistId, user.id);
    if (setlistId !== undefined && !setlist) throw new ApiError(404, 'That setlist no longer exists.');
    let code: string;
    do code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); while (find(code));
    const queue = (setlist?.items ?? []).flatMap((i) => {
      const song = db.song(i.songId, user.id);
      return song ? [entryFrom(song, user.id, i.key, { id: 'host', name: user.name })] : [];
    });
    const l: Live = {
      room: { code, name: setlist?.name ?? `${user.name}’s room`, hostId: user.id, hostName: user.name, queue, currentId: queue[0]?.id ?? null, members: [], suggestions: [] },
      conns: new Set(), lastActivity: now(), endedAt: null,
    };
    live.set(code, l);
    save(l);
    return code;
  }

  /** Save the queue as a setlist, copying in songs that belong to other people. */
  function saveSetlist(l: Live, user: User) {
    return db.tx(() => {
      const copies = new Map<number, number>();
      const items: SetlistItem[] = l.room.queue.map((e) => {
        let songId = e.songId;
        if (e.ownerId !== user.id || !db.song(e.songId, user.id)) {
          songId = copies.get(e.songId) ?? db.addSong(user.id, e.song).id;
          copies.set(e.songId, songId);
        }
        return { songId, key: e.key };
      });
      const name = `${l.room.name} (${new Date(now()).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })})`;
      return db.addSetlist(user.id, name, items);
    });
  }

  // ---- Live connections ----

  const send = (ws: Socket, m: ServerMessage) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  const isHost = (l: Live, m: Member) => m.userId === l.room.hostId;
  const canLead = (l: Live, m: Member) => isHost(l, m) || (m.coLeader && m.role === 'musician');
  const canPlay = (l: Live, m: Member) => isHost(l, m) || m.role === 'musician';
  const online = (l: Live) => [...new Set([...l.conns].map((c) => c.member))];

  const person = (l: Live, m: Member): Person => ({
    id: m.id, name: m.name, role: m.role, isHost: isHost(l, m), coLeader: m.coLeader, sharing: m.userId !== null && canPlay(l, m),
  });
  /** People whose libraries are on offer right now: the host and signed-in musicians who are connected. */
  const owners = (l: Live) => new Map(online(l).filter((m) => m.userId !== null && canPlay(l, m)).map((m) => [m.userId!, m.name]));

  function sync(l: Live, only?: Conn) {
    const people = online(l).map((m) => person(l, m));
    const wanted = [...l.room.suggestions].sort((a, b) => b.by.length - a.by.length);
    for (const c of only ? [only] : l.conns) {
      const m = c.member;
      const songs: Record<string, EntrySong> = {};
      const reset = c.sent.size === 0;
      for (const e of l.room.queue) {
        if (c.sent.has(e.id)) continue;
        c.sent.add(e.id);
        songs[e.id] = m.role === 'singer'
          ? { sourceKey: null, tempo: '', notes: '', credits: e.song.credits, sheet: lyricsOnly(e.song.sheet) }
          : { sourceKey: e.song.key, tempo: e.song.tempo, notes: e.song.notes, credits: e.song.credits, sheet: e.song.sheet };
      }
      const state: RoomState = {
        code: l.room.code, name: l.room.name, me: person(l, m), canLead: canLead(l, m), signedIn: m.userId !== null,
        currentId: l.room.currentId, people,
        queue: l.room.queue.map((e) => ({ id: e.id, title: e.song.title, artist: e.song.artist, key: m.role === 'singer' ? null : e.key,
          addedBy: e.addedByName, mine: e.addedBy === m.id })),
        suggestions: wanted.map((w) => ({ id: w.id, title: w.title, artist: w.artist, by: w.by.map((b) => b.name), mine: w.by.some((b) => b.id === m.id) })),
      };
      send(c.ws, { type: 'state', state, songs, reset });
    }
  }
  const notice = (l: Live, text: string, to: (m: Member) => boolean = () => true) => {
    for (const c of l.conns) if (to(c.member)) send(c.ws, { type: 'notice', text });
  };

  const actions: Record<string, (c: Conn, a: any) => unknown> = {
    ping: () => ({}),
    role(c, a) {
      if (a.role !== 'musician' && a.role !== 'singer') throw new ApiError(400, 'Unknown role.');
      c.member.role = a.role;
      if (a.role === 'singer') c.member.coLeader = false;
      for (const o of c.room.conns) if (o.member === c.member) o.sent.clear();
    },
    library(c, a): LibrarySong[] {
      play(c);
      const who = owners(c.room);
      return db.songs([...who.keys()], String(a.q ?? '').slice(0, 200)).map((s) => ({ ...s, owner: who.get(s.ownerId)! }));
    },
    preview(c, a): EntrySong { const s = shared(c, a); return { sourceKey: s.key, tempo: s.tempo, notes: s.notes, credits: s.credits, sheet: s.sheet }; },
    add(c, a) {
      const song = shared(c, a), { room } = c.room;
      if (room.queue.length >= 300) throw new ApiError(400, 'The queue is full.');
      const e = entryFrom(song, Number(a.ownerId), normalizeKey(a.key), c.member);
      const cur = room.queue.findIndex((q) => q.id === room.currentId);
      room.queue.splice(a.next ? cur + 1 : room.queue.length, 0, e);
      room.currentId ??= e.id;
      const met = room.suggestions.filter((w) => w.id === a.suggestion || sameTitle(w.title, song.title));
      room.suggestions = room.suggestions.filter((w) => !met.includes(w));
      const asked = (m: Member) => met.some((w) => w.by.some((b) => b.id === m.id));
      notice(c.room, `${c.member.name} added “${song.title}”`, (m) => m !== c.member && !asked(m));
      notice(c.room, `${c.member.name} added “${song.title}”, which you suggested`, (m) => m !== c.member && asked(m));
    },
    suggest(c, a) {
      if (canPlay(c.room, c.member)) throw new ApiError(403, 'Musicians can add songs without suggesting them.');
      const { room } = c.room, wish = { title: clean(a.title, 120), artist: clean(a.artist, 120) };
      if (!wish.title) throw new ApiError(400, 'Enter the name of a song.');
      if (room.queue.some((e) => sameSuggestion({ title: e.song.title, artist: e.song.artist }, wish))) throw new ApiError(400, `“${wish.title}” is already in tonight’s songs.`);
      const same = room.suggestions.find((w) => sameSuggestion(w, wish));
      if (same) { want(c, same); same.artist ||= wish.artist; return; }
      if (room.suggestions.length >= MAX_SUGGESTIONS) throw new ApiError(400, 'There are plenty of suggestions already. Try again once some have been played.');
      const w: Wish = { id: id(), ...wish, by: [] };
      want(c, w);
      room.suggestions.push(w);
    },
    /** Add your name to someone's suggestion, or take it off again. */
    want(c, a) {
      const { room } = c.room, w = wished(c, a);
      if (a.on) { if (canPlay(c.room, c.member)) throw new ApiError(403, 'Musicians can add songs without suggesting them.'); want(c, w); return; }
      w.by = w.by.filter((b) => b.id !== c.member.id);
      if (!w.by.length) room.suggestions = room.suggestions.filter((x) => x !== w);
    },
    dismiss(c, a) { lead(c); const w = wished(c, a), { room } = c.room; room.suggestions = room.suggestions.filter((x) => x !== w); },
    remove(c, a) {
      const { room } = c.room, i = index(c, a);
      if (!isHost(c.room, c.member) && !(canPlay(c.room, c.member) && room.queue[i].addedBy === c.member.id))
        throw new ApiError(403, 'You can only remove songs you added.');
      const [gone] = room.queue.splice(i, 1);
      if (gone.id === room.currentId) room.currentId = (room.queue[i] ?? room.queue[i - 1])?.id ?? null;
    },
    current(c, a) { lead(c); c.room.room.currentId = c.room.room.queue[index(c, a)].id; },
    move(c, a) {
      lead(c);
      const { queue } = c.room.room, [e] = queue.splice(index(c, a), 1);
      queue.splice(Math.max(0, Math.min(queue.length, Number(a.to) || 0)), 0, e);
    },
    key(c, a) {
      lead(c);
      const key = normalizeKey(a.key), e = c.room.room.queue[index(c, a)];
      if (!key) throw new ApiError(400, 'Unknown key.');
      if (e.key === key) return;
      e.key = key;
      notice(c.room, `“${e.song.title}” is now in ${key}`, (m) => m.role === 'musician');
    },
    coLeader(c, a) {
      host(c);
      const m = member(c, a);
      if (m.role !== 'musician') throw new ApiError(400, 'Only musicians can co-lead.');
      m.coLeader = !!a.on;
      if (a.on) notice(c.room, 'You can now lead: change songs, order and key.', (x) => x === m);
    },
    kick(c, a) {
      host(c);
      const m = member(c, a);
      if (isHost(c.room, m)) throw new ApiError(400, 'The host cannot be removed.');
      m.removed = true;
      for (const w of c.room.room.suggestions) w.by = w.by.filter((b) => b.id !== m.id);
      c.room.room.suggestions = c.room.room.suggestions.filter((w) => w.by.length);
      for (const o of [...c.room.conns]) if (o.member === m) {
        c.room.conns.delete(o);
        send(o.ws, { type: 'closed', reason: 'removed' });
        o.ws.close(4003);
      }
    },
    copy(c, a) {
      if (!c.user) throw new ApiError(401, 'Sign in to save songs.');
      db.addSong(c.user.id, c.room.room.queue[index(c, a)].song);
    },
    // Reply first, then close everyone's connection.
    end(c) { host(c); setImmediate(() => { if (!c.room.endedAt) end(c.room); }); },
  };
  const QUIET = new Set(['ping', 'library', 'preview', 'copy', 'end']);

  const play = (c: Conn) => { if (!canPlay(c.room, c.member)) throw new ApiError(403, 'Only musicians can do that.'); };
  const lead = (c: Conn) => { if (!canLead(c.room, c.member)) throw new ApiError(403, 'Only the host or a co-leader can do that.'); };
  const host = (c: Conn) => { if (!isHost(c.room, c.member)) throw new ApiError(403, 'Only the host can do that.'); };
  const index = (c: Conn, a: any) => {
    const i = c.room.room.queue.findIndex((e) => e.id === a.id);
    if (i < 0) throw new ApiError(404, 'That song is no longer in the queue.');
    return i;
  };
  const wished = (c: Conn, a: any) => {
    const w = c.room.room.suggestions.find((x) => x.id === a.id);
    if (!w) throw new ApiError(404, 'That suggestion has gone. It may have just been added.');
    return w;
  };
  const want = (c: Conn, w: Wish) => {
    const { id: me, name } = c.member;
    if (w.by.some((b) => b.id === me)) return;
    if (c.room.room.suggestions.filter((x) => x.by.some((b) => b.id === me)).length >= MAX_EACH) throw new ApiError(400, `You can suggest up to ${MAX_EACH} songs at a time.`);
    w.by.push({ id: me, name });
  };
  const member = (c: Conn, a: any) => {
    const m = c.room.room.members.find((x) => x.id === a.id && !x.removed);
    if (!m) throw new ApiError(404, 'That person has left.');
    return m;
  };
  const shared = (c: Conn, a: any) => {
    play(c);
    const ownerId = Number(a.ownerId);
    const song = owners(c.room).has(ownerId) ? db.song(Number(a.songId), ownerId) : null;
    if (!song) throw new ApiError(404, 'That song is no longer available. Its owner may have left.');
    return song;
  };

  function join(ws: Socket, from: Visitor, a: any): Conn | null {
    const refuse = (reason: 'ended' | 'removed' | 'missing') => { send(ws, { type: 'closed', reason }); ws.close(4000); return null; };
    if (wrongCodes.full(from.who)) return refuse('missing');
    const l = find(String(a.code ?? ''));
    if (!l) { wrongCodes.hit(from.who); return refuse('missing'); }
    if (l.endedAt) return refuse('ended');
    const user = userFor(db, { headers: { cookie: from.cookie } }), { members } = l.room;
    let m = members.find((x) => x.token === a.token && typeof a.token === 'string');
    if (m?.removed || (user && members.some((x) => x.removed && x.userId === user.id))) return refuse('removed');
    // A token belongs to one person: if someone else has signed in on this device, start afresh.
    if (m && m.userId !== null && user && m.userId !== user.id) m = undefined;
    if (!m) {
      m = { id: id(), token: randomBytes(24).toString('hex'), name: cleanName(a.name) || user?.name || 'Guest',
        role: a.role === 'musician' ? 'musician' : 'singer', userId: null, coLeader: false, removed: false };
      if (members.length >= 2000) return refuse('missing');
      members.push(m);
    }
    m.userId = user?.id ?? null;
    const c: Conn = { ws, member: m, room: l, sent: new Set(), user };
    l.conns.add(c);
    touch(l);
    send(ws, { type: 'joined', token: m.token });
    sync(l);
    return c;
  }

  /** Take over a new connection. Whoever owns it passes on its messages and says when it closes. */
  function connect(ws: Socket, from: Visitor) {
    let conn: Conn | null = null;
    return {
      joined: () => !!conn,
      /** End the room if nothing has happened in it for hours. */
      check() { if (conn) find(conn.room.room.code); },
      closed() { if (conn?.room.conns.delete(conn)) sync(conn.room); },
      message(raw: string) {
        let a: any;
        try { a = JSON.parse(raw); } catch { return; }
        if (!a || typeof a !== 'object') return;
        if (!conn) { if (a.type === 'join') conn = join(ws, from, a); return; }
        if (!conn.room.conns.has(conn)) return;
        try {
          const run = Object.hasOwn(actions, a.type) ? actions[a.type] : null;
          if (!run) throw new ApiError(400, 'Unknown action.');
          const data = run(conn, a);
          send(ws, { type: 'reply', re: a.re, data: QUIET.has(a.type) ? data ?? {} : {} });
          if (!QUIET.has(a.type)) { touch(conn.room); sync(conn.room); }
        } catch (e) {
          if (!(e instanceof ApiError)) console.error(e);
          send(ws, { type: 'reply', re: a.re, error: e instanceof ApiError ? e.message : 'Something went wrong.' });
        }
      },
    };
  }

  return { create, find, saveSetlist, connect };
}
