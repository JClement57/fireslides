import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, Route, Switch, useLocation, useRoute } from 'wouter';
import type { Status } from '../../shared/sync.ts';
import { api, isOffline } from './api.ts';
import { GuitarMark } from './Logo.tsx';
import { clearLibrary, openLibrary, pendingCount, sync, useAutoSync, useLibrary } from './library.ts';
import { EditSongPage, JoinForm, Library, Loading, Login, NewSongPage, SetlistPage, Setlists, SongPage, useStartRoom, Welcome, type Me } from './pages.tsx';
import { RoomPage } from './RoomPage.tsx';
import { startTutorial, Tutorial } from './Tutorial.tsx';
import { Dialog, DisplayControls, DisplayProvider, ToastProvider, useLoad, useToast, writeStore } from './ui.tsx';
import './style.css';

function Nav({ me, refresh }: { me: NonNullable<Me>; refresh: () => Promise<void> }) {
  const [, go] = useLocation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const start = useStartRoom();
  const { state, pending } = useLibrary();
  const { data: status } = useLoad(() => api<Status>('GET', '/status').catch(() => null), [open]);
  const signOut = async () => {
    await sync();
    const n = pendingCount();
    if (n && !confirm(`${n} change${n > 1 ? 's have' : ' has'} not been uploaded and will be lost. Sign out anyway?`)) return;
    try { await api('POST', '/logout'); } catch (e) { toast(isOffline(e) ? 'You need a connection to sign out.' : (e as Error).message); return; }
    forgetMe();
    await clearLibrary();
    setOpen(false);
    await refresh();
    go('/');
  };
  const waiting = pending ? ` ${pending} change${pending > 1 ? 's' : ''} will upload when ` : '';
  return <>
    <nav className="nav row"><Link href="/" className="brand" aria-label="Fireslides"><GuitarMark /></Link><Link href="/" data-tour="songs">Songs</Link><Link href="/setlists" data-tour="setlists">Setlists</Link><span className="grow" />
      <button onClick={() => setOpen(true)}>Menu</button>
      {open && <Dialog title={me.name} onClose={() => setOpen(false)}><div className="stack">
        <button className="primary" onClick={() => { setOpen(false); start(); }}>Open an empty room</button><JoinForm /><DisplayControls />
        <button onClick={() => { setOpen(false); startTutorial(me.id); go('/'); }}>Replay tutorial</button>
        <button onClick={signOut}>Sign out</button>{status && <p className="muted">Fireslides {status.version}</p>}</div></Dialog>}
    </nav>
    {state === 'offline' && <p className="offline" role="status">You’re offline, but your songs still work.{waiting && `${waiting}you’re back online.`}</p>}
    {state === 'signedOut' && <p className="offline" role="status">You’ve been signed out.{waiting && `${waiting}you sign in.`} <Link href="/login">Sign in</Link></p>}
  </>;
}

// Remembered so that the library opens without a connection.
const rememberedMe = (): Me => { try { return JSON.parse(localStorage.getItem('me') ?? 'null'); } catch { return null; } };
const forgetMe = () => { try { localStorage.removeItem('me'); } catch { /* storage unavailable */ } };

function App() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [confirmed, setConfirmed] = useState(false); // the server agrees that this person is signed in
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [inRoom] = useRoute('/room/:code');
  const [signingIn] = useRoute('/login');
  const toast = useToast();
  useAutoSync();
  const refresh = useCallback(async () => {
    let now = rememberedMe(), sure = false;
    try {
      const got = await api<Me>('GET', '/me');
      if (got) { now = got; sure = true; writeStore('me', got); }
    } catch (e) { if (!now) { setError((e as Error).message); return; } }
    setError(''); setConfirmed(sure); setMe(now);
    if (now) await openLibrary(now.id, (title) => toast(`“${title}” was also changed on another device. Both versions have been kept.`));
    setReady(true);
  }, []);
  useEffect(() => { void refresh(); }, []);
  if (me === undefined) return error ? <main className="page narrow stack"><p className="error" role="alert">{error}</p><button onClick={() => location.reload()}>Try again</button></main> : <Loading />;
  return <>
    {me && !inRoom && <Nav me={me} refresh={refresh} />}
    <Switch>
      <Route path="/room/:code">{(p) => <RoomPage key={p.code} code={p.code} me={confirmed ? me : null} />}</Route>
      <Route path="/login"><Login onDone={refresh} /></Route>
      {!me && <Route><Welcome /></Route>}
      {!ready && <Route><Loading /></Route>}
      <Route path="/"><Library /></Route>
      <Route path="/songs/new"><NewSongPage user={me?.id ?? 0} /></Route>
      <Route path="/songs/:id/edit">{(p) => <EditSongPage key={p.id} id={p.id} />}</Route>
      <Route path="/songs/:id">{(p) => <SongPage key={p.id} id={p.id} />}</Route>
      <Route path="/setlists"><Setlists /></Route>
      <Route path="/setlists/:id">{(p) => <SetlistPage key={p.id} id={p.id} />}</Route>
      <Route><main className="page"><h1>Page not found</h1><Link href="/">Go to your songs</Link></main></Route>
    </Switch>
    {me && ready && !inRoom && !signingIn && <Tutorial user={me.id} />}
  </>;
}
// Lets the app itself open without a connection. Browsers allow this only on https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
createRoot(document.getElementById('root')!).render(<StrictMode><DisplayProvider><ToastProvider><App /></ToastProvider></DisplayProvider></StrictMode>);
