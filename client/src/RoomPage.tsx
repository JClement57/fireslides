import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Link, useLocation } from 'wouter';
import { isMinorKey, type Notation } from '../../shared/music.ts';
import type { EntrySong, LibrarySong, QueueEntry, Role, RoomInfo, Suggestion } from '../../shared/room.ts';
import { allSymbols, type Setlist, type Song } from '../../shared/sheet.ts';
import { api, HttpError } from './api.ts';
import { JoinForm, Loading, SongName, type Me } from './pages.tsx';
import { sync } from './library.ts';
import { FullLogo } from './Logo.tsx';
import { NewSong } from './SongEditor.tsx';
import { Guitar, matching, Microphone, Suggest, Wishes } from './Suggestions.tsx';
import { Tutorial, tutorialInvited } from './Tutorial.tsx';
import { CapoNote, CapoSelect, SongSheet, useCapo } from './SongSheet.tsx';
import { Choice, Dialog, DisplayControls, Gear, KeySelect, KeyStepper, modeOf, useDisplay, useLoad, useToast } from './ui.tsx';
import { savedToken, useRoom, useWakeLock, type JoinAs } from './useRoom.ts';

export function RoomPage({ code: raw, me }: { code: string; me: Me }) {
  const code = raw.toUpperCase();
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [problem, setProblem] = useState('');
  const [as, setAs] = useState<JoinAs | null>(null);
  useEffect(() => {
    api<RoomInfo>('GET', '/rooms/' + encodeURIComponent(code)).then((i) => {
      setInfo(i);
      if (i.status === 'open' && (i.isHost || savedToken(code))) setAs({ name: me?.name ?? '', role: 'musician' });
    }, (e: HttpError) => setProblem(e.message));
  }, [code]);
  if (problem) return <main className="page narrow stack"><h1>Can’t open this room</h1><p>{problem}</p><JoinForm /></main>;
  if (!info) return <Loading />;
  if (info.status === 'ended') return <Ended info={info} />;
  if (!as) return <Join info={info} me={me} onJoin={setAs} />;
  return <Live info={info} as={as} account={me?.id ?? null} />;
}

function Ended({ info }: { info: RoomInfo }) {
  const toast = useToast();
  const [, go] = useLocation();
  const [busy, setBusy] = useState(false);
  return <main className="page narrow stack"><h1>This room has ended</h1><p>“{info.name}” with {info.host} is over, so its code no longer works.</p>
    {info.isHost ? <><p>You can keep tonight’s songs as a setlist. Songs from other people’s libraries will be copied into yours.</p>
      <button className="primary" disabled={busy} onClick={() => { setBusy(true); api<Setlist>('POST', `/rooms/${info.code}/setlist`).then(async (l) => { await sync(); toast('Saved as a setlist'); go(`/setlists/${l.uid}`); }, (e) => { toast(e.message); setBusy(false); }); }}>Save as a setlist</button></>
      : <p>Ask the host for a new code if you’re still singing.</p>}
    <Link href="/">Go to the home page</Link></main>;
}

function Join({ info, me, onJoin }: { info: RoomInfo; me: Me; onJoin: (a: JoinAs) => void }) {
  const [name, setName] = useState(me?.name ?? '');
  const [error, setError] = useState('');
  const join = (role: Role) => { if (name.trim()) onJoin({ name: name.trim(), role }); else { setError('Enter your name first.'); document.getElementById('join-name')?.focus(); } };
  return <main className="page narrow stack"><FullLogo /><p className="muted">You’re joining</p><h1>{info.name}</h1><p>Led by {info.host}</p>
    <label>Your name<input id="join-name" autoComplete="given-name" maxLength={40} value={name} onChange={(e) => { setName(e.target.value); setError(''); }} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="roles"><button className="role" onClick={() => join('singer')}><Microphone /><span><strong>Singer</strong><small>See the words and suggest songs</small></span></button>
      <button className="role" onClick={() => join('musician')}><Guitar /><span><strong>Musician</strong><small>See chords and words, and add songs</small></span></button></div>
    {me ? <p className="muted">If you join as a musician, the host and other musicians can see and add songs from your library while you’re in this room.</p>
      : <p className="muted">Playing tonight? <Link href={`/login?next=/room/${info.code}`}>Sign in</Link> to add songs from your own library too.</p>}
  </main>;
}

