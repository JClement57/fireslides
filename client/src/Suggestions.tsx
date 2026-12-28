import { useState } from 'react';
import type { LibrarySong, Suggestion } from '../../shared/room.ts';
import { plainTitle, sameTitle } from '../../shared/suggest.ts';
import { Dialog, useToast } from './ui.tsx';

type Act = (type: string, a?: object) => Promise<any>;

const Icon = ({ children }: { children: React.ReactNode }) => <span className="role-icon"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg></span>;
export const Microphone = () => <Icon><rect x="9" y="2.5" width="6" height="11.5" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7" /></Icon>;
export const Guitar = () => <Icon><path d="M13.2 7.9c-1.6-1.2-3.8-1-5 .4-.8.9-.8 1.8-1.7 2.5-.8.6-1.9.5-2.9 1.4-2 1.9-1.8 5 .4 7.2s5.3 2.4 7.2.4c.9-1 .8-2.1 1.4-2.9.7-.9 1.6-.9 2.5-1.7 1.4-1.2 1.6-3.4.4-5z" /><circle cx="10.3" cy="13.7" r="1.7" /><path d="M14.3 9.7 19 5M6.3 16l1.7 1.7M17.7 3.7l2.6 2.6 1.2-1.2-2.6-2.6z" /></Icon>;

const names = (by: string[]) => by.length < 4 ? by.join(by.length === 2 ? ' and ' : ', ').replace(/, ([^,]*)$/, ' and $1') : `${by.slice(0, 2).join(', ')} and ${by.length - 2} others`;
/** Who wants a song: a circle for each person, and a count once there are several. */
export const Fans = ({ by }: { by: string[] }) => <span className="fans" title={by.join(', ')}>
  <span className="faces" aria-hidden="true">{by.slice(0, 4).map((n, i) => <i key={i}>{[...n][0].toUpperCase()}</i>)}</span>
  {by.length > 1 && <b>×{by.length}</b>}
  <span className="fan-names">Suggested by {names(by)}</span></span>;

/** What a singer sees: name a song, or add their voice to one. */
export function Suggest({ act, suggestions, onClose }: { act: Act; suggestions: Suggestion[]; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(''), [artist, setArtist] = useState(''), [busy, setBusy] = useState(false);
  const same = title.trim() ? suggestions.find((s) => sameTitle(s.title, title)) : undefined;
  return <Dialog title="Suggest a song" onClose={onClose}><div className="stack">
    <form className="stack" onSubmit={(e) => {
      e.preventDefault(); if (!title.trim() || busy) return;
      setBusy(true);
      act('suggest', { title, artist }).then(() => { toast(`Suggested “${title.trim()}”`); setTitle(''); setArtist(''); }, () => {}).finally(() => setBusy(false));
    }}>
      <label>Song<input autoFocus required maxLength={120} autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Artist (optional)<input maxLength={120} autoComplete="off" value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
      {same && !same.mine && <p className="muted">{names(same.by)} already suggested this. Your name will be added.</p>}
      <button className="primary" disabled={busy || !title.trim()}>Suggest</button>
    </form>
    {suggestions.length > 0 && <><h3>Suggested so far</h3><ul className="wishes">{suggestions.map((s) => <li key={s.id} className={'wish' + (s.by.length > 1 ? ' popular' : '')}>
      <div className="row"><span className="grow"><strong>{s.title}</strong>{s.artist && <small>{s.artist}</small>}</span>
        <button aria-pressed={s.mine} aria-label={`I want ${s.title} too`} onClick={() => { act('want', { id: s.id, on: !s.mine }).catch(() => {}); }}>{s.mine ? '✓ Me too' : 'Me too'}</button></div>
      <Fans by={s.by} /></li>)}</ul></>}
    <p className="muted">The musicians see these first when they add a song.</p>
  </div></Dialog>;
}

export const matching = (s: Suggestion, songs: LibrarySong[]) => songs.filter((x) => sameTitle(x.title, s.title));
/** What a musician sees above the libraries when adding a song. */
export function Wishes({ suggestions, songs, q, canDismiss, signedIn, act, onPick, onPaste }: {
  suggestions: Suggestion[]; songs: LibrarySong[]; q: string; canDismiss: boolean; signedIn: boolean; act: Act;
  onPick: (s: LibrarySong, w: Suggestion) => void; onPaste: (w: Suggestion) => void;
}) {
  const wanted = q.trim() ? suggestions.filter((s) => plainTitle(s.title).includes(plainTitle(q))) : suggestions;
  if (!wanted.length) return null;
  return <section className="stack tight" aria-label="Suggested by singers"><h3>Suggested by singers</h3>
    <ul className="wishes">{wanted.map((w) => {
      const found = matching(w, songs);
      return <li key={w.id} className={'wish' + (w.by.length > 1 ? ' popular' : '')}>
        <div className="row"><span className="grow"><strong>{w.title}</strong>{w.artist && <small>{w.artist}</small>}</span>
          {canDismiss && <button className="quiet small" aria-label={`Dismiss ${w.title}`} onClick={() => { act('dismiss', { id: w.id }).catch(() => {}); }}>Dismiss</button>}</div>
        <Fans by={w.by} />
        {found.map((s) => <button key={s.id} className="wish-song" onClick={() => onPick(s, w)}><span className="grow">Add from {s.owner}’s library{s.artist && <small>{s.artist}</small>}</span>{s.key && <span className="key">{s.key}</span>}</button>)}
        {!found.length && <div className="row"><small className="grow">Not in anyone’s library here</small>{signedIn && <button className="small" aria-label={`Paste ${w.title}`} onClick={() => onPaste(w)}>Paste it</button>}</div>}
      </li>;
    })}</ul></section>;
}
