import { useState, type ReactNode } from 'react';
import { convertChord, shiftKey, splitQuality, type Context, type Notation } from '../../shared/music.ts';
import type { Line, Sheet } from '../../shared/sheet.ts';

export type Segment = { at: number; text: string; chords: number[] };

/** Break a line into words, and words into pieces that each start under a chord. Words never split across lines. */
export function lineWords(line: Line): Segment[][] {
  const { text, chords } = line;
  const here = (at: number) => chords.flatMap((c, i) => (c.at === at ? [i] : []));
  const words: Segment[][] = [];
  if (here(-1).length) words.push([{ at: -1, text: '', chords: here(-1) }]);
  for (let i = 0; i < text.length; i++) {
    const found = here(i);
    const wordStart = i === 0 || (text[i - 1] === ' ' && text[i] !== ' ');
    if (wordStart) words.push([{ at: i, text: '', chords: found }]);
    else if (found.length) words.at(-1)!.push({ at: i, text: '', chords: found });
    words.at(-1)!.at(-1)!.text += text[i];
  }
  if (here(text.length).length) words.push([{ at: text.length, text: '', chords: here(text.length) }]);
  return words;
}

export function ChordLabel({ sym, from, to }: { sym: string; from: Context; to: Context }) {
  const p = convertChord(sym, from, to);
  const [lead, rest] = splitQuality(p.qual);
  return <>{p.root}{lead}{rest && (p.notation === 'numbers' ? <sup>{rest}</sup> : rest)}{p.bass && '/' + p.bass}</>;
}

type Props = { sheet: Sheet; sourceKey: string | null; showKey: string | null; notation: Notation; capo?: number };
export function SongSheet({ sheet, sourceKey, showKey, notation, capo = 0 }: Props) {
  const from: Context = { notation: sheet.notation, key: sourceKey };
  const to: Context = { notation, key: showKey && capo && notation === 'letters' ? shiftKey(showKey, -capo) : showKey };
  const chord = (line: Line, i: number) => <b className="chord" key={i}><ChordLabel sym={line.chords[i].sym} from={from} to={to} /></b>;
  return <div className="sheet">
    {sheet.sections.map((s, si) => <section key={si}>
      {s.label && <h3>{s.label}</h3>}
      {s.lines.map((l, li): ReactNode => {
        if (l.kind === 'note') return <pre key={li} className="note-line">{l.text}</pre>;
        if (l.kind === 'chords') return <p key={li} className="line chords-only">{l.chords.map((_, i) => chord(l, i))}</p>;
        if (!l.chords.length) return <p key={li} className="line">{l.text || '\u00a0'}</p>;
        return <p key={li} className="line has-chords">{lineWords(l).map((w, wi) => <span className="word" key={wi}>
          {w.map((g) => <span className="seg" key={g.at}><span className="over">{g.chords.map((i) => chord(l, i))}</span><span>{g.text}</span></span>)}
        </span>)}</p>;
      })}
    </section>)}
    {!sheet.sections.length && <p className="muted">This song has no lyrics or chords yet.</p>}
  </div>;
}

export function CapoSelect({ value, showKey, onChange }: { value: number; showKey: string; onChange: (n: number) => void }) {
  return <select aria-label="Capo" value={value} onChange={(e) => onChange(Number(e.target.value))}>
    <option value={0}>No capo</option>
    {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Capo {n}: {shiftKey(showKey, -n)} shapes</option>)}
  </select>;
}
export const CapoNote = ({ capo, showKey }: { capo: number; showKey: string }) =>
  <p className="capo-note">Capo {capo}. Play {shiftKey(showKey, -capo)} shapes; it sounds in {showKey}.</p>;

export function useCapo(id: string) {
  const [all, set] = useState<Record<string, number>>({});
  return [all[id] ?? 0, (n: number) => set((x) => ({ ...x, [id]: n }))] as const;
}