type Act = (type: string, a?: object) => Promise<any>;
function Live({ info, as, account }: { info: RoomInfo; as: JoinAs; account: number | null }) {
  const toast = useToast();
  const [, go] = useLocation();
  const { state, songs, online, closed, act: rawAct } = useRoom(info.code, as, toast);
  const [viewing, setViewing] = useState<string | null>(null);
  const [panel, setPanel] = useState<'queue' | 'add' | 'suggest' | 'people' | 'invite' | 'display' | null>(null);
  const [display, setDisplay] = useDisplay();
  useWakeLock(!closed);
  const host = info.isHost ? account : null;
  useEffect(() => { if (panel === 'invite' && host) tutorialInvited(host); }, [panel, host]);
  const act: Act = (t, a) => rawAct(t, a).catch((e) => { toast(e.message); throw e; });
  const run = (t: string, a?: object) => { act(t, a).catch(() => {}); };

  const queue = state?.queue ?? [];
  const shownId = viewing && queue.some((q) => q.id === viewing) ? viewing : state?.currentId ?? null;
  const [capo, setCapo] = useCapo(shownId ?? '');
  useEffect(() => { window.scrollTo(0, 0); }, [shownId]);
  // Catching up with the current song, by any route, means following again.
  useEffect(() => { if (viewing && viewing === state?.currentId) setViewing(null); }, [viewing, state?.currentId]);

  if (closed === 'ended') return <Ended info={info} />;
  if (closed) return <main className="page narrow stack"><h1>{closed === 'removed' ? 'You’ve been removed from this room' : 'This room is not available'}</h1><Link href="/">Go to the home page</Link></main>;
  if (!state) return <Loading />;

  const { me, canLead } = state;
  const musician = me.role === 'musician', canAdd = musician || me.isHost;
  const at = queue.findIndex((q) => q.id === shownId), entry = queue[at] as QueueEntry | undefined, song = entry && songs[entry.id];
  const cur = queue.findIndex((q) => q.id === state.currentId);
  const lead = (i: number) => { const e = queue[i]; if (e) act('current', { id: e.id }).then(() => setViewing(null), () => {}); };
  const hasChords = !!song && allSymbols(song.sheet).length > 0;
  const wanted: Notation = display.notation ?? song?.sheet.notation ?? 'letters';
  const notation: Notation = wanted === 'letters' && !entry?.key ? 'numbers' : wanted;

  return <div className="room">
    <header className="room-bar row"><button className="quiet grow room-name" onClick={() => setPanel('invite')}><strong>{state.name}</strong><small>Room {state.code}</small></button>
      <button data-tour="invite" onClick={() => setPanel('invite')}>Invite</button><button aria-label={`People, ${state.people.length}`} onClick={() => setPanel('people')}>👥 {state.people.length}</button><button aria-label="Options" onClick={() => setPanel('display')}><Gear /></button></header>
    {!online && <p className="offline" role="status">Connection lost. This song stays here while we reconnect…</p>}
    <main className="page stack">
      {!entry && <div className="stack"><h1>No songs yet</h1><p>{canAdd ? 'Add the first song to get started.' : 'The first song will appear here.'}</p>{me.isHost && <p>Show the invite code so people can join.</p>}</div>}
      {entry && <>
        <div><h1>{entry.title}</h1><p className="muted">{[entry.artist, song?.tempo && `Tempo ${song.tempo}`].filter(Boolean).join(' · ')}</p></div>
        {musician && hasChords && <div className="toolbar row wrap">
          {canLead ? <KeyStepper label="Key for everyone" value={entry.key} home={song.sourceKey ?? entry.key} mode={modeOf(song.sourceKey, song.sheet.notation)} onChange={(key) => run('key', { id: entry.id, key })} />
            : <span className="key big">{entry.key ? `Key of ${entry.key}` : 'No key set'}</span>}
          <Choice label="Notation" value={notation} options={[['letters', 'Letters'], ['numbers', 'Numbers']]}
            onChange={(n) => { if (n === 'letters' && !entry.key) toast(canLead ? 'Choose a key first to see letters.' : 'Ask the host to set a key to see letters.'); setDisplay({ notation: n }); }} />
          {notation === 'letters' && entry.key && <CapoSelect value={capo} showKey={entry.key} onChange={setCapo} />}
        </div>}
        {musician && notation === 'letters' && capo > 0 && entry.key && <CapoNote capo={capo} showKey={entry.key} />}
        {song?.notes && <p className="notes">{song.notes}</p>}
        {song ? <SongSheet sheet={song.sheet} sourceKey={song.sourceKey} showKey={entry.key} notation={notation} capo={capo} /> : <p className="muted">Loading…</p>}
        {song?.credits && <p className="credits">{song.credits}</p>}
        {queue[at + 1] && <p className="muted next-up">Next: {queue[at + 1].title}{musician && queue[at + 1].key ? ` in ${queue[at + 1].key}` : ''}</p>}
      </>}
    </main>
    <footer className="room-foot">
      {viewing && <div className="row away"><button className="primary grow" onClick={() => setViewing(null)}>Return to current song</button>
        {canLead && <button onClick={() => lead(at)}>Make this current</button>}</div>}
      <div className="row">
        {canLead && <button data-tour="lead" aria-label="Previous song for everyone" disabled={cur <= 0} onClick={() => lead(cur - 1)}>◀ Prev</button>}
        <button className="grow" onClick={() => setPanel('queue')}>Songs {queue.length > 0 && `${at + 1}/${queue.length}`}</button>
        {canAdd && <button className="grow" onClick={() => setPanel('add')}>Add song{state.suggestions.length > 0 && <span className="count" aria-label={`, ${state.suggestions.length} suggested`}>{state.suggestions.length}</span>}</button>}
        {!canAdd && <button className="grow" onClick={() => setPanel('suggest')}>Suggest a song</button>}
        {canLead && <button data-tour="lead" aria-label="Next song for everyone" disabled={cur < 0 || cur >= queue.length - 1} onClick={() => lead(cur + 1)}>Next ▶</button>}
      </div>
    </footer>
    {host && <Tutorial user={host} hosting />}

    {panel === 'queue' && <Dialog title="Songs" onClose={() => setPanel(null)}>
      <ol className="list numbered">{queue.map((q, i) => <li key={q.id} aria-current={q.id === state.currentId || undefined}>
        <button className="list-button" onClick={() => { setViewing(q.id === state.currentId ? null : q.id); setPanel(null); }}><SongName s={q} extra={q.id === state.currentId ? 'Current song' : musician ? `Added by ${q.addedBy}` : ''} /></button>
        <div className="row wrap small-buttons">
          {canLead && q.id !== state.currentId && <button onClick={() => { lead(i); setPanel(null); }}>Make current</button>}
          {canLead && <><button aria-label={`Move ${q.title} up`} disabled={i === 0} onClick={() => run('move', { id: q.id, to: i - 1 })}>↑</button><button aria-label={`Move ${q.title} down`} disabled={i === queue.length - 1} onClick={() => run('move', { id: q.id, to: i + 1 })}>↓</button></>}
          {(me.isHost || (musician && q.mine)) && <button aria-label={`Remove ${q.title}`} onClick={() => run('remove', { id: q.id })}>Remove</button>}
          {state.signedIn && !(me.isHost && q.addedBy === me.name) && <button aria-label={`Save ${q.title} to my library`} onClick={() => act('copy', { id: q.id }).then(() => { void sync(); toast('Saved to your library'); }, () => {})}>Save a copy</button>}
        </div></li>)}</ol>
      {!queue.length && <p className="muted">Nothing here yet.</p>}
    </Dialog>}
    {panel === 'add' && <AddSong act={act} signedIn={state.signedIn} suggestions={state.suggestions} canDismiss={canLead} onClose={() => setPanel(null)} />}
    {panel === 'suggest' && !canAdd && <Suggest act={act} suggestions={state.suggestions} onClose={() => setPanel(null)} />}
    {panel === 'invite' && <Invite info={info} onClose={() => setPanel(null)} />}
    {panel === 'display' && <Dialog title="Options" onClose={() => setPanel(null)}><div className="stack">
      <div className="setting"><span>I’m a</span><Choice label="Role" value={me.role} options={[['singer', 'Singer'], ['musician', 'Musician']]} onChange={(role) => run('role', { role })} /></div>
      <DisplayControls /><p className="muted">These only change your own screen.</p>
      {state.signedIn && !me.isHost && <p className="muted">{musician ? 'While you’re here as a musician, others can add songs from your library.' : 'Switching to musician lets others add songs from your library.'}</p>}
      <button onClick={() => go('/')}>Leave room</button></div></Dialog>}
    {panel === 'people' && <Dialog title="In the room" onClose={() => setPanel(null)}>
      <ul className="list">{state.people.map((p) => <li key={p.id} className="row wrap"><span className="grow"><strong>{p.name}</strong>{p.id === me.id && ' (you)'} <small>{[p.isHost ? 'Host' : p.coLeader ? 'Co-leader' : '', p.role === 'musician' ? 'Musician' : 'Singer', p.sharing ? 'Sharing library' : ''].filter(Boolean).join(' · ')}</small></span>
        {me.isHost && !p.isHost && p.role === 'musician' && <button onClick={() => run('coLeader', { id: p.id, on: !p.coLeader })}>{p.coLeader ? 'Stop co-leading' : 'Make co-leader'}</button>}
        {me.isHost && !p.isHost && <button aria-label={`Remove ${p.name}`} onClick={() => confirm(`Remove ${p.name} from the room?`) && run('kick', { id: p.id })}>Remove</button>}</li>)}</ul>
      {me.isHost && <button className="danger" onClick={() => confirm('End the room for everyone? You can save the songs as a setlist afterwards.') && run('end')}>End room</button>}
    </Dialog>}
  </div>;
}

