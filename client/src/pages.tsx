import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import type { Notation } from '../../shared/music.ts';
import { allSymbols, effectiveKey, type SongData } from '../../shared/sheet.ts';
import type { SetlistData, Status } from '../../shared/sync.ts';
import { api } from './api.ts';
import * as library from './library.ts';
import { useLibrary } from './library.ts';
import { FullLogo } from './Logo.tsx';
import { NewSong, SongEditor } from './SongEditor.tsx';
import { CapoNote, CapoSelect, SongSheet, useCapo } from './SongSheet.tsx';
import { useAddingFirstSong } from './Tutorial.tsx';
import { EXAMPLE_SONG } from './tutorialSteps.ts';
import { Choice, Dialog, DisplayControls, KeySelect, KeyStepper, modeOf, useDisplay, useLoad, useToast } from './ui.tsx';

export type Me = { id: number; email: string; name: string } | null;

export function JoinForm() {
  const [, go] = useLocation();
  const [code, setCode] = useState('');
  return <form className="row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) go('/room/' + code.trim().toUpperCase()); }}>
    <input className="code-input" aria-label="Room code" placeholder="Room code" value={code} maxLength={6} autoCapitalize="characters" autoComplete="off" onChange={(e) => setCode(e.target.value)} />
    <button>Join room</button>
  </form>;
}

export function Welcome() {
  return <main className="page narrow stack">
    <FullLogo />
    <h1>Everyone on the same song, in the same key</h1>
    <p>Keep your chord sheets in one place, plan a night, and share it with a QR code. Musicians see chords. Singers see words.</p>
    <div className="row"><Link className="button primary" href="/login?new=1">Create an account</Link><Link className="button" href="/login">Sign in</Link></div>
    <hr /><h2>Joining a room?</h2><p>Scan the host’s QR code, or type the room code. You don’t need an account.</p><JoinForm />
  </main>;
}

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const params = new URLSearchParams(location.search);
  const [, go] = useLocation();
  const [isNew, setNew] = useState(params.has('new'));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = params.get('next') ?? '/';
  const { data: status } = useLoad(() => api<Status>('GET', '/status'), []);
  return <main className="page narrow stack">
    <Link href="/" className="logo-link"><FullLogo /></Link>
    <h1>{isNew ? 'Create an account' : 'Sign in'}</h1>
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError('');
      try {
        await api('POST', isNew ? '/signup' : '/login', Object.fromEntries(new FormData(e.currentTarget)));
        await onDone();
        go(/^\/(?![/\\])/.test(next) ? next : '/');
      } catch (err) { setError((err as Error).message); setBusy(false); }
    }}>
      {isNew && <label>Your name<input name="name" required maxLength={60} autoComplete="name" /></label>}
      <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      <label>Password<input name="password" type="password" required minLength={isNew ? 8 : undefined} autoComplete={isNew ? 'new-password' : 'current-password'} />
        {isNew && <small>At least 8 characters.</small>}</label>
      {isNew && status?.inviteOnly && <label>Invite code<input name="invite" required autoComplete="off" autoCapitalize="none" /><small>Ask the person who runs this site.</small></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{isNew ? 'Create account' : 'Sign in'}</button>
    </form>
    <button className="quiet" onClick={() => { setNew(!isNew); setError(''); }}>{isNew ? 'I already have an account' : 'I need an account'}</button>
  </main>;
}

