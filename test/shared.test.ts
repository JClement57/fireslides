import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chordForSheet, convertText, guessKey, keyChoices, parseChord, shiftKey, MAJOR_KEYS, MINOR_KEYS } from '../shared/music.ts';
import { parseSheet } from '../shared/parse.ts';
import { headingToLine, lineToHeading, lyricsOnly, placeChord, retext, setKind, type Line } from '../shared/sheet.ts';

const L = (key: string | null) => ({ notation: 'letters' as const, key });
const N = (key: string | null = null) => ({ notation: 'numbers' as const, key });
const conv = (syms: string, from: any, to: any) => syms.split(' ').map((s) => convertText(s, from, to)).join(' ');
const ABOVE = `[Verse 1]
G       G7         C         G
Amazing grace, how sweet the sound`;

test('spec chords parse; words do not', () => {
  for (const c of ['F#m7', 'Bbsus4', 'D/F#', 'Cmaj7', 'Gadd9', 'Bdim', 'C+', 'Am7b5', 'C6/9', 'G(add9)', 'E7#9', 'Do7'])
    assert.ok(parseChord(c, 'letters'), c);
  for (const c of ['1', '6m', '6-', 'b7', '4maj7', '5/7', '17', '1sus4', '#4dim', '7b', 'b7/2'])
    assert.ok(parseChord(c, 'numbers'), c);
  for (const w of ['Amen', 'Go', 'Bad', 'Add', 'Dim', 'Be', 'G,', 'H']) assert.equal(parseChord(w, 'letters'), null, w);
});

test('transposing and spelling', () => {
  assert.equal(conv('D/F#', L('D'), L('E')), 'E/G#');
  assert.equal(conv('G Bb C', L('G'), L('F')), 'F Ab Bb');
  assert.equal(conv('A#', L('F'), L('F')), 'A#'); // home key is left exactly as entered
  assert.equal(conv('C F G', L('C'), L('F')), 'F Bb C');
  assert.equal(conv('E', L('C'), L('D')), 'F#');
  assert.equal(conv('F', L('G'), N()), 'b7');
  assert.equal(conv('b7', N(), L('G')), 'F');
  assert.equal(conv('1 5/7 6- 4maj7', N(), L('E')), 'E B/D# C#m Amaj7');
  assert.equal(conv('G G7 C G', L('G'), N()), '1 1⁷ 4 1');
});

test('minor keys number from the relative major', () => {
  assert.equal(conv('Em C G D B7/D#', L('Em'), N()), '6m 4 1 5 3⁷/#5');
  assert.equal(conv('Em C G D B7/D#', L('Em'), L('Am')), 'Am F C G E7/G#');
  assert.equal(conv('6m', N(), L('Em')), 'Em');
});