function Invite({ info, onClose }: { info: RoomInfo; onClose: () => void }) {
  const toast = useToast();
  const [img, setImg] = useState('');
  useEffect(() => { QRCode.toDataURL(info.joinUrl, { width: 800, margin: 2 }).then(setImg); }, [info.joinUrl]);
  return <Dialog title="Scan to join" onClose={onClose}><div className="invite">
    {img && <img src={img} alt={`QR code for ${info.joinUrl}`} />}
    <p>Or enter this code:</p><p className="code">{info.code}</p><p className="link">{info.joinUrl}</p>
    {LOCAL.test(info.joinUrl) && <p className="muted">This code only works for people on the same Wi-Fi as you.</p>}
    {navigator.clipboard && <button onClick={() => navigator.clipboard.writeText(info.joinUrl).then(() => toast('Link copied'), () => toast('Could not copy the link'))}>Copy link</button>}
  </div></Dialog>;
}

const LOCAL = /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

function AddSong({ act, signedIn, suggestions, canDismiss, onClose }: { act: Act; signedIn: boolean; suggestions: Suggestion[]; canDismiss: boolean; onClose: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<LibrarySong | null>(null);
  const [preview, setPreview] = useState<EntrySong | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [wish, setWish] = useState<Suggestion | null>(null); // the suggestion being answered
  const all = useLoad(() => act('library', { q: '' }) as Promise<LibrarySong[]>, []);
  const search = useLoad(() => q ? act('library', { q }) as Promise<LibrarySong[]> : Promise.resolve(null), [q]);
  const data = q ? search.data : all.data, error = search.error || all.error;
  const reload = () => { all.reload(); search.reload(); };
  // Songs already offered under a suggestion are not listed twice.
  const rest = useMemo(() => { const shown = new Set(suggestions.flatMap((s) => matching(s, all.data ?? []).map((x) => x.id))); return q ? data : data?.filter((s) => !shown.has(s.id)); }, [data, all.data, suggestions, q]);
  const owners = useMemo(() => new Set(data?.map((s) => s.ownerId)).size, [data]);
  const choose = (s: LibrarySong, w: Suggestion | null = null) => {
    setWish(w); setPick(s); setKey(s.key); setPreview(null);
    act('preview', { songId: s.id, ownerId: s.ownerId }).then(setPreview, () => { setPick(null); reload(); });
  };
  const add = (next: boolean) => act('add', { songId: pick!.id, ownerId: pick!.ownerId, key, next, suggestion: wish?.id }).then(() => { toast(`Added “${pick!.title}”`); onClose(); }, () => {});

  if (pasting) return <Dialog wide title={wish ? `Paste “${wish.title}”` : 'Add a new song'} onClose={() => { if (confirm('Close without saving this song?')) setPasting(false); }}>
    <NewSong onCancel={() => setPasting(false)} many={{ each: (s) => api('POST', '/songs', s), done: (n) => { void sync(); setPasting(false); reload(); toast(`${n} song${n === 1 ? '' : 's'} saved to your library`); } }} onSave={async (s) => {
      const saved = await api<Song>('POST', '/songs', s);
      void sync();
      const list = await act('library', { q: saved.title }) as LibrarySong[];
      const mine = list.find((x) => x.id === saved.id);
      setPasting(false); reload();
      toast('Saved to your library');
      if (mine) choose(mine, wish);
    }} /></Dialog>;
  if (pick) return <Dialog title={pick.title} onClose={onClose}><div className="stack">
    <p className="muted">{[pick.artist, `From ${pick.owner}’s library`].filter(Boolean).join(' · ')}</p>
    <div className="setting"><span>Key</span><KeySelect value={key} home={preview?.sourceKey} mode={!pick.key ? 'both' : isMinorKey(pick.key) ? 'minor' : 'major'} onChange={setKey} /></div>
    <div className="row wrap"><button className="primary" onClick={() => add(true)}>Play next</button><button className="primary" onClick={() => add(false)}>Add to end</button><button className="quiet" onClick={() => setPick(null)}>Back</button></div>
    {preview && <div className="preview"><SongSheet sheet={preview.sheet} sourceKey={preview.sourceKey} showKey={key} notation={key ? preview.sheet.notation : 'numbers'} /></div>}
  </div></Dialog>;
  return <Dialog title="Add a song" onClose={onClose}><div className="stack">
    <input type="search" autoFocus aria-label="Search everyone’s songs" placeholder="Search everyone’s songs" value={q} onChange={(e) => setQ(e.target.value)} />
    {signedIn && <button onClick={() => { setWish(null); setPasting(true); }}>Paste or import a song</button>}
    {error && <p className="error" role="alert">{error}</p>}
    {all.data && <Wishes suggestions={suggestions} songs={all.data} q={q} canDismiss={canDismiss} signedIn={signedIn} act={act} onPick={choose} onPaste={(w) => { setWish(w); setPasting(true); }} />}
    {suggestions.length > 0 && !q && !!rest?.length && <h3>All songs</h3>}
    {data && owners > 1 && <p className="muted">Songs from {owners} libraries</p>}
    <ul className="list">{rest?.map((s) => <li key={s.id}><button className="list-button" onClick={() => choose(s, suggestions.find((w) => matching(w, [s]).length) ?? null)}><SongName s={s} extra={`${s.owner}’s library`} /></button></li>)}</ul>
    {data && !data.length && <p className="muted">{q ? 'No songs match.' : 'No libraries are available. Songs appear here when the host or a signed-in musician is in the room.'}</p>}
  </div></Dialog>;
}