export function Library() {
  const [, go] = useLocation();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'title' | 'new'>('title');
  useLibrary();
  const found = library.songs(q);
  const songs = sort === 'new' ? found.toSorted((a, b) => b.createdAt - a.createdAt) : found;
  if (!songs.length && !q) return <main className="page narrow stack">
    <h1>Add your first song</h1>
    <p>Copy a chord sheet from anywhere and paste it in. The chords will line up with the words, and you can play it in any key.</p>
    <Link className="button primary" data-tour="add-song" href="/songs/new">Paste or import a song</Link>
  </main>;
  return <main className="page stack">
    <div className="row wrap"><h1 className="grow">Songs</h1><button className="primary" data-tour="add-song" onClick={() => go('/songs/new')}>Add song</button></div>
    <div className="row wrap">
      <input className="grow" type="search" aria-label="Search songs" placeholder="Search title, artist or lyrics" value={q} onChange={(e) => setQ(e.target.value)} />
      <Choice label="Sort" value={sort} onChange={setSort} options={[['title', 'A–Z'], ['new', 'Newest']]} />
    </div>
    <ul className="list">{songs.map((s) => <li key={s.uid}><Link href={`/songs/${s.uid}`}><SongName s={s} extra={s.pending ? 'Not uploaded yet' : ''} /></Link></li>)}</ul>
    {!songs.length && <p className="muted">No songs match “{q}”.</p>}
  </main>;
}
export const SongName = ({ s, extra }: { s: { title: string; artist: string; key: string | null }; extra?: string }) =>
  <span className="song-name"><span className="grow"><strong>{s.title}</strong><small>{[s.artist, extra].filter(Boolean).join(' · ')}</small></span>
    {s.key && <span className="key">{s.key}</span>}</span>;

export function NewSongPage({ user }: { user: number }) {
  const learning = useAddingFirstSong(user);
  const [, go] = useLocation();
  const toast = useToast();
  return <main className="page stack"><h1>Add a song</h1>
    <NewSong example={learning ? EXAMPLE_SONG : undefined} onCancel={() => go('/')} onSave={async (s) => { const uid = await library.saveSong(null, s); go(`/songs/${uid}`, { replace: true }); }}
      many={{ each: (s) => library.saveSong(null, s), done: (n) => { toast(`${n} song${n === 1 ? '' : 's'} added`); go('/'); } }} />
  </main>;
}
export function EditSongPage({ id }: { id: string }) {
  const [, go] = useLocation();
  const [data] = useState(() => library.song(id));
  if (!data) return <Missing what="song" />;
  return <main className="page stack"><h1>Edit song</h1>
    <SongEditor initial={data} onCancel={() => go(`/songs/${id}`)} onSave={async (s) => { await library.saveSong(data.uid, s, data.base); go(`/songs/${id}`, { replace: true }); }} />
  </main>;
}
export const Loading = ({ error }: { error?: string }) =>
  <main className="page"><p className={error ? 'error' : 'muted'} role={error ? 'alert' : undefined}>{error || 'Loading…'}</p></main>;

const Missing = ({ what }: { what: string }) => <main className="page narrow stack"><h1>This {what} isn’t here</h1><p>It may have been deleted, or added on another device that hasn’t uploaded it yet.</p><Link href="/">Go to your songs</Link></main>;

