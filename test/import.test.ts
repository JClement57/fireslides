import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linesToText, type Placed } from '../shared/layout.ts';
import { parseSheet } from '../shared/parse.ts';

// A made-up proportional font: spaces and thin letters are narrow, m and w are wide.
const wide = (c: string) => (c === ' ' ? 3 : /[il.,']/.test(c) ? 3 : /[mwMW]/.test(c) ? 10 : 6);
const line = (s: string, x = 0, size = 12): Placed => {
  const chars = [...s].map((ch) => { const c = { ch, x }; x += wide(ch); return c; });
  return { chars, end: x, size };
};
/** A chord line whose chords start exactly above the given characters of a lyric. */
const over = (lyric: Placed, at: [number, string][]): Placed => {
  const chars: Placed['chars'] = [];
  for (const [i, sym] of at) { if (chars.length) chars.push({ ch: ' ', x: chars.at(-1)!.x + 6 }); [...sym].forEach((ch, k) => chars.push({ ch, x: (i < lyric.chars.length ? lyric.chars[i].x : lyric.end + 12) + k * 6 })); }
  return { chars, end: chars.at(-1)!.x + 6, size: 12 };
};

test('chords from documents land over the right letters', () => {
  const words = 'Willows still whisper mimicking immense hills', lyric = line(words, 40);
  const text = linesToText([line('Willow Song', 40, 20), line('Ann Writer', 40), line('Key - G | Tempo - 72 | Time - 4/4', 40), line(''), line('VERSE 1', 40),
    over(lyric, [[0, 'G'], [14, 'C/E'], [22, 'Dsus4'], [40, 'Em7'], [99, 'G']]), lyric, line(''), line('CCLI Song # 1234567'), line('© 2020 Example Music')]);
  const p = parseSheet(text);
  assert.deepEqual([p.title, p.artist, p.key, p.tempo, p.notes], ['Willow Song', 'Ann Writer', 'G', '72', 'Time: 4/4']);
  assert.equal(p.credits, 'CCLI Song # 1234567\n© 2020 Example Music');
  assert.deepEqual(p.sheet.sections.map((s) => s.label), ['VERSE 1']);
  const [l] = p.sheet.sections[0].lines;
  assert.equal(l.text, words);
  assert.deepEqual(l.chords.map((c) => [c.sym, c.at]), [['G', 0], ['C/E', 14], ['Dsus4', 22], ['Em7', 40], ['G', words.length]]);
  assert.equal(p.sheet.sections[0].lines.length, 1);
});

test('ChordPro files keep their credits and drop page layout', () => {
  const p = parseSheet(`{title: Test Song}\n{artist: Ann}\n{key: Bb}\n{time: 3/4}\n{start_of_verse: label="Verse 1"}\n[Bb]Hello [Eb/G]there\n{end_of_verse}\n{new_page}\n{comment: Chorus}\n[F]Sing\n\n{copyright: 2020 Example Music}\n{ccli: 1234567}\n{footer: CCLI License # 99}\n{mystery: x}`);
  assert.equal(p.credits, '2020 Example Music\nCCLI Song # 1234567\nCCLI License # 99');
  assert.deepEqual(p.sheet.sections.map((s) => s.label), ['Verse 1', 'Chorus']);
  assert.deepEqual([p.key, p.notes], ['Bb', 'Time: 3/4']);
  assert.deepEqual(p.flags.map((f) => f.text), ['{mystery: x}']);
  assert.equal(parseSheet('[Verse]\nG\nCopyright on my heart\nC\nNote by note').credits, '');
});
