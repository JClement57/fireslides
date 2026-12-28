import { guessKey, normalizeKey, normalizeSymbol, parseChord, type Notation } from './music.ts';
import { allSymbols, type Line, type Section, type Sheet } from './sheet.ts';

export type Flag = { text: string; reason: string };
export type ParseResult = {
  sheet: Sheet; title: string; artist: string; key: string | null; keyStated: boolean;
  tempo: string; notes: string; credits: string; flags: Flag[];
};
type Token = { sym: string; col: number; type: 'chord' | 'mark' | 'other' };

const NO_CHORD = /^N\.?C\.?$/i;
const MARK = /^(\|{1,2}:?|:\|{1,2}:?|%|\/+|-+|\.+|\*+|~|\(|\)|[x×]\d+|\d+[x×]|\((?:[x×]\d+|\d+[x×])\))$/i;

/** Split a chord line into chords, bar lines and repeat marks, keeping each one's column. */
export function tokenizeChords(line: string, notation: Notation): Token[] {
  const out: Token[] = [];
  const isChord = (s: string) => NO_CHORD.test(s) || parseChord(s, notation) !== null;
  const add = (s: string, col: number): void => {
    if (!s) return;
    if (isChord(s)) { out.push({ sym: normalizeSymbol(s), col, type: 'chord' }); return; }
    if (MARK.test(s)) { out.push({ sym: s, col, type: 'mark' }); return; }
    let m = /^(\|{1,2}:?|:\|{1,2}|\()(.+)$/.exec(s);
    if (m) { add(m[1], col); add(m[2], col + m[1].length); return; }
    m = /^(.+?)(:?\|{1,2}:?|\)|,)$/.exec(s);
    if (m) { add(m[1], col); if (m[2] !== ',') add(m[2], col + m[1].length); return; }
    for (const sep of ['|', '-']) {
      const parts = s.split(sep);
      if (parts.length > 1 && parts.every(isChord)) {
        let c = col;
        parts.forEach((p, i) => {
          if (i && sep === '|') out.push({ sym: '|', col: c - 1, type: 'mark' });
          add(p, c);
          c += p.length + 1;
        });
        return;
      }
    }
    out.push({ sym: s, col, type: 'other' });
  };
  for (const m of line.matchAll(/\S+/g)) add(m[0], m.index);
  return out;
}

function chordLine(line: string, notation: Notation): Token[] | null {
  const tokens = tokenizeChords(line, notation);
  const chords = tokens.filter((t) => t.type === 'chord').length;
  const other = tokens.filter((t) => t.type === 'other').length;
  if (!other) return chords || tokens.some((t) => t.sym.includes('|')) ? tokens : null;
  return chords >= 2 && chords / (chords + other) >= 0.7 ? tokens : null;
}

/** Only bracketed chords and marks, e.g. "[G]    [C]". Columns are those of the brackets. */
function bracketedChordLine(line: string, notation: Notation): Token[] | null {
  if (!/\[[^\]]+\]/.test(line) || line.replace(/\[[^\]]+\]/g, '').replace(/[\s|:%()/x\d-]/gi, '')) return null;
  const tokens: Token[] = [];
  for (const m of line.matchAll(/\[([^\]]+)\]|[^\s[]+/g)) {
    const inner = m[1] === undefined ? tokenizeChords(m[0], notation) : tokenizeChords(m[1], notation);
    if (inner.some((t) => t.type === 'other')) return null;
    tokens.push(...inner.map((t) => ({ ...t, col: m.index })));
  }
  return tokens.some((t) => t.type === 'chord') ? tokens : null;
}

const STRONG = 'intro|verse|pre[\\s-]?chorus|post[\\s-]?chorus|chorus|refrain|bridge|outro|interlude|instrumental|turn\\s?around';
const WEAK = 'v|vs|tag|ending|vamp|coda|solo|hook|break|channel';
const HEADING = new RegExp(`^(${STRONG}|${WEAK})(\\s*\\d+[a-z]?)?(\\s*\\(?(?:[x×]\\s?\\d+|\\d+\\s?[x×]|repeat)\\)?)?\\s*(:)?\\s*(.*)$`, 'i');
const isStrong = (s: string) => new RegExp(`^(${STRONG})$`, 'i').test(s);