export function SongPage({ id }: { id: string }) {
  const [, go] = useLocation();
  const toast = useToast();
  useLibrary();
  const song = library.song(id);
  const [key, setKey] = useState<string | null>(null);
  const [notation, setNotation] = useState<Notation | null>(null);
  const [capo, setCapo] = useCapo(id);
  const [asking, setAsking] = useState(false);
  const [options, setOptions] = useState(false);
  if (!song) return <Missing what="song" />;

  const home = effectiveKey(song), showKey = key ?? home;
  const wanted = notation ?? song.playNotation ?? song.sheet.notation;
  const show: Notation = wanted === 'letters' && !showKey && song.sheet.notation === 'numbers' ? 'numbers' : wanted;
  const hasChords = allSymbols(song.sheet).length > 0;
  const changed = showKey !== home || show !== (song.playNotation ?? song.sheet.notation);
  const save = async (p: Partial<SongData>, message: string) => {
    try { await library.saveSong(song.uid, { ...song, ...p }); toast(message); } catch (e) { toast((e as Error).message); }
  };
  const remove = async () => {
    const n = library.setlistsUsing(song.uid);
    if (!confirm(`Delete “${song.title}”?${n ? ` It will also be removed from ${n} setlist${n > 1 ? 's' : ''}.` : ''} This cannot be undone.`)) return;
    await library.remove(song.uid); go('/');
  };
  return <main className="page stack">
    <div className="row wrap"><div className="grow"><h1>{song.title}</h1><p className="muted">{[song.artist, song.tempo && `Tempo ${song.tempo}`].filter(Boolean).join(' · ')}</p></div>
      <Link className="button" href={`/songs/${id}/edit`}>Edit</Link><button onClick={() => setOptions(true)}>More</button></div>
    {hasChords && <div className="toolbar row wrap">
      {(showKey || song.sheet.notation === 'numbers') && <KeyStepper value={showKey} home={home} mode={modeOf(song.key, song.sheet.notation)}
        onChange={(k) => { if (song.key) setKey(k); else save({ key: k }, `Key set to ${k}`); }} />}
      <Choice label="Notation" value={show} options={[['letters', 'Letters'], ['numbers', 'Numbers']]}
        onChange={(n) => { if (n === 'letters' && !showKey) setAsking(true); else setNotation(n); }} />
      {show === 'letters' && showKey && <CapoSelect value={capo} showKey={showKey} onChange={setCapo} />}
      {changed && <button onClick={() => save({ playKey: showKey === song.key ? null : showKey, playNotation: show === song.sheet.notation ? null : show }, 'Saved as this song’s default').then(() => { setKey(null); setNotation(null); })}>Save as default</button>}
    </div>}
    {show === 'letters' && capo > 0 && showKey && <CapoNote capo={capo} showKey={showKey} />}
    {song.pending && <p className={song.problem ? 'error' : 'muted'}>{song.problem ? `This couldn’t be uploaded: ${song.problem}` : 'Saved on this device. Not uploaded yet.'}</p>}
    {song.notes && <p className="notes">{song.notes}</p>}
    <SongSheet sheet={song.sheet} sourceKey={song.key} showKey={showKey} notation={show} capo={capo} />
    {song.credits && <p className="credits">{song.credits}</p>}
    {asking && <Dialog title="Which key?" onClose={() => setAsking(false)}>
      <p>This song was written in numbers. Choose a key to see letter chords.</p>
      <KeySelect value={null} onChange={(k) => { setAsking(false); setNotation('letters'); save({ key: k }, `Key set to ${k}`); }} />
    </Dialog>}
    {options && <Dialog title="Song options" onClose={() => setOptions(false)}>
      <div className="stack"><DisplayControls />
        <button onClick={async () => { const uid = await library.saveSong(null, { ...song, title: `${song.title} (copy)` }); setOptions(false); toast('Song duplicated'); go(`/songs/${uid}`); }}>Duplicate song</button>
        <button className="danger" onClick={() => remove().catch((e) => toast(e.message))}>Delete song</button></div>
    </Dialog>}
  </main>;
}

export function useStartRoom() {
  const [, go] = useLocation();
  const toast = useToast();
  return (setlist?: string) => (setlist ? library.serverId(setlist) : Promise.resolve(undefined)).then((setlistId) => api<{ code: string }>('POST', '/rooms', { setlistId })).then((r) => go(`/room/${r.code}`), (e) => toast(e.message));
}

export function Setlists() {
  const [, go] = useLocation();
  useLibrary();
  const data = library.setlists();
  const [name, setName] = useState('');
  const toast = useToast();
  return <main className="page stack"><h1>Setlists</h1>
    <form className="row" data-tour="new-setlist" onSubmit={(e) => { e.preventDefault(); library.saveSetlist(null, { name, items: [] }).then((uid) => go(`/setlists/${uid}`), (x) => toast(x.message)); }}>
      <input className="grow" aria-label="New setlist name" placeholder="New setlist, such as Friday night" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="primary" disabled={!name.trim()}>Create</button></form>
    <ul className="list" data-tour="setlist-list">{data.map((l) => <li key={l.uid}><Link href={`/setlists/${l.uid}`}><span className="song-name"><strong className="grow">{l.name}</strong><small>{l.items.length} song{l.items.length === 1 ? '' : 's'}</small></span></Link></li>)}</ul>
    {!data.length && <p className="muted">Name your first setlist above, then add songs to it.</p>}
  </main>;
}

