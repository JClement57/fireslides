// Chords, keys and conversion between letter names and Nashville numbers.

export type Notation = 'letters' | 'numbers';
/** For letters, step is 0-6 = C..B. For numbers, step is 0-6 = degree 1..7. */
export type Note = { step: number; acc: number };
export type ParsedChord = { root: Note; qual: string; bass?: Note };
export type ChordParts = { root: string; qual: string; bass: string; notation: Notation };
export type Context = { notation: Notation; key: string | null };

const LETTERS = 'CDEFGAB';
const SEMIS = [0, 2, 4, 5, 7, 9, 11];
const mod = (n: number, m: number) => ((n % m) + m) % m;
const wrap = (n: number) => mod(n + 6, 12) - 6;

const TOKEN = '(?:maj|min|mi|ma|m|M|dim|aug|sus|add|no|omit|o(?=7)|[°ø+Δ^-]|/9|[#b]?(?:13|11|10|[2-9]))';
const QUAL = `(?:${TOKEN}|\\((?:${TOKEN}|[,/])+\\))*`;
const LETTER_RE = new RegExp(`^([A-G])([#b]?)(${QUAL})(?:/([A-G])([#b]?))?$`);
const NUMBER_RE = new RegExp(`^([#b]?)([1-7])(${QUAL})(?:/([#b]?)([1-7]))?$`);
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';

const accNum = (s: string | undefined) => (s === '#' ? 1 : s === 'b' ? -1 : 0);
const accStr = (n: number) => (n > 0 ? '#'.repeat(n) : 'b'.repeat(-n));

export function normalizeSymbol(sym: string): string {
  return sym.trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/[–−]/g, '-')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUP.indexOf(c)));
}