test('round trip through every key preserves pitch, and home is verbatim', () => {
  const PC: any = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const pc = (s: string) => { const m = /^([A-G])([#b]*)/.exec(s)!; return (PC[m[1]] + [...m[2]].reduce((n, c) => n + (c === '#' ? 1 : -1), 0) + 12) % 12; };
  const syms = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'C#', 'D#', 'G#', 'A#', 'Gb'];
  for (const list of [MAJOR_KEYS, MINOR_KEYS]) for (const from of list) list.forEach((to) => {
    const shift = (list.indexOf(to) - list.indexOf(from) + 12) % 12;
    for (const s of syms) {
      const out = convertText(s, L(from), L(to));
      assert.match(out, /^[A-G][#b]?$/, `${s} ${from}->${to} = ${out}`);
      assert.equal(pc(out), (pc(s) + shift) % 12, `${s} ${from}->${to} = ${out}`);
    }
  });
  let k = 'Gb';
  for (let i = 0; i < 12; i++) k = shiftKey(k, 1, 'Gb');
  assert.equal(k, 'Gb');
  assert.ok(keyChoices(false, 'Gb').includes('Gb'));
});

test('key guesses', () => {
  assert.equal(guessKey(['G', 'G7', 'C', 'G']), 'G');
  assert.equal(guessKey(['Am', 'F', 'C', 'G', 'Am']), 'Am');
  assert.equal(guessKey(['D', 'A', 'Bm', 'G']), 'D');
  assert.equal(guessKey([]), null);
});

test('worked example: chords above and inline agree', () => {
  const a = parseSheet(ABOVE);
  assert.equal(a.key, 'G');
  assert.equal(a.sheet.sections[0].label, 'Verse 1');
  const line = a.sheet.sections[0].lines[0];
  assert.deepEqual(line.chords.map((c) => [c.sym, line.text.slice(c.at).split(' ')[0]]),
    [['G', 'Amazing'], ['G7', 'grace,'], ['C', 'sweet'], ['G', 'sound']]);
  const b = parseSheet('[Verse 1]\n[G]Amazing [G7]grace, how [C]sweet the [G]sound');
  assert.deepEqual(b.sheet, a.sheet);
  assert.deepEqual(parseSheet(ABOVE.replace(/\n/g, '\r\n')).sheet, a.sheet);
  assert.deepEqual(parseSheet(ABOVE.replace(/\n/g, '\n\n') + '\n\nG\n\nmore').sheet.sections[0].lines[0], line);
});

test('tricky lines', () => {
  const p = parseSheet('G\nA mighty fortress\nAm I a soldier\n[A]\nD\nA time for us');
  assert.deepEqual(p.sheet.sections[0].lines.map((l) => [l.kind, l.text]),
    [['lyric', 'A mighty fortress'], ['lyric', 'Am I a soldier'], ['chords', ''], ['lyric', 'A time for us']]);
  const hymn = parseSheet('1\nAmazing grace\n\n2\nTwas grace');
  assert.equal(hymn.sheet.notation, 'letters');
  assert.ok(hymn.sheet.sections.every((s) => s.lines.every((l) => !l.chords.length)));
  assert.equal(parseSheet('1    4\nHello world\n5/7  6m\nAgain now').sheet.notation, 'numbers');
  assert.equal(parseSheet('1    4\nHello world\n5/7  6m\nAgain now').key, null);
});

test('intros, bars, repeats, headings and details', () => {
  const p = parseSheet('My Song - Someone\nKey: E minor\nTempo: 72\n\nIntro: | Em | C G | x2\n\nCHORUS\nEm\nSing\n\nBridge:\nhello');
  assert.deepEqual([p.title, p.artist, p.key, p.tempo], ['My Song', 'Someone', 'Em', '72']);
  assert.deepEqual(p.sheet.sections.map((s) => s.label), ['Intro', 'CHORUS', 'Bridge']);
  assert.deepEqual(p.sheet.sections[0].lines[0].chords.map((c) => c.sym), ['|', 'Em', '|', 'C', 'G', '|', 'x2']);
  assert.deepEqual(lyricsOnly(p.sheet).sections[0], { label: 'Intro', lines: [] });
});

test('chords outside the words, tabs, and unknowns are kept', () => {
  const p = parseSheet('G         C        D   E\n     Hello world');
  assert.deepEqual(p.sheet.sections[0].lines[0].chords.map((c) => c.at), [-1, 6, 11, 11]);
  assert.equal(parseSheet('G\tC\nHello\tworld').sheet.sections[0].lines[0].chords[1].at, 6);
  const u = parseSheet('G  C  D  Hsus\nHello my dear world\ne|--0--2--|');
  assert.equal(u.flags.length, 2);
  assert.ok(u.sheet.sections[0].lines[0].chords.some((c) => c.sym === 'Hsus'));
  assert.equal(u.sheet.sections[0].lines[1].kind, 'note');
  assert.deepEqual(lyricsOnly(u.sheet).sections[0].lines.map((l) => l.text), ['Hello my dear world']);
});

test('editing keeps chords with their words', () => {
  const line: Line = { kind: 'lyric', text: 'how sweet the sound', chords: [{ at: 4, sym: 'C' }, { at: 14, sym: 'G' }, { at: 19, sym: 'D' }] };
  assert.deepEqual(retext(line, 'oh how sweet the sound').chords.map((c) => c.at), [7, 17, 22]);
  assert.deepEqual(retext(line, 'how sweet a sound').chords.map((c) => c.at), [4, 12, 17]);
  assert.deepEqual(retext(line, '').chords.map((c) => c.at), [0, 0, 0]);
  const m = placeChord(line, 0, 15);
  assert.deepEqual([m.index, m.line.chords.map((c) => c.sym).join('')], [1, 'GCD']);
  const asChords = setKind({ kind: 'lyric', text: 'G  Hsus', chords: [] }, 'chords', 'letters');
  assert.deepEqual(asChords.chords, [{ at: 0, sym: 'G' }, { at: 1, sym: 'Hsus' }]);
  const sheet = parseSheet('one\nMiddle\ntwo').sheet;
  const split = lineToHeading(sheet, 0, 1);
  assert.deepEqual(split.sections.map((s) => s.label), ['', 'Middle']);
  assert.deepEqual(headingToLine(split, 1), sheet);
  assert.equal(chordForSheet('5', L('G')), 'D');
  assert.equal(chordForSheet('D', N()), null);
  assert.equal(chordForSheet('nope', L('G')), null);
});
