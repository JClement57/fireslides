import type { Notation } from './music.ts';
import { tokenizeChords } from './parse.ts';

/**
 * A chord's `at` is an index into the lyric text: -1 is before the first word and
 * text.length is after the last. On chord-only lines it is just the running order.
 */
export type Chord = { at: number; sym: string };
export type LineKind = 'lyric' | 'chords' | 'note';
export type Line = { kind: LineKind; text: string; chords: Chord[] };
export type Section = { label: string; lines: Line[] };
export type Sheet = { notation: Notation; sections: Section[] };

export type SongData = {
  title: string; artist: string;
  key: string | null;              // the key the chords are written in
  playKey: string | null;          // saved default display key, if different
  playNotation: Notation | null;   // saved default notation, if different
  tempo: string; notes: string;
  credits?: string;                // copyright and licence lines; left out when there are none
  sheet: Sheet; original: string;
};
export type Song = SongData & { id: number; uid: string; createdAt: number };
export type SongSummary = { id: number; title: string; artist: string; key: string | null; createdAt: number; setlists: number; minor: boolean };
export type SetlistItem = { songId: number; key: string | null };
export type Setlist = { id: number; uid: string; name: string; items: SetlistItem[]; updatedAt: number };

export const emptyLine = (kind: LineKind = 'lyric'): Line => ({ kind, text: '', chords: [] });
export const effectiveKey = (s: Pick<SongData, 'key' | 'playKey'>) => s.playKey ?? s.key;
export const allSymbols = (sheet: Sheet) => sheet.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.sym)));

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Validate untrusted sheet data. Returns null if it is not a sheet. */
export function cleanSheet(v: any): Sheet | null {
  if (!v || !Array.isArray(v.sections) || v.sections.length > 500) return null;
  const sections: Section[] = [];
  for (const s of v.sections) {
    if (!s || !Array.isArray(s.lines) || s.lines.length > 2000) return null;
    const lines: Line[] = [];
    for (const l of s.lines) {
      if (!l || !Array.isArray(l.chords) || l.chords.length > 500) return null;
      const text = str(l.text, 2000);
      const kind: LineKind = l.kind === 'chords' || l.kind === 'note' ? l.kind : 'lyric';
      const chords = l.chords.filter((c: any) => c && Number.isInteger(c.at) && typeof c.sym === 'string' && c.sym)
        .map((c: any) => ({ at: c.at, sym: c.sym.slice(0, 40) }));
      lines.push(tidy({ kind, text, chords }));
    }
    sections.push({ label: str(s.label, 200), lines });
  }
  return { notation: v.notation === 'numbers' ? 'numbers' : 'letters', sections };
}

function tidy(line: Line): Line {
  const max = line.kind === 'chords' ? Infinity : line.text.length;
  let chords = line.chords.map((c) => ({ ...c, at: Math.max(-1, Math.min(max, c.at)) })).sort((a, b) => a.at - b.at);
  if (line.kind === 'chords') chords = chords.map((c, at) => ({ ...c, at }));
  return { ...line, chords };
}

/** What a singer sees: no chords, no player notes, and chord-only sections reduced to their label. */
export function lyricsOnly(sheet: Sheet): Sheet {
  const sections = sheet.sections.map((s) => {
    const lines = s.lines.filter((l) => l.kind === 'lyric').map((l) => ({ ...l, chords: [] }));
    while (lines.length && !lines[0].text.trim()) lines.shift();
    while (lines.length && !lines.at(-1)!.text.trim()) lines.pop();
    const played = s.lines.some((l) => l.chords.length > 0);
    return { label: s.label || (!lines.length && played ? 'Instrumental' : ''), lines };
  });
  return { notation: sheet.notation, sections: sections.filter((s) => s.label || s.lines.length) };
}

export const plainLyrics = (sheet: Sheet) =>
  sheet.sections.flatMap((s) => s.lines.filter((l) => l.kind === 'lyric').map((l) => l.text)).join('\n');