export function parseChord(sym: string, notation: Notation): ParsedChord | null {
  let s = normalizeSymbol(sym);
  if (notation === 'letters') {
    const m = LETTER_RE.exec(s);
    if (!m) return null;
    return {
      root: { step: LETTERS.indexOf(m[1]), acc: accNum(m[2]) }, qual: m[3],
      ...(m[4] && { bass: { step: LETTERS.indexOf(m[4]), acc: accNum(m[5]) } }),
    };
  }
  s = s.replace(/^([1-7])([#b])(?=$|m|-|\/)/, '$2$1'); // "7b" is sometimes written for "b7"
  const m = NUMBER_RE.exec(s);
  if (!m) return null;
  return {
    root: { step: Number(m[2]) - 1, acc: accNum(m[1]) }, qual: m[3],
    ...(m[5] && { bass: { step: Number(m[5]) - 1, acc: accNum(m[4]) } }),
  };
}

// ---- Keys ----

export const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const MINOR_KEYS = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

type Key = Note & { minor: boolean };

export function parseKey(key: string | null | undefined): Key | null {
  const m = /^([A-Ga-g])([#b]?)\s*(m|min|minor|maj|major)?$/.exec(normalizeSymbol(key ?? ''));
  if (!m) return null;
  return { step: LETTERS.indexOf(m[1].toUpperCase()), acc: accNum(m[2]), minor: /^m(in|$)/.test(m[3] ?? '') };
}
export function normalizeKey(key: string | null | undefined): string | null {
  const k = parseKey(key);
  return k && LETTERS[k.step] + accStr(k.acc) + (k.minor ? 'm' : '');
}
export const isMinorKey = (key: string | null | undefined) => !!parseKey(key)?.minor;

const pitch = (n: Note) => mod(SEMIS[n.step] + n.acc, 12);

function majorOf(key: Key): Note {
  if (!key.minor) return key;
  const step = (key.step + 2) % 7;
  return { step, acc: wrap(pitch(key) + 3 - SEMIS[step]) };
}

/** Move a key by semitones. Landing back on `home` keeps home's own spelling. */
export function shiftKey(key: string, semitones: number, home?: string | null): string {
  const k = parseKey(key);
  if (!k) return key;
  const p = mod(pitch(k) + semitones, 12);
  const h = parseKey(home);
  if (h && h.minor === k.minor && pitch(h) === p) return normalizeKey(home)!;
  return (k.minor ? MINOR_KEYS : MAJOR_KEYS)[p];
}

/** The twelve keys to offer, using the song's own spelling for its home key. */
export function keyChoices(minor: boolean, home?: string | null): string[] {
  const h = parseKey(home);
  return (minor ? MINOR_KEYS : MAJOR_KEYS).map((k, i) =>
    h && h.minor === minor && pitch(h) === i ? normalizeKey(home)! : k);
}

// ---- Conversion ----

const CHROMATIC: Record<number, Note> = {
  1: { step: 1, acc: -1 }, 3: { step: 2, acc: -1 }, 6: { step: 3, acc: 1 },
  8: { step: 5, acc: -1 }, 10: { step: 6, acc: -1 },
};

function toDegree(note: Note, tonic: Note): Note {
  const semis = mod(pitch(note) - pitch(tonic), 12);
  const diatonic = SEMIS.indexOf(semis);
  if (diatonic >= 0) return { step: diatonic, acc: 0 };
  const step = mod(note.step - tonic.step, 7);
  const acc = wrap(semis - SEMIS[step]);
  return Math.abs(acc) === 1 ? { step, acc } : CHROMATIC[semis];
}

function fromDegree(deg: Note, tonic: Note): Note {
  const step = (tonic.step + deg.step) % 7;
  const p = mod(pitch(tonic) + SEMIS[deg.step] + deg.acc, 12);
  const acc = wrap(p - SEMIS[step]);
  const awkward = acc !== 0 && SEMIS.includes(p); // E#, Cb and friends
  if (Math.abs(acc) <= 1 && !(deg.acc !== 0 && awkward)) return { step, acc };
  const natural = SEMIS.indexOf(p);
  if (natural >= 0) return { step: natural, acc: 0 };
  return deg.acc > 0 ? { step: SEMIS.indexOf(p - 1), acc: 1 } : { step: SEMIS.indexOf(p + 1), acc: -1 };
}

const noteName = (n: Note, notation: Notation) =>
  notation === 'letters' ? LETTERS[n.step] + accStr(n.acc) : accStr(n.acc) + (n.step + 1);

/** Show a stored chord in another key or notation. Unrecognised symbols come back unchanged. */
export function convertChord(sym: string, from: Context, to: Context): ChordParts {
  const parsed = parseChord(sym, from.notation);
  if (!parsed) return { root: sym, qual: '', bass: '', notation: from.notation };
  const out = (c: ParsedChord, notation: Notation): ChordParts => ({
    root: noteName(c.root, notation), qual: c.qual, bass: c.bass ? noteName(c.bass, notation) : '', notation,
  });
  const fromKey = parseKey(from.key), toKey = parseKey(to.key);
  const cannot = (from.notation === 'letters' && !fromKey) || (to.notation === 'letters' && !toKey);
  if (cannot) return out(parsed, from.notation);
  if (from.notation === to.notation) {
    if (from.notation === 'numbers') return out(parsed, 'numbers');
    const a = majorOf(fromKey!), b = majorOf(toKey!);
    if (a.step === b.step && a.acc === b.acc) return out(parsed, 'letters');
  }
  const map = (n: Note) => {
    const deg = from.notation === 'letters' ? toDegree(n, majorOf(fromKey!)) : n;
    return to.notation === 'letters' ? fromDegree(deg, majorOf(toKey!)) : deg;
  };
  const qual = to.notation === 'letters' ? parsed.qual.replace(/^-/, 'm') : parsed.qual;
  return out({ root: map(parsed.root), qual, bass: parsed.bass && map(parsed.bass) }, to.notation);
}

/** Split a quality so "m" stays full size and extensions can be raised. */
export function splitQuality(qual: string): [string, string] {
  const m = /^(m(?!aj|a\b|i)|-)?(.*)$/.exec(qual)!;
  return [m[1] ?? '', m[2]];
}

/** Plain text form. Numbers raise their digits so a 1 with a 7th is not read as 17. */
export function chordText(p: ChordParts): string {
  const qual = p.notation === 'numbers' ? p.qual.replace(/\d/g, (d) => SUP[Number(d)]) : p.qual;
  return p.root + qual + (p.bass && '/' + p.bass);
}
export const convertText = (sym: string, from: Context, to: Context) => chordText(convertChord(sym, from, to));

/** Turn something typed in either notation into the sheet's own notation, or null if it cannot be. */
export function chordForSheet(input: string, sheet: Context): string | null {
  const s = normalizeSymbol(input);
  if (parseChord(s, sheet.notation)) return s;
  const other: Notation = sheet.notation === 'letters' ? 'numbers' : 'letters';
  if (!parseChord(s, other) || !parseKey(sheet.key)) return null;
  const p = convertChord(s, { notation: other, key: sheet.key }, sheet);
  return p.root + p.qual + (p.bass && '/' + p.bass);
}

/** Best guess at the key of a list of letter chords. */
export function guessKey(symbols: string[]): string | null {
  const chords = symbols.map((s) => parseChord(s, 'letters')).filter((c) => c !== null);
  if (!chords.length) return null;
  const minorish = (c: ParsedChord) => /^(m(?!aj|a)|-)/.test(c.qual);
  const DIATONIC_MINOR = [false, true, true, false, false, true, false];
  let best = '', bestScore = -Infinity;
  for (const key of [...MAJOR_KEYS, ...MINOR_KEYS]) {
    const k = parseKey(key)!, tonic = majorOf(k);
    let score = 0;
    for (const c of chords) {
      const d = SEMIS.indexOf(mod(pitch(c.root) - pitch(tonic), 12));
      score += d < 0 ? -1 : d === 6 ? (/dim|°|ø|b5/.test(c.qual) ? 2 : -0.5) : minorish(c) === DIATONIC_MINOR[d] ? 2 : 0.25;
    }
    const home = (c: ParsedChord) => pitch(c.root) === pitch(k) && minorish(c) === k.minor;
    if (home(chords[0])) score += 1.5;
    if (home(chords.at(-1)!)) score += 1.5;
    if (score > bestScore) [best, bestScore] = [key, score];
  }
  return best;
}