export function SetlistPage({ id }: { id: string }) {
  const [, go] = useLocation();
  const toast = useToast();
  const start = useStartRoom();
  useLibrary();
  const list = library.setlist(id), songs = library.songs();
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [name, setName] = useState<string | null>(null);
  useEffect(() => setName(null), [list?.name]);
  if (!list) return <Missing what="setlist" />;
  const update = (p: Partial<SetlistData>) => { library.saveSetlist(list.uid, { ...list, ...p }).catch((e) => toast(e.message)); };
  const items = (fn: (i: SetlistData['items']) => SetlistData['items']) => update({ items: fn(list.items) });
  const rename = () => { if (name?.trim() && name !== list.name) update({ name: name.trim() }); else setName(null); };
  const match = songs.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q.toLowerCase()));
  return <main className="page stack">
    <input className="title-input" aria-label="Setlist name" value={name ?? list.name} maxLength={200} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    <div className="row wrap"><button className="primary" data-tour="open-room" onClick={() => start(list.uid)}>Open a room</button><button data-tour="add-to-setlist" onClick={() => setAdding(true)}>Add songs</button><span className="grow" />
      <button className="quiet" onClick={() => library.saveSetlist(null, { name: `${list.name} (copy)`, items: list.items }).then((uid) => { toast('Setlist duplicated'); go(`/setlists/${uid}`); }, (e) => toast(e.message))}>Duplicate</button>
      <button className="quiet danger" onClick={() => confirm(`Delete the setlist “${list.name}”? Its songs stay in your library.`) && library.remove(list.uid).then(() => go('/setlists'), (e) => toast(e.message))}>Delete</button></div>
    <ol className="list numbered">{list.items.map((it, i) => {
      const s = songs.find((x) => x.uid === it.song);
      if (!s) return null;
      return <li key={i} className="row wrap"><Link className="grow" href={`/songs/${s.uid}`}><strong>{s.title}</strong> <small>{s.artist}</small></Link>
        <KeySelect label={`Key for ${s.title}`} value={it.key ?? s.key} mode={!s.key ? 'both' : s.minor ? 'minor' : 'major'} onChange={(key) => items((x) => x.with(i, { ...it, key }))} />
        <span className="joined"><button aria-label={`Move ${s.title} up`} disabled={i === 0} onClick={() => items((x) => x.with(i, x[i - 1]).with(i - 1, it))}>↑</button>
          <button aria-label={`Move ${s.title} down`} disabled={i === list.items.length - 1} onClick={() => items((x) => x.with(i, x[i + 1]).with(i + 1, it))}>↓</button>
          <button aria-label={`Remove ${s.title}`} onClick={() => items((x) => x.toSpliced(i, 1))}>Remove</button></span></li>;
    })}</ol>
    {!list.items.length && <p className="muted">No songs yet. Add some from your library.</p>}
    {adding && <Dialog title="Add songs" onClose={() => setAdding(false)}>
      <input type="search" aria-label="Search songs" placeholder="Search title or artist" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="list">{match.map((s) => <li key={s.uid}><button className="list-button" onClick={() => { items((x) => [...x, { song: s.uid, key: null }]); toast(`Added “${s.title}”`); }}><SongName s={s} /></button></li>)}</ul>
      {!match.length && <p className="muted">{songs.length ? 'No songs match.' : 'Your library is empty.'}</p>}
    </Dialog>}
  </main>;
}