function heading(line: string, notation: Notation): { label: string; rest: string } | null {
  const s = line.trim();
  const b = /^\[([^\]]+)\]\s*:?\s*(.*)$/.exec(s);
  if (b) {
    if (tokenizeChords(b[1], notation).every((t) => t.type !== 'other')) return null;
    if (!b[2]) return { label: b[1].trim(), rest: '' };
    if (/^\(?([x×]\s?\d+|\d+\s?[x×])\)?$/i.test(b[2])) return { label: `${b[1].trim()} ${b[2]}`, rest: '' };
    return HEADING.test(b[1]) || chordLine(b[2], notation) ? { label: b[1].trim(), rest: b[2] } : null;
  }
  const m = HEADING.exec(s.replace(/^\((.*)\)$/, '$1'));
  if (!m) return null;
  const [, name, num, repeat, colon, rest] = m;
  if (rest && !colon) return null;
  if (!colon && !num && !isStrong(name) && !(name.length > 2 && name === name.toUpperCase())) return null;
  return { label: (name + (num ?? '') + (repeat ?? '')).trim(), rest };
}

/** Trim and collapse spacing in a lyric, returning a map from original column to new index. */
function cleanLyric(raw: string): { text: string; at: (col: number) => number } {
  const first = raw.search(/\S/);
  const end = raw.trimEnd().length;
  const index: number[] = [];
  let text = '';
  for (let i = Math.max(first, 0); i < end; i++) {
    const space = raw[i] === ' ';
    if (space && text.endsWith(' ')) { index[i] = text.length - 1; continue; }
    index[i] = text.length;
    text += raw[i];
  }
  return {
    text,
    at: (col) => {
      if (first < 0 || col >= end) return text.length;
      if (col < first) return col === first - 1 ? 0 : -1;
      // A chord on the single space just before a word belongs to that word.
      return raw[col] === ' ' && raw[col + 1] !== ' ' ? index[col + 1] : index[col];
    },
  };
}

function inlineLine(raw: string, notation: Notation): Line | null {
  const found: { col: number; sym: string }[] = [];
  let text = '', last = 0;
  for (const m of raw.matchAll(/\[([^\]]+)\]/g)) {
    const tokens = tokenizeChords(m[1], notation);
    if (!tokens.length || tokens.some((t) => t.type === 'other')) continue;
    text += raw.slice(last, m.index);
    last = m.index + m[0].length;
    for (const t of tokens) found.push({ col: text.length, sym: t.sym });
  }
  if (!found.length) return null;
  text += raw.slice(last);
  const lyric = cleanLyric(text);
  return { kind: 'lyric', text: lyric.text, chords: found.map((c) => ({ at: lyric.at(c.col), sym: c.sym })) };
}

const expandTabs = (s: string) => {
  let out = '';
  for (const ch of s) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch;
  return out;
};

function splitLines(text: string): string[] {
  let lines = text.replace(/\r\n?/g, '\n').replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u200b\ufeff]/g, '')
    .replace(/\[\/?(?:ch|tab)\]/g, '').split('\n').map((l) => expandTabs(l).trimEnd());
  // Some sites paste with a blank line after every line. Remove that extra layer.
  const filled = lines.filter(Boolean).length;
  const touching = lines.some((l, i) => l && lines[i + 1]);
  if (filled >= 4 && !touching) {
    lines = lines.filter((l, i) => l || !lines[i - 1]);
  }
  return lines;
}

const isTab = (l: string) => /^\s*[A-Ga-g]?[#b]?\s*\|.*-{2,}/.test(l) || /^[\s\-=_*~]{4,}$/.test(l);

export function detectNotation(text: string): Notation {
  let letters = 0, numbers = 0, clearNumbers = false;
  for (const line of splitLines(text)) {
    for (const notation of ['letters', 'numbers'] as const) {
      const inline = [...line.matchAll(/\[([^\]]+)\]/g)].filter((m) => parseChord(m[1], notation)).length;
      const n = (chordLine(line, notation)?.filter((t) => t.type === 'chord').length ?? 0) + inline;
      if (notation === 'letters') letters += n;
      else {
        numbers += n;
        // A lone "1" or "2" is usually a hymn's verse number, not a chord.
        if (n > 1 || (n && !/^\s*\d\s*$/.test(line))) clearNumbers = true;
      }
    }
  }
  return clearNumbers && numbers > letters ? 'numbers' : 'letters';
}