// ---- Editing. Each returns a new line and never mutates. ----

/** Change lyric text while keeping chords over the words they belong to. */
export function retext(line: Line, text: string): Line {
  const old = line.text;
  let pre = 0;
  while (pre < old.length && pre < text.length && old[pre] === text[pre]) pre++;
  let post = 0;
  while (post < old.length - pre && post < text.length - pre && old[old.length - 1 - post] === text[text.length - 1 - post]) post++;
  const move = (at: number) => {
    if (at < 0) return -1;
    if (at >= old.length) return text.length;
    if (at < pre) return at;
    if (at >= old.length - post) return at + text.length - old.length;
    return Math.min(at, Math.max(pre, text.length - post - 1));
  };
  return tidy({ ...line, text, chords: line.chords.map((c) => ({ ...c, at: move(c.at) })) });
}

export function placeChord(line: Line, index: number, at: number): { line: Line; index: number } {
  const moved = { ...line.chords[index] };
  if (line.kind === 'chords') {
    const chords = line.chords.filter((_, i) => i !== index);
    const to = Math.max(0, Math.min(chords.length, at));
    chords.splice(to, 0, moved);
    return { line: { ...line, chords: chords.map((c, i) => ({ ...c, at: i })) }, index: to };
  }
  moved.at = Math.max(-1, Math.min(line.text.length, at));
  const forward = moved.at > line.chords[index].at;
  const rest = line.chords.filter((_, i) => i !== index);
  let to = rest.findIndex((c) => (forward ? c.at >= moved.at : c.at > moved.at));
  if (to < 0) to = rest.length;
  rest.splice(to, 0, moved);
  return { line: { ...line, chords: rest }, index: to };
}

export function insertChord(line: Line, at: number, sym: string): { line: Line; index: number } {
  if (line.kind === 'chords') {
    const index = Math.max(0, Math.min(line.chords.length, at));
    const chords = line.chords.toSpliced(index, 0, { at: index, sym });
    return { line: { ...line, chords: chords.map((c, i) => ({ ...c, at: i })) }, index };
  }
  let index = line.chords.findIndex((c) => c.at > at);
  if (index < 0) index = line.chords.length;
  return { line: { ...line, chords: line.chords.toSpliced(index, 0, { at, sym }) }, index };
}

const lineAsText = (line: Line) => line.kind === 'chords' ? line.chords.map((c) => c.sym).join('  ') : line.text;

export function setKind(line: Line, kind: LineKind, notation: Notation): Line {
  if (kind === line.kind) return line;
  if (kind === 'chords') {
    const items = [...line.chords, ...tokenizeChords(line.text, notation).map((t) => ({ at: t.col, sym: t.sym }))];
    return tidy({ kind, text: '', chords: items });
  }
  if (line.kind === 'chords') return { kind, text: lineAsText(line), chords: [] };
  return { ...line, kind };
}

/** Turn a line into a section heading; the lines after it join the new section. */
export function lineToHeading(sheet: Sheet, si: number, li: number): Sheet {
  const s = sheet.sections[si];
  const label = lineAsText(s.lines[li]).trim() || 'Section';
  const before = { ...s, lines: s.lines.slice(0, li) };
  const after = { label, lines: s.lines.slice(li + 1) };
  const keep = before.label || before.lines.length ? [before] : [];
  return { ...sheet, sections: sheet.sections.toSpliced(si, 1, ...keep, after) };
}

/** Turn a section heading back into a lyric line at the end of the previous section. */
export function headingToLine(sheet: Sheet, si: number): Sheet {
  const s = sheet.sections[si];
  const lines = [{ ...emptyLine(), text: s.label }, ...s.lines];
  if (si === 0) return { ...sheet, sections: sheet.sections.with(0, { label: '', lines }) };
  const prev = sheet.sections[si - 1];
  return { ...sheet, sections: sheet.sections.toSpliced(si - 1, 2, { ...prev, lines: [...prev.lines, ...lines] }) };
}
