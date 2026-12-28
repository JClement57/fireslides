import { isChordLine, isHeadingLine, isMetaLine } from './parse.ts';

/** A line from a document. Each character has its distance from the left, because letters there differ in width. */
export type Placed = { chars: { ch: string; x: number }[]; end: number; size: number };

const plain = (l: Placed) => l.chars.map((c) => c.ch).join('');
const blank = (l: Placed | undefined) => !l || !plain(l).trim();

/** Put a chord line over its lyric so that each chord has the column of the character beneath it. */
function align(chords: Placed, lyric: Placed): [string, string] {
  const text = plain(lyric).trimEnd(), first = text.search(/\S/), chars = lyric.chars.slice(first, text.length);
  const start = chars[0].x, end = Math.max(lyric.end, chars.at(-1)!.x), wide = Math.max(1, (end - start) / chars.length);
  const words = [...plain(chords).matchAll(/\S+/g)].map((m) => ({ s: m[0], x: chords.chars[m.index].x }));
  const lead = Math.max(0, Math.round((start - words[0].x) / wide));
  let over = '';
  for (const { s, x } of words) {
    let col: number;
    if (x < start - wide / 2) col = lead - Math.round((start - x) / wide);
    else if (x >= end) col = lead + chars.length + Math.round((x - end) / wide);
    else { col = 0; chars.forEach((c, i) => { if (Math.abs(c.x - x) < Math.abs(chars[col].x - x)) col = i; }); col += lead; }
    over = over.padEnd(col) + (over && over.length >= col ? ' ' : '') + s;
  }
  return [over, ' '.repeat(lead) + text.slice(first)];
}

/** Turn a document's lines into plain text with the chords lined up, as if typed in a fixed-width font. */
export function linesToText(lines: Placed[]): string {
  const out: string[] = [];
  let i = lines.findIndex((l) => !blank(l));
  if (i < 0) return '';
  // Large print at the top is the title. A line between it and the key or the song itself names who wrote it.
  const sizes = lines.filter((l) => !blank(l)).map((l) => l.size).sort((a, b) => a - b), usual = sizes[sizes.length >> 1];
  const special = (s: string) => isChordLine(s) || isHeadingLine(s) || isMetaLine(s);
  if (lines[i].size > usual * 1.15 && !special(plain(lines[i]))) {
    out.push(`{title: ${plain(lines[i]).trim()}}`);
    let a = ++i;
    while (a < lines.length && blank(lines[a])) a++;
    const who = lines[a] && plain(lines[a]).trim();
    if (who && !special(who) && who.length < 200 && lines[a + 1] && !isChordLine(plain(lines[a + 1])) && (blank(lines[a + 1]) || special(plain(lines[a + 1])))) {
      out.push(`{artist: ${who.replace(/^by\s+/i, '')}}`); i = a + 1;
    }
  }
  for (; i < lines.length; i++) {
    const s = plain(lines[i]).trimEnd(), next = lines[i + 1];
    if (s.trim() && isChordLine(s) && !blank(next) && !special(plain(next))) { out.push(...align(lines[i], next)); i++; }
    else out.push(s);
  }
  return out.join('\n');
}
