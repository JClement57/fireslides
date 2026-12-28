import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { chordForSheet, isMinorKey, type Context, type Notation } from '../../shared/music.ts';
import { parseSheet, type Flag } from '../../shared/parse.ts';
import {
  allSymbols, emptyLine, headingToLine, insertChord, lineToHeading, placeChord, retext, setKind,
  type Line, type LineKind, type Section, type Sheet, type SongData,
} from '../../shared/sheet.ts';
import { sameTitle } from '../../shared/suggest.ts';
import { ACCEPT, MAX_FILES, readSongs, titleFromName } from './importFiles.ts';
import * as library from './library.ts';
import { ChordLabel, lineWords } from './SongSheet.tsx';
import { Choice, KeySelect } from './ui.tsx';

type Selection = { si: number; li: number } & ({ mode: 'chord'; ci: number } | { mode: 'add'; at: number } | { mode: 'line' });
type Drag = { si: number; li: number; ci: number; x: number; y: number; at: number | null };

const EXAMPLE = `[Verse 1]
G       G7         C         G
Amazing grace, how sweet the sound`;

type NewSongProps = {
  onSave: (s: SongData) => Promise<void>; onCancel: () => void;
  /** A song to offer someone who has nothing to paste yet. */
  example?: string;
  /** Saving several imported songs at once: `each` for every song, then `done` with how many there were. */
  many: { each: (s: SongData) => Promise<unknown>; done: (n: number) => void };
};
type Draft = { song: SongData; flags: Flag[] };
type Imported = Draft & { id: number; file: string; chosen: boolean };

/** Paste a chord sheet or choose files, check the result, save it. */
export function NewSong({ onSave, onCancel, many, example }: NewSongProps) {
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [batch, setBatch] = useState<{ songs: Imported[]; failed: { file: string; why: string }[] } | null>(null);
  const [reading, setReading] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const open = async (files: File[]) => {
    if (!files.length) return;
    const songs: Imported[] = [], failed: { file: string; why: string }[] = files.slice(MAX_FILES).map((f) => ({ file: f.name, why: `Only ${MAX_FILES} files can be imported at a time.` }));
    for (const [i, f] of files.slice(0, MAX_FILES).entries()) {
      setReading(files.length > 1 ? `Reading file ${i + 1} of ${files.length}…` : 'Reading the file…');
      try {
        const texts = await readSongs(f);
        for (const t of texts) {
          const d = fromText(t);
          d.song.title ||= titleFromName(f.name) + (texts.length > 1 ? ` ${texts.indexOf(t) + 1}` : '');
          songs.push({ ...d, id: songs.length, file: f.name, chosen: !alreadyHave(d.song) });
        }
      } catch (e) { failed.push({ file: f.name, why: (e as Error).message || 'This file can’t be read.' }); }
    }
    setReading('');
    if (songs.length === 1 && !failed.length && !alreadyHave(songs[0].song)) setDraft(songs[0]); else setBatch({ songs, failed });
  };

  if (draft) return <SongEditor initial={draft.song} flags={draft.flags} onSave={onSave} onCancel={onCancel} onRepaste={() => { setText(draft.song.original); setDraft(null); }} isNew />;
  if (batch) return <Batch {...batch} many={many} onBack={() => setBatch(null)} />;
  return <div className="stack">
    <div className="import"><button disabled={!!reading} onClick={() => input.current!.click()}>Import file(s)</button>
      <small className="muted" role="status">{reading || 'Text, ChordPro (including SongSelect), Word, rich text or PDF. You can choose several.'}</small>
      <input ref={input} type="file" multiple hidden accept={ACCEPT} aria-label="Import files" onChange={(e) => { const files = [...e.target.files ?? []]; e.target.value = ''; void open(files); }} /></div>
    <label htmlFor="paste">Or paste a chord sheet or lyrics. Letter chords and Nashville numbers both work, above the words or inline like [G].</label>
    <textarea id="paste" className="paste" autoFocus spellCheck={false} value={text} placeholder={EXAMPLE} onChange={(e) => setText(e.target.value)} />
    <div className="row">
      <button className="primary" data-tour={text.trim() || !example ? 'new-song' : undefined} disabled={!text.trim()} onClick={() => setDraft(fromText(text))}>Check it</button>
      {example && !text.trim() && <button data-tour="new-song" onClick={() => setText(example)}>Use an example</button>}
      <button className="quiet" onClick={onCancel}>Cancel</button>
    </div>
  </div>;
}

