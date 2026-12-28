import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation } from 'wouter';
import * as library from './library.ts';
import { useLibrary } from './library.ts';
import { cardFor, type Stage } from './tutorialSteps.ts';
import { useToast, writeStore } from './ui.tsx';

/** `songs` is how many songs there were at the start, so that a new one can be noticed. */
type Progress = { stage: Stage | 'done'; songs: number };

// Each account's progress on this device. The copy in memory is for browsers that block storage.
const known = new Map<number, Progress | null>();
const listeners = new Set<() => void>();
const storeKey = (user: number) => 'tutorial-' + user;
function progress(user: number): Progress | null {
  if (!known.has(user)) {
    let p: Progress | null = null;
    try { p = JSON.parse(localStorage.getItem(storeKey(user)) ?? 'null'); } catch { /* storage unavailable */ }
    known.set(user, p);
  }
  return known.get(user)!;
}
function setProgress(user: number, p: Progress) {
  known.set(user, p);
  writeStore(storeKey(user), p);
  for (const l of listeners) l();
}
const move = (user: number, stage: Progress['stage']) => setProgress(user, { songs: 0, ...progress(user), stage });
const useProgress = (user: number) => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => progress(user));

export const startTutorial = (user: number) => setProgress(user, { stage: 'song', songs: library.songs().length });
/** The host has opened the invite code. */
export const tutorialInvited = (user: number) => { if (progress(user)?.stage === 'room') move(user, 'lead'); };
export const useAddingFirstSong = (user: number) => useProgress(user)?.stage === 'song';

const NEXT: Record<Stage, Stage | 'done'> = { song: 'setlist', setlist: 'room', room: 'lead', lead: 'done' };

/** Shown over the real app. Each step moves on when the person does it, or with Next. */
export function Tutorial({ user, hosting = false }: { user: number; hosting?: boolean }) {
  const [path] = useLocation();
  const toast = useToast();
  const { state } = useLibrary();
  const now = useProgress(user);
  const stage = now?.stage;
  const songs = library.songs().length, synced = library.isSynced();
  const list = /^\/setlists\/(.+)$/.exec(path)?.[1];
  const filled = !!list && !!library.setlist(list)?.items.length;

  useEffect(() => {
    if (!stage) {
      // Wait for the server, so that someone with songs is not taken for a newcomer on their second device.
      if (!hosting && synced) { if (songs || library.setlists().length) move(user, 'done'); else startTutorial(user); }
    } else if (hosting) return;
    else if (stage === 'song' && songs > now.songs) move(user, 'setlist');
    else if (stage === 'setlist' && filled) move(user, 'room');
    else if (stage === 'lead') move(user, 'done'); // they have left the room
  }, [user, stage, hosting, synced, songs, filled]);

  const card = stage && stage !== 'done' ? cardFor(stage, { path, hosting, offline: state === 'offline' || state === 'signedOut' }) : null;
  const box = useRef<HTMLElement>(null);
  const shown = !!card;
  // Tells the page how much room to leave, so the card never covers a button.
  useEffect(() => {
    const root = document.documentElement;
    if (!shown) return;
    const watch = new ResizeObserver(() => root.style.setProperty('--tour', box.current!.offsetHeight + 'px'));
    watch.observe(box.current!);
    return () => { watch.disconnect(); root.style.removeProperty('--tour'); };
  }, [shown]);

  if (!card || !stage || stage === 'done') return null;
  return <aside ref={box} className="tour" aria-label="Tutorial">
    {card.target && <style>{`[data-tour~="${card.target}"] { outline: 3px solid var(--accent); outline-offset: 3px; border-radius: 8px; animation: tour 1.6s ease-in-out infinite; }`}</style>}
    <div className="tour-body">
      <div role="status"><small>Step {card.step} of 3</small><h2>{card.title}</h2><p>{card.text}</p></div>
      <div className="row">{!card.last && <button className="quiet" onClick={() => { move(user, 'done'); toast('You can replay the tutorial from the Menu.'); }}>Skip tutorial</button>}<span className="grow" />
        <button className={stage === 'lead' ? 'primary' : ''} onClick={() => move(user, card.last ? 'done' : NEXT[stage])}>{card.last ? 'Finish' : 'Next'}</button></div>
    </div>
  </aside>;
}
