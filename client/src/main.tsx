import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, Route, Switch, useLocation, useRoute } from 'wouter';
import { api } from './api.ts';
import { EditSongPage, JoinForm, Library, Loading, Login, NewSongPage, SetlistPage, Setlists, SongPage, useStartRoom, Welcome, type Me } from './pages.tsx';
import { RoomPage } from './RoomPage.tsx';
import { Dialog, DisplayControls, DisplayProvider, ToastProvider } from './ui.tsx';
import './style.css';

function Nav({ me, refresh }: { me: NonNullable<Me>; refresh: () => Promise<void> }) {
  const [, go] = useLocation();
  const [open, setOpen] = useState(false);
  const start = useStartRoom();
  return <nav className="nav row"><Link href="/" className="brand">Fireslides</Link><Link href="/">Songs</Link><Link href="/setlists">Setlists</Link><span className="grow" />
    <button onClick={() => setOpen(true)}>Menu</button>
    {open && <Dialog title={me.name} onClose={() => setOpen(false)}><div className="stack">
      <button className="primary" onClick={() => { setOpen(false); start(); }}>Open an empty room</button><JoinForm /><DisplayControls />
      <button onClick={async () => { await api('POST', '/logout'); setOpen(false); await refresh(); go('/'); }}>Sign out</button></div></Dialog>}
  </nav>;
}

function App() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [error, setError] = useState('');
  const [inRoom] = useRoute('/room/:code');
  const refresh = useCallback(() => api<Me>('GET', '/me').then(setMe, (e) => setError(e.message)), []);
  useEffect(() => { refresh(); }, []);
  if (me === undefined) return <Loading error={error} />;
  return <>
    {me && !inRoom && <Nav me={me} refresh={refresh} />}
    <Switch>
      <Route path="/room/:code">{(p) => <RoomPage key={p.code} code={p.code} me={me} />}</Route>
      <Route path="/login"><Login onDone={refresh} /></Route>
      {!me && <Route><Welcome /></Route>}
      <Route path="/"><Library /></Route>
      <Route path="/songs/new"><NewSongPage /></Route>
      <Route path="/songs/:id/edit">{(p) => <EditSongPage key={p.id} id={p.id} />}</Route>
      <Route path="/songs/:id">{(p) => <SongPage key={p.id} id={p.id} />}</Route>
      <Route path="/setlists"><Setlists /></Route>
      <Route path="/setlists/:id">{(p) => <SetlistPage key={p.id} id={p.id} />}</Route>
      <Route><main className="page"><h1>Page not found</h1><Link href="/">Go to your songs</Link></main></Route>
    </Switch>
  </>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><DisplayProvider><ToastProvider><App /></ToastProvider></DisplayProvider></StrictMode>);