const alreadyHave = (s: SongData) => library.songs().some((x) => sameTitle(x.title, s.title));

/** Several imported songs, to look over and save together. */
function Batch({ songs: first, failed, many, onBack }: { songs: Imported[]; failed: { file: string; why: string }[]; many: NewSongProps['many']; onBack: () => void }) {
  const [songs, setSongs] = useState(first);
  const [open, setOpen] = useState<number | null>(null);
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const saved = useRef(0);
  const change = (id: number, p: Partial<Imported>) => setSongs((all) => all.map((s) => s.id === id ? { ...s, ...p } : s));
  const chosen = songs.filter((s) => s.chosen);
  const editing = songs.find((s) => s.id === open);
  if (editing) return <SongEditor key={editing.id} initial={editing.song} flags={editing.flags} saveLabel="Done" onCancel={() => setOpen(null)}
    onSave={async (song) => { change(editing.id, { song, flags: [], chosen: true }); setOpen(null); }} />;
  const save = async () => {
    setSaving(true); setError('');
    // Each one leaves the list as it is saved, so trying again after a problem adds nothing twice.
    try { for (const s of chosen) { await many.each(s.song); saved.current++; setSongs((all) => all.filter((x) => x !== s)); } } catch (e) { setError((e as Error).message); setSaving(false); return; }
    many.done(saved.current);
  };
  return <div className="stack">
    {songs.length > 0 && <><p>Untick any you don’t want, and open a song to check it.</p>
      <ul className="list">{songs.map((s) => {
        const have = alreadyHave(s.song), twin = songs.some((x) => x !== s && sameTitle(x.song.title, s.song.title));
        const chords = allSymbols(s.song.sheet).length;
        return <li key={s.id} className="row"><label className="row grow pick"><input type="checkbox" checked={s.chosen} disabled={saving} onChange={(e) => change(s.id, { chosen: e.target.checked })} />
          <span className="grow"><strong>{s.song.title}</strong><small>{[s.song.artist, chords ? (s.song.key ? `Key of ${s.song.key}` : 'Chords, no key') : 'Words only', s.file].filter(Boolean).join(' · ')}</small>
            {have ? <small className="error">Already in your library</small> : twin && <small className="error">Another file here has the same title</small>}
            {s.flags.length > 0 && <small className="error">{s.flags.length} thing{s.flags.length > 1 ? 's' : ''} worth checking</small>}</span></label>
          <button disabled={saving} aria-label={`Check ${s.song.title}`} onClick={() => setOpen(s.id)}>Check</button></li>;
      })}</ul></>}
    {failed.length > 0 && <div className="flags" role="alert"><strong>{failed.length === 1 ? 'One file couldn’t be imported' : `${failed.length} files couldn’t be imported`}</strong><ul>{failed.map((f, i) => <li key={i}><code>{f.file}</code> {f.why}</li>)}</ul></div>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row">{songs.length > 0 && <button className="primary" disabled={saving || !chosen.length} onClick={save}>{saving ? 'Saving…' : `Save ${chosen.length} song${chosen.length === 1 ? '' : 's'}`}</button>}
      <button className="quiet" disabled={saving} onClick={() => { if (!songs.length || confirm('Go back without saving these songs?')) onBack(); }}>Back</button></div>
  </div>;
}

function fromText(text: string, notation?: Notation): { song: SongData; flags: Flag[] } {
  const p = parseSheet(text, notation);
  return { flags: p.flags, song: { title: p.title, artist: p.artist, key: p.key, playKey: null, playNotation: null, tempo: p.tempo, notes: p.notes, credits: p.credits, sheet: p.sheet, original: text } };
}

/** Undo history. Consecutive changes with the same tag (such as typing) count as one step. */
function useHistory(initial: SongData) {
  const [h, set] = useState({ past: [] as SongData[], now: initial, future: [] as SongData[], tag: '' });
  return {
    song: h.now, canUndo: h.past.length > 0, canRedo: h.future.length > 0,
    change: (fn: (s: SongData) => SongData, tag = '') => set((x) => {
      const now = fn(x.now);
      if (now === x.now) return x;
      return { past: tag && tag === x.tag ? x.past : [...x.past.slice(-199), x.now], now, future: [], tag };
    }),
    undo: () => set((x) => x.past.length ? { past: x.past.slice(0, -1), now: x.past.at(-1)!, future: [x.now, ...x.future], tag: '' } : x),
    redo: () => set((x) => x.future.length ? { past: [...x.past, x.now], now: x.future[0], future: x.future.slice(1), tag: '' } : x),
  };
}

type EditorProps = { initial: SongData; flags?: Flag[]; isNew?: boolean; saveLabel?: string; onSave: (s: SongData) => Promise<void>; onCancel: () => void; onRepaste?: () => void };
export function SongEditor({ initial, flags: firstFlags = [], isNew, saveLabel = 'Save song', onSave, onCancel, onRepaste }: EditorProps) {
  const { song, change, undo, redo, canUndo, canRedo } = useHistory(initial);
  const [flags, setFlags] = useState(firstFlags);
  const [sel, setSel] = useState<Selection | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragged = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const { sheet } = song;
  const ctx: Context = { notation: sheet.notation, key: song.key };
  const hasChords = allSymbols(sheet).length > 0;

  useEffect(() => {
    if (!canUndo) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [canUndo]);

  const field = (k: 'title' | 'artist' | 'tempo' | 'notes' | 'credits') => ({
    value: song[k] ?? '', onChange: (e: { target: { value: string } }) => { const v = e.target.value; change((s) => ({ ...s, [k]: v }), k); },
  });
  const setSheet = (fn: (s: Sheet) => Sheet, tag?: string) => change((s) => ({ ...s, sheet: fn(s.sheet) }), tag);
  const setSection = (si: number, fn: (s: Section) => Section, tag?: string) =>
    setSheet((sh) => ({ ...sh, sections: sh.sections.with(si, fn(sh.sections[si])) }), tag);
  const setLine = (si: number, li: number, line: Line, tag?: string) => setSection(si, (s) => ({ ...s, lines: s.lines.with(li, line) }), tag);
  const swap = <T,>(a: T[], i: number, j: number) => a.with(i, a[j]).with(j, a[i]);

  const step = (fn: () => void) => { setSel(null); fn(); };
  const onKeys = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); step(e.shiftKey ? redo : undo); }
  };
  const reread = (notation?: Notation) => {
    const next = fromText(song.original, notation);
    setSel(null); setFlags(next.flags);
    change((s) => ({ ...s, sheet: next.song.sheet, key: next.song.key, title: s.title || next.song.title }));
  };
  const save = async () => {
    if (!song.title.trim()) { setError('Give the song a title.'); document.getElementById('song-title')?.focus(); return; }
    if (sheet.notation === 'letters' && hasChords && !song.key) { setError('Choose the key the song is written in.'); return; }
    setBusy(true); setError('');
    try { await onSave(song); } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  // ---- Dragging a chord ----
  const nearest = (d: Drag, x: number, y: number): number | null => {
    let best: number | null = null, dist = Infinity;
    for (const el of document.querySelectorAll<HTMLElement>(`[data-line="${d.si}-${d.li}"] [data-at]`)) {
      const r = el.getBoundingClientRect();
      const dy = Math.max(r.top - y - 26, y - r.bottom, 0), dx = Math.max(r.left - x, x - r.right, 0);
      const v = dx + dy * 4 + Math.abs((r.left + r.right) / 2 - x) / 1000;
      if (v < dist) { dist = v; best = Number(el.dataset.at); }
    }
    return best;
  };
  const dragHandlers = (si: number, li: number, ci: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return;
      dragged.current = false;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ si, li, ci, x: e.clientX, y: e.clientY, at: null });
    },
    onPointerMove: (e: PointerEvent) => {
      if (!drag || (drag.at === null && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6)) return;
      setDrag({ ...drag, at: nearest(drag, e.clientX, e.clientY) });
    },
    onPointerUp: () => {
      if (drag && drag.at !== null) {
        dragged.current = true; // ignore the click that may follow the drop
        setTimeout(() => { dragged.current = false; });
        const r = placeChord(sheet.sections[si].lines[li], ci, drag.at);
        setLine(si, li, r.line);
        setSel({ si, li, mode: 'chord', ci: r.index });
      }
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
  });

  const nudge = (si: number, li: number, ci: number, by: number) => {
    const line = sheet.sections[si].lines[li];
    const r = placeChord(line, ci, line.kind === 'chords' ? ci + by : line.chords[ci].at + by);
    setLine(si, li, r.line, `nudge-${si}-${li}`);
    setSel({ si, li, mode: 'chord', ci: r.index });
    requestAnimationFrame(() => {
      if (document.activeElement?.closest('.panel')) return;
      document.querySelector<HTMLElement>(`[data-line="${si}-${li}"] [data-ci="${r.index}"]`)?.focus();
    });
  };
  const removeChord = (si: number, li: number, ci: number) => {
    const line = sheet.sections[si].lines[li];
    setLine(si, li, { ...line, chords: line.chords.filter((_, i) => i !== ci).map((c, i) => (line.kind === 'chords' ? { ...c, at: i } : c)) });
    setSel(null);
  };

  const chordButton = (si: number, li: number, ci: number) => {
    const line = sheet.sections[si].lines[li];
    const on = sel?.mode === 'chord' && sel.si === si && sel.li === li && sel.ci === ci;
    return <button key={ci} type="button" className="chord" data-ci={ci} data-at={line.kind === 'chords' ? ci : undefined} aria-pressed={on}
      aria-label={`Chord ${line.chords[ci].sym}`} {...dragHandlers(si, li, ci)}
      onClick={() => { if (!dragged.current) setSel({ si, li, mode: 'chord', ci }); }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); nudge(si, li, ci, e.key === 'ArrowLeft' ? -1 : 1); }
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeChord(si, li, ci); }
      }}><ChordLabel sym={line.chords[ci].sym} from={ctx} to={ctx} /></button>;
  };

  const renderLine = (l: Line, si: number, li: number): ReactNode => {
    const target = drag && drag.si === si && drag.li === li ? drag.at : sel?.mode === 'add' && sel.si === si && sel.li === li ? sel.at : null;
    const spot = (at: number, ch: string) => <span key={at} data-at={at} className={target === at ? 'target' : ''}>{ch}</span>;
    const add = (e: { target: EventTarget }) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-at]');
      if (el && !el.closest('button.chord')) setSel({ si, li, mode: 'add', at: Number(el.dataset.at) });
    };
    let body: ReactNode;
    if (l.kind === 'note') body = <pre className="note-line">{l.text || '(empty note)'}</pre>;
    else if (l.kind === 'chords') body = <div className="line chords-only">
      {l.chords.map((_, ci) => <span key={ci} className={target === ci ? 'target' : ''}>{chordButton(si, li, ci)}</span>)}
      <span className="edge" data-at={l.chords.length} onClick={add}>+</span></div>;
    else {
      const words = lineWords(l);
      const lead = words[0]?.[0].at === -1 ? words.shift()! : [{ at: -1, text: '', chords: [] }];
      const trail = words.at(-1)?.[0].at === l.text.length ? words.pop()! : [{ at: l.text.length, text: '', chords: [] }];
      const edge = (g: typeof lead) => <span className="word"><span className="seg"><span className="over">{g[0].chords.map((ci) => chordButton(si, li, ci))}</span>
        <span data-at={g[0].at} className={'edge' + (target === g[0].at ? ' target' : '')}>+</span></span></span>;
      body = <div className="line has-chords" onClick={add}>{edge(lead)}{words.map((w, wi) => <span className="word" key={wi}>
        {w.map((g) => <span className="seg" key={g.at}><span className="over">{g.chords.map((ci) => chordButton(si, li, ci))}</span>
          <span>{[...Array(g.text.length).keys()].map((i) => spot(g.at + i, g.text[i]))}</span></span>)}
      </span>)}{edge(trail)}</div>;
    }
    const selected = sel?.si === si && sel.li === li;
    return <div key={li} className={'edit-line' + (selected ? ' selected' : '')} data-line={`${si}-${li}`}>
      <div className="row top"><div className="grow">{body}</div>
        <button type="button" className="quiet small" aria-expanded={selected && sel.mode === 'line'} aria-label={`Edit line: ${l.text || 'chords'}`}
          onClick={() => setSel(selected && sel.mode === 'line' ? null : { si, li, mode: 'line' })}>Edit</button></div>
      {selected && sel.mode !== 'line' && chordPanel(l, sel)}
      {selected && sel.mode === 'line' && linePanel(l, si, li)}
    </div>;
  };

  const chordPanel = (l: Line, s: Selection) => s.mode === 'chord' && l.chords[s.ci]
    ? <ChordPanel key={`c${s.si}-${s.li}-${s.ci}-${l.chords[s.ci].sym}`} value={l.chords[s.ci].sym} ctx={ctx}
        onSet={(sym) => { setLine(s.si, s.li, { ...l, chords: l.chords.with(s.ci, { ...l.chords[s.ci], sym }) }); setSel(null); }}
        onMove={(by) => nudge(s.si, s.li, s.ci, by)} onDelete={() => removeChord(s.si, s.li, s.ci)} onClose={() => setSel(null)} />
    : s.mode === 'add'
      ? <ChordPanel key={`a${s.si}-${s.li}-${s.at}`} value="" ctx={ctx} onClose={() => setSel(null)}
          onSet={(sym) => { setLine(s.si, s.li, insertChord(l, s.at, sym).line); setSel(null); }} />
      : null;

  const linePanel = (l: Line, si: number, li: number) => {
    const { lines } = sheet.sections[si];
    const move = (to: number) => { setSection(si, (s) => ({ ...s, lines: swap(s.lines, li, to) })); setSel({ si, li: to, mode: 'line' }); };
    return <div className="panel stack">
      {l.kind !== 'chords' && <label>Words<input value={l.text} onChange={(e) => setLine(si, li, retext(l, e.target.value), `text-${si}-${li}`)} /></label>}
      <label>This line is
        <select value={l.kind} onChange={(e) => {
          if (e.target.value === 'heading') { setSheet((s) => lineToHeading(s, si, li)); setSel(null); }
          else setLine(si, li, setKind(l, e.target.value as LineKind, sheet.notation));
        }}>
          <option value="lyric">Lyrics</option><option value="chords">Chords only</option>
          <option value="heading">Section heading</option><option value="note">Note for musicians</option>
        </select></label>
      <div className="row">
        {l.kind !== 'note' && <button type="button" onClick={() => setSel({ si, li, mode: 'add', at: l.kind === 'chords' ? l.chords.length : 0 })}>Add chord</button>}
        <button type="button" onClick={() => { setSection(si, (s) => ({ ...s, lines: s.lines.toSpliced(li + 1, 0, emptyLine()) })); setSel({ si, li: li + 1, mode: 'line' }); }}>Insert line below</button>
        <button type="button" disabled={li === 0} onClick={() => move(li - 1)}>Move up</button>
        <button type="button" disabled={li === lines.length - 1} onClick={() => move(li + 1)}>Move down</button>
        <button type="button" className="danger" onClick={() => { setSection(si, (s) => ({ ...s, lines: s.lines.toSpliced(li, 1) })); setSel(null); }}>Delete line</button>
        <button type="button" className="quiet" onClick={() => setSel(null)}>Done</button>
      </div>
    </div>;
  };

  return <div className="editor stack" onKeyDown={onKeys}>
    <div className="fields">
      <label>Title<input id="song-title" {...field('title')} maxLength={200} /></label>
      <label>Artist (optional)<input {...field('artist')} maxLength={200} /></label>
      <label>{sheet.notation === 'letters' ? 'Chords are written in' : 'Key (optional)'}
        <KeySelect value={song.key} onChange={(key) => change((s) => ({ ...s, key }))} /></label>
      <label>Tempo (optional)<input {...field('tempo')} maxLength={40} /></label>
    </div>
    <label>Notes (optional)<textarea rows={2} {...field('notes')} /></label>
    {(initial.credits || song.credits) && <label>Copyright and credits (optional)<textarea rows={2} {...field('credits')} /></label>}

    {song.original && (isNew || showOriginal) && <div className="row wrap">
      <span>Chords read as</span>
      <Choice label="Chords read as" value={sheet.notation} options={[['letters', 'Letters'], ['numbers', 'Numbers']]}
        onChange={(n) => n !== sheet.notation && reread(n)} />
    </div>}
    {flags.length > 0 && <div className="flags" role="note"><strong>Worth checking</strong>
      <ul>{flags.slice(0, 12).map((f, i) => <li key={i}><code>{f.text.trim()}</code> {f.reason}</li>)}</ul>
      {flags.length > 12 && <p>And {flags.length - 12} more.</p>}</div>}

    <p className="muted">Drag a chord to move it, or tap it to change it. Tap a letter to put a chord there.</p>
    <div className="sheet editing">
      {sheet.sections.map((s, si) => <section key={si}>
        <div className="row section-bar">
          <input className="grow" aria-label="Section name" placeholder="Section name" value={s.label}
            onChange={(e) => setSection(si, (x) => ({ ...x, label: e.target.value }), `label-${si}`)} />
          <select aria-label={`Actions for ${s.label || 'section'}`} value="" onChange={(e) => {
            const v = e.target.value; setSel(null);
            if (v === 'up' || v === 'down') setSheet((sh) => ({ ...sh, sections: swap(sh.sections, si, v === 'up' ? si - 1 : si + 1) }));
            if (v === 'line') { setSection(si, (x) => ({ ...x, lines: [...x.lines, emptyLine()] })); setSel({ si, li: s.lines.length, mode: 'line' }); }
            if (v === 'copy') setSheet((sh) => ({ ...sh, sections: sh.sections.toSpliced(si + 1, 0, structuredClone(s)) }));
            if (v === 'words') setSheet((sh) => headingToLine(sh, si));
            if (v === 'delete') setSheet((sh) => ({ ...sh, sections: sh.sections.toSpliced(si, 1) }));
          }}>
            <option value="">Section…</option>
            <option value="up" disabled={si === 0}>Move up</option>
            <option value="down" disabled={si === sheet.sections.length - 1}>Move down</option>
            <option value="line">Add a line</option>
            <option value="copy">Duplicate</option>
            <option value="words" disabled={!s.label}>Turn heading into lyrics</option>
            <option value="delete">Delete section</option>
          </select>
        </div>
        {s.lines.map((l, li) => renderLine(l, si, li))}
      </section>)}
      <button type="button" onClick={() => setSheet((sh) => ({ ...sh, sections: [...sh.sections, { label: 'Verse', lines: [emptyLine()] }] }))}>Add section</button>
    </div>

    {song.original && <div>
      <button type="button" className="quiet" aria-expanded={showOriginal} onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? 'Hide' : 'Show'} original text</button>
      {showOriginal && <><pre className="original">{song.original}</pre>
        <button type="button" onClick={() => onRepaste ? onRepaste() : confirm('Replace your edits with a fresh reading of the original text? You can undo this.') && reread()}>Start over from this text</button></>}
    </div>}

    <div className="save-bar">
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="primary" data-tour="new-song" disabled={busy} onClick={save}>{busy ? 'Saving…' : saveLabel}</button>
        <button type="button" disabled={!canUndo} onClick={() => step(undo)}>Undo</button>
        <button type="button" disabled={!canRedo} onClick={() => step(redo)}>Redo</button>
        <span className="grow" />
        <button type="button" className="quiet" onClick={() => { if (!canUndo || confirm('Leave without saving your changes?')) onCancel(); }}>Cancel</button>
      </div>
    </div>
  </div>;
}