/** Copyright lines, song numbers and the like, as printed under licensed songs. */
const CREDIT = /^(?:©|\(c\)\s|copyright\s*[:©\d(]|ccli\b|all rights reserved|for use solely with the songselect|note:\s*reproduction of this|(?:words|lyrics)(?: (?:and|&) music)? by\b)/i;
/** Several details on one line, such as "Key - G | Tempo - 72 | Time - 4/4". */
const details = (s: string): string[] | null => {
  if (!/^(?:key|tempo|time)\b[^|•]*[|•]/i.test(s)) return null;
  const parts = s.split(/\s*[|•]\s*/).filter(Boolean).map((p) => p.replace(/^(\w+)\s*[-–:]\s*/, '$1: '));
  return parts.every((p) => /^(key|tempo|bpm|time|capo): \S/i.test(p)) ? parts : null;
};
export const isChordLine = (l: string) => (['letters', 'numbers'] as const).some((n) => chordLine(l, n) || bracketedChordLine(l, n));
export const isHeadingLine = (l: string) => !!heading(l, 'letters');
export const isMetaLine = (l: string) => CREDIT.test(l.trim()) || !!details(l.trim()) || /^(\{|(title|artist|by|key|tempo|bpm|capo|time)\s*[:=])/i.test(l.trim());

export function parseSheet(input: string, forced?: Notation): ParseResult {
  const notation = forced ?? detectNotation(input);
  const lines = splitLines(input);
  const res: ParseResult = {
    sheet: { notation, sections: [] }, title: '', artist: '', key: null, keyStated: false, tempo: '', notes: '', credits: '', flags: [],
  };
  const sections: Section[] = res.sheet.sections;
  let blank = false;
  const open = (label: string) => { sections.push({ label, lines: [] }); blank = false; };
  const push = (line: Line) => {
    const cur = sections.at(-1);
    if (!cur) open('');
    else if (blank && cur.lines.length) {
      if (cur.label) cur.lines.push({ kind: 'lyric', text: '', chords: [] });
      else open('');
    }
    blank = false;
    sections.at(-1)!.lines.push(line);
  };
  const flagOthers = (tokens: Token[]) => {
    for (const t of tokens) if (t.type === 'other') res.flags.push({ text: t.sym, reason: 'Not a chord we recognise; kept as written' });
  };
  const chordsOnly = (tokens: Token[]) => {
    flagOthers(tokens);
    push({ kind: 'chords', text: '', chords: tokens.map((t, at) => ({ at, sym: t.sym })) });
  };
  const credit = (s: string) => { res.credits += (res.credits && '\n') + s; };
  const note = (s: string) => { res.notes += (res.notes && '\n') + s; };

  /** Song details such as "Key: G". Returns true if the line was used. */
  const meta = (s: string): boolean => {
    const d = /^\{\s*(\w+)\s*(?::\s*(.*?))?\s*\}$/.exec(s);
    const m = d ?? /^(title|song|artist|author|by|key|tempo|bpm|capo|time)\s*[:=]\s*(.+)$/i.exec(s)
      ?? /^(key) of (.+)$/i.exec(s) ?? /^(capo|tempo|bpm) (?:on |fret )?(\d+.*)$/i.exec(s);
    if (!m) return false;
    const name = m[1].toLowerCase(), value = (m[2] ?? '').trim();
    const header = !sections.length;
    if (name === 'key') {
      const key = normalizeKey(value.split(/[\s,(]+(?!m)/)[0]) ?? normalizeKey(value);
      if (!key || res.keyStated) return false;
      res.key = key; res.keyStated = true;
      return true;
    }
    if (name === 'tempo' || name === 'bpm') { if (res.tempo) return false; res.tempo = value; return true; }
    if (name === 'capo') { note(`Capo ${value}`); return true; }
    if (d) {
      const start = /^(?:start_of_|so)(\w+)$/.exec(name);
      if (start) {
        const names: Record<string, string> = { c: 'Chorus', v: 'Verse', b: 'Bridge' };
        open(value.replace(/^label\s*=\s*"?([^"]*)"?$/, '$1') || (names[start[1]] ?? start[1][0].toUpperCase() + start[1].slice(1)));
        return true;
      }
      if (/^(end_of_\w+|eo\w)$/.test(name)) { blank = true; return true; }
      if (['copyright', 'ccli', 'ccli_license', 'footer'].includes(name)) { if (value) credit(name.startsWith('ccli') && !/ccli/i.test(value) ? `CCLI ${name === 'ccli' ? 'Song' : 'License'} # ${value}` : value); return true; }
      if (['author', 'composer', 'lyricist', 'writer'].includes(name)) { if (!value || value === res.artist) return true; if (res.artist) credit(`${m[1]}: ${value}`); else res.artist = value; return true; }
      if (['time', 'album', 'year', 'duration'].includes(name)) { if (value) note(`${name[0].toUpperCase() + name.slice(1)}: ${value}`); return true; }
      if (/^(new_?(physical_)?page|np|npp|column_break|colb|columns|col|(text|chord)(size|font|colou?r)|ns|new_song)$/.test(name)) return true; // page layout
      if (name === 'title' || name === 't') { res.title = value; return true; }
      if (['artist', 'subtitle', 'st'].includes(name)) { res.artist = value; return true; }
      if (['comment', 'c', 'ci'].includes(name)) {
        const h = heading(value, notation);
        if (h && !h.rest) open(h.label); else push({ kind: 'note', text: value, chords: [] });
        return true;
      }
      return false;
    }
    if (!header) return false;
    if (name === 'title' || name === 'song') { if (res.title) return false; res.title = value; return true; }
    if (['artist', 'author', 'by'].includes(name)) { if (res.artist) return false; res.artist = value; return true; }
    note(`${m[1]}: ${value}`);
    return true;
  };

  const isPlain = (l: string | undefined) => !!l?.trim() && !heading(l, notation) && !isTab(l)
    && !chordLine(l, notation) && !bracketedChordLine(l, notation) && !inlineLine(l, notation);
  const looksMeta = (l: string) => CREDIT.test(l.trim()) || /^(\{|title\b|artist\b|by\b|key\b|tempo\b|bpm\b|capo\b)/i.test(l.trim());

  const handle = (line: string, next: string | undefined): boolean => {
    const s = line.trim();
    if (CREDIT.test(s)) { credit(s); return false; }
    const several = details(s);
    if (several) { several.forEach((p) => { if (!meta(p)) note(p); }); return false; }
    if (meta(s)) return false;
    const h = heading(line, notation);
    if (h) {
      open(h.label);
      return h.rest ? handle(h.rest, undefined) : false;
    }
    if (isTab(line)) {
      res.flags.push({ text: s, reason: 'Looks like guitar tab or a divider; kept as a note for musicians' });
      push({ kind: 'note', text: line, chords: [] });
      return false;
    }
    if (/^\{.*\}$/.test(s)) {
      res.flags.push({ text: s, reason: 'Unknown instruction; kept as a note for musicians' });
      push({ kind: 'note', text: s, chords: [] });
      return false;
    }
    const tokens = chordLine(line, notation) ?? bracketedChordLine(line, notation);
    if (tokens) {
      if (!isPlain(next) || looksMeta(next!)) { chordsOnly(tokens); return false; }
      flagOthers(tokens);
      const lyric = cleanLyric(next!);
      push({ kind: 'lyric', text: lyric.text, chords: tokens.map((t) => ({ at: lyric.at(t.col), sym: t.sym })) });
      return true;
    }
    const inline = inlineLine(line, notation);
    const result = inline ?? { kind: 'lyric' as const, text: cleanLyric(line).text, chords: [] };
    for (const m of result.text.matchAll(/\[[^\]]*\]/g)) res.flags.push({ text: m[0], reason: 'Not a chord we recognise; kept as written' });
    push(result);
    return false;
  };

  // A lone opening line, set apart from what follows, is the title.
  let i = lines.findIndex(Boolean);
  if (i < 0) return res;
  const after = lines[i + 1];
  const structured = lines.some((l, j) => j > i && l && (heading(l, notation) || !isPlain(l)));
  if (structured && isPlain(lines[i]) && !looksMeta(lines[i]) && lines[i].length < 100
    && (!after || looksMeta(after) || heading(after, notation))) {
    const m = /^(.+?)\s+(?:[-–—]|by)\s+(.+)$/.exec(lines[i].trim());
    [res.title, res.artist] = m ? [m[1], m[2]] : [lines[i].trim(), ''];
    i++;
    const by = /^by\s+([^:].*)$/i.exec(lines[i]?.trim() ?? '');
    if (by && !res.artist) { res.artist = by[1]; i++; }
  }
  for (; i < lines.length; i++) {
    if (!lines[i]) { blank = true; continue; }
    if (handle(lines[i], lines[i + 1])) i++;
  }
  if (!res.key && notation === 'letters') res.key = guessKey(allSymbols(res.sheet));
  return res;
}
