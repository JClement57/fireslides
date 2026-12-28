import { Router, type Request, type Response, type NextFunction } from 'express';
import { normalizeKey } from '../shared/music.ts';
import { cleanSheet, type SetlistItem, type SongData } from '../shared/sheet.ts';
import { userFor } from './auth.ts';
import type { DB, User } from './db.ts';
import { syncLibrary } from './sync.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export function cleanSong(v: any): SongData {
  const sheet = cleanSheet(v?.sheet);
  if (!sheet) throw new ApiError(400, 'That song could not be read.');
  const s = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  const title = s(v.title, 200);
  if (!title) throw new ApiError(400, 'Give the song a title.');
  return {
    title, artist: s(v.artist, 200), key: normalizeKey(v.key), playKey: normalizeKey(v.playKey),
    playNotation: v.playNotation === 'letters' || v.playNotation === 'numbers' ? v.playNotation : null,
    tempo: s(v.tempo, 40), notes: s(v.notes, 5000), sheet,
    ...(s(v.credits, 3000) && { credits: s(v.credits, 3000) }),
    original: typeof v.original === 'string' ? v.original.slice(0, 200_000) : '',
  };
}

export function cleanName(v: unknown) {
  const name = typeof v === 'string' ? v.trim().slice(0, 200) : '';
  if (!name) throw new ApiError(400, 'Give the setlist a name.');
  return name;
}

type Authed = Request & { user: User };

export function apiRoutes(db: DB) {
  const router = Router();
  router.use((req: Request, res: Response, next: NextFunction) => {
    const user = userFor(db, req);
    if (!user) { res.status(401).json({ error: 'Please sign in.' }); return; }
    (req as Authed).user = user;
    next();
  });
  const uid = (req: Request) => (req as Authed).user.id;
  const found = <T,>(v: T | null): T => { if (!v) throw new ApiError(404, 'Not found.'); return v; };

  router.post('/sync', (req, res) => { res.json(syncLibrary(db, uid(req), req.body)); });

  router.get('/songs', (req, res) => { res.json(db.songs([uid(req)], String(req.query.q ?? '').slice(0, 200))); });
  router.post('/songs', (req, res) => { res.json(db.addSong(uid(req), cleanSong(req.body))); });
  router.get('/songs/:id', (req, res) => { res.json(found(db.song(Number(req.params.id), uid(req)))); });
  router.put('/songs/:id', (req, res) => {
    const old = found(db.song(Number(req.params.id), uid(req)));
    db.updateSong(old.id, uid(req), cleanSong({ ...old, ...req.body }));
    res.json(db.song(old.id, uid(req)));
  });
  router.delete('/songs/:id', (req, res) => { db.tx(() => db.deleteSong(Number(req.params.id), uid(req))); res.json({}); });

  const cleanItems = (v: unknown, userId: number): SetlistItem[] => {
    if (!Array.isArray(v) || v.length > 500) throw new ApiError(400, 'That setlist could not be read.');
    const own = new Set(db.songs([userId]).map((s) => s.id));
    return v.filter((i) => own.has(i?.songId)).map((i) => ({ songId: i.songId, key: normalizeKey(i.key) }));
  };
  router.get('/setlists', (req, res) => { res.json(db.setlists(uid(req))); });
  router.post('/setlists', (req, res) => {
    res.json(db.addSetlist(uid(req), cleanName(req.body?.name), cleanItems(req.body?.items ?? [], uid(req))));
  });
  router.get('/setlists/:id', (req, res) => { res.json(found(db.setlist(Number(req.params.id), uid(req)))); });
  router.put('/setlists/:id', (req, res) => {
    const old = found(db.setlist(Number(req.params.id), uid(req)));
    db.updateSetlist(old.id, uid(req), cleanName(req.body?.name ?? old.name),
      req.body?.items ? cleanItems(req.body.items, uid(req)) : old.items);
    res.json(db.setlist(old.id, uid(req)));
  });
  router.delete('/setlists/:id', (req, res) => { db.deleteSetlist(Number(req.params.id), uid(req)); res.json({}); });
  return router;
}