function ChordPanel({ value, ctx, onSet, onMove, onDelete, onClose }: {
  value: string; ctx: Context; onSet: (sym: string) => void; onMove?: (by: number) => void; onDelete?: () => void; onClose: () => void;
}) {
  const [text, setText] = useState(value);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!onMove) input.current?.focus(); }, []);
  const submit = () => {
    if (text.trim() === value) { onClose(); return; }
    const sym = chordForSheet(text, ctx);
    if (sym) onSet(sym);
    else setError(ctx.notation === 'numbers' && !ctx.key ? 'Use a number chord such as 4 or 6m.' : 'That is not a chord we recognise.');
  };
  return <form className="panel row wrap" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <input ref={input} className="chord-input" aria-label="Chord" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
      placeholder={ctx.notation === 'letters' ? (isMinorKey(ctx.key) ? 'Am' : 'G') : '4'} value={text} onChange={(e) => { setText(e.target.value); setError(''); }} />
    <button className="primary">{onMove ? 'Done' : 'Add'}</button>
    {onMove && <span className="joined">
      <button type="button" aria-label="Move chord left" onClick={() => onMove(-1)}>←</button>
      <button type="button" aria-label="Move chord right" onClick={() => onMove(1)}>→</button></span>}
    {onDelete && <button type="button" className="danger" onClick={onDelete}>Delete</button>}
    <button type="button" className="quiet" onClick={onClose}>Cancel</button>
    {error && <span className="error" role="alert">{error}</span>}
  </form>;
}
