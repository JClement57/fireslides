// Reads songs out of files, on this device. Nothing is uploaded until a song is saved.
import { strFromU8, unzipSync } from 'fflate';
import { linesToText, type Placed } from '../../shared/layout.ts';

const MAX_BYTES = 20_000_000, MAX_TEXT = 200_000;
export const MAX_FILES = 100;
const CHORDPRO = /\.(cho|chopro|chordpro|crd|pro|cpm)$/i;
export const ACCEPT = '.txt,.text,.md,.cho,.chopro,.chordpro,.crd,.pro,.cpm,.docx,.rtf,.pdf,text/plain,application/pdf,application/rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** The text of each song in a file. A ChordPro file can hold several. Throws an Error to show to the user. */
export async function readSongs(file: File): Promise<string[]> {
  if (file.size > MAX_BYTES) throw new Error('This file is too large. The limit is 20 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (s: string) => strFromU8(bytes.subarray(0, s.length), true) === s;
  // Go by what is inside, because names and types are often wrong.
  let text: string;
  if (starts('%PDF')) text = await fromPdf(bytes);
  else if (starts('PK')) text = fromDocx(bytes);
  else if (starts('{\\rtf')) text = fromRtf(strFromU8(bytes, true));
  else if (starts('\xD0\xCF\x11\xE0')) throw new Error('Older Word files (.doc) can’t be read. Save it as .docx or PDF and try again.');
  else text = decode(bytes);
  if (/[\0-\x08\x0e-\x1a]/.test(text)) throw new Error('This kind of file can’t be read. Use text, ChordPro, Word (.docx), rich text or PDF.');
  if (!text.trim()) throw new Error('There is no text in this file. If it is a scan or a photo, it can’t be read.');
  const isChordPro = CHORDPRO.test(file.name) || /^\s*\{\s*(title|t|key|artist|subtitle|st|new_song|ns)\b/im.test(text);
  if (isChordPro) text = text.replace(/^#.*\r?\n?/gm, '');
  const songs = (isChordPro ? text.split(/^\s*\{\s*(?:new_song|ns)\s*(?::[^}]*)?\}\s*$/im) : [text]).filter((s) => s.trim());
  if (songs.some((s) => s.length > MAX_TEXT)) throw new Error('This is too long to be one song.');
  return songs;
}

/** A title from the file's name, for songs that do not state one. */
export const titleFromName = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_ ]*(chordpro|chords?|chart|lyrics)([-_ ]+[A-G][b#]?m?)?$/i, '')
  .replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || name;

function decode(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

// ---- How wide text is, so that chords can be matched to the words beneath them ----
type Font = { name: string; size: number; bold?: boolean };
const brush = document.createElement('canvas').getContext('2d')!;
function width(ch: string, f: Font): number {
  const name = f.name.toLowerCase();
  if (/courier|consolas|mono|menlo|monaco|andale/.test(name)) return f.size * 0.6;
  // Word's own fonts are missing from most devices. They are narrower than the stand-in, spaces above all.
  const narrow = /calibri|aptos|carlito/.test(name);
  if (narrow && ch === ' ') return f.size * 0.226;
  brush.font = `${f.bold ? 'bold ' : ''}100px "${f.name.replace(/["\\]/g, '')}", ${/times|cambria|georgia|garamond|serif|roman|palatino|book/.test(name) && !/sans/.test(name) ? '"Times New Roman", serif' : 'Arial, sans-serif'}`;
  return (brush.measureText(ch).width / 100) * f.size * (narrow ? 0.9 : 1);
}
class Page {
  lines: Placed[] = [];
  private now: Placed = { chars: [], end: 0, size: 0 };
  add(text: string, f: Font) {
    for (const ch of text) { this.now.chars.push({ ch, x: this.now.end }); this.now.end += width(ch, f); }
    if (text.trim()) this.now.size = Math.max(this.now.size, f.size);
  }
  /** Tab stops are in points; after the last one they come every half inch. */
  tab(stops: number[] = []) {
    this.now.chars.push({ ch: ' ', x: this.now.end });
    this.now.end = stops.find((s) => s > this.now.end + 0.5) ?? (Math.floor(this.now.end / 36 + 0.01) + 1) * 36;
  }
  newline() { this.lines.push(this.now); this.now = { chars: [], end: 0, size: 0 }; }
  text() { if (this.now.chars.length) this.newline(); return linesToText(this.lines); }
}

// ---- Word ----
function fromDocx(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes, { filter: (f) => /^word\/(document|styles)\.xml$/.test(f.name) && f.originalSize < MAX_BYTES }); } catch { files = {}; }
  if (!files['word/document.xml']) throw new Error('This document can’t be read. Save it as Word (.docx) or PDF and try again.');
  const xml = (name: string) => files[name] ? new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml') : null;
  const kid = (e: Element | null | undefined, name: string) => [...(e?.children ?? [])].find((c) => c.localName === name);
  const val = (e: Element | undefined, name = 'val') => e ? [...e.attributes].find((a) => a.localName === name)?.value : undefined;
  const on = (e: Element | undefined, was?: boolean) => e ? !['0', 'false'].includes(val(e) ?? '1') : was;
  const font = (rPr: Element | undefined, from: Font): Font => ({
    name: val(kid(rPr, 'rFonts'), 'ascii') ?? from.name, size: Number(val(kid(rPr, 'sz')) ?? from.size * 2) / 2 || from.size, bold: on(kid(rPr, 'b'), from.bold),
  });
  const styles = new Map<string, Element>();
  const sheet = xml('word/styles.xml');
  for (const s of sheet?.getElementsByTagNameNS('*', 'style') ?? []) styles.set(val(s, 'styleId') ?? '', s);
  const base = font(kid(sheet?.getElementsByTagNameNS('*', 'rPrDefault')[0], 'rPr'), { name: 'Calibri', size: 10 });
  const styled = (id: string | undefined, depth = 0): Font => {
    const s = id ? styles.get(id) : undefined;
    return s && depth < 10 ? font(kid(s, 'rPr'), styled(val(kid(s, 'basedOn')), depth + 1)) : base;
  };
  const normal = [...styles.values()].find((s) => val(s, 'default') === '1' && val(s, 'type') === 'paragraph');

  const doc = xml('word/document.xml')!, page = new Page();
  for (const e of [...doc.getElementsByTagNameNS('*', 'Fallback')]) e.remove(); // a second copy of text boxes
  for (const p of doc.getElementsByTagNameNS('*', 'p')) {
    if (!/wordprocessingml/.test(p.namespaceURI ?? '')) continue;
    const pPr = kid(p, 'pPr'), own = styled(val(kid(pPr, 'pStyle')) ?? val(normal, 'styleId'));
    const stops = [...(kid(pPr, 'tabs')?.children ?? [])].filter((t) => val(t) !== 'clear').map((t) => Number(val(t, 'pos')) / 20).filter((n) => n > 0).sort((a, b) => a - b);
    for (const e of p.querySelectorAll('*')) {
      if (e.parentElement?.localName !== 'r' || nearest(e) !== p) continue; // text boxes hold paragraphs of their own
      const f = font(kid(e.parentElement, 'rPr'), own);
      if (e.localName === 't') page.add(e.textContent ?? '', f);
      else if (e.localName === 'tab') page.tab(stops);
      else if (e.localName === 'noBreakHyphen') page.add('-', f);
      else if (e.localName === 'br' || e.localName === 'cr') page.newline();
    }
    page.newline();
  }
  return page.text();
}
const nearest = (e: Element) => { let p = e.parentElement; while (p && p.localName !== 'p') p = p.parentElement; return p; };

// ---- Rich text ----
const HIDDEN = new Set(['colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'footnote', 'listtable', 'listoverridetable', 'generator', 'themedata', 'xmlnstbl', 'fldinst']);
function fromRtf(s: string): string {
  const fonts = new Map<number, string>(), page = new Page();
  type State = { hide: boolean; table: boolean; font: number; size: number; bold: boolean; skip: number };
  let st: State = { hide: false, table: false, font: 0, size: 12, bold: false, skip: 1 }, drop = 0, naming = 0;
  const stack: State[] = [], cp1252 = new TextDecoder('windows-1252');
  const put = (t: string) => {
    if (drop) { drop--; return; }
    if (st.table) fonts.set(naming, (fonts.get(naming) ?? '') + t);
    else if (!st.hide) page.add(t, { name: (fonts.get(st.font) ?? 'Arial').replace(/;.*/s, '').replace(/-(Bold|Regular).*$/, ''), size: st.size, bold: st.bold });
  };
  const breakLine = () => { if (!st.hide && !st.table) page.newline(); };
  for (const m of s.matchAll(/\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n])/gi)) {
    const [, word, num, hex, sign, brace, ch] = m, n = Number(num);
    if (brace === '{') { stack.push(st); st = { ...st }; drop = 0; } else if (brace) { st = stack.pop() ?? st; drop = 0; }
    else if (ch) put(ch);
    else if (hex) put(cp1252.decode(new Uint8Array([parseInt(hex, 16)])));
    else if (sign) {
      if (sign === '*') st.hide = true;
      else if (sign === '\n' || sign === '\r') breakLine();
      else if ('\\{}'.includes(sign)) put(sign); else if (sign === '~') put(' '); else if (sign === '_') put('-');
    } else if (word === 'fonttbl') st.table = true;
    else if (HIDDEN.has(word)) st.hide = true;
    else if (word === 'u') { drop = 0; put(String.fromCharCode(n < 0 ? n + 65536 : n)); drop = st.skip; }
    else if (word === 'uc') st.skip = n;
    else if (word === 'f') { if (st.table) naming = n; else st.font = n; }
    else if (word === 'fs') st.size = n / 2 || st.size;
    else if (word === 'b') st.bold = num !== '0';
    else if (word === 'plain') { st.bold = false; st.size = 12; }
    else if (word === 'par' || word === 'line' || word === 'row' || word === 'page') breakLine();
    else if (word === 'tab' || word === 'cell') { if (!st.hide && !st.table) page.tab(); }
    else { const c = { lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emdash: '—', endash: '–', bullet: '•' }[word]; if (c) put(c); }
  }
  return page.text();
}

// ---- PDF ----
type Piece = { s: string; x: number; y: number; w: number; size: number; font: string };
async function fromPdf(data: Uint8Array): Promise<string> {
  let pdf: typeof import('pdfjs-dist/legacy/build/pdf.mjs');
  try {
    pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
    pdf.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href;
  } catch { throw new Error('The PDF reader couldn’t be loaded. Connect to the internet and try again.'); }
  const task = pdf.getDocument({ data, verbosity: 0 });
  try {
    const doc = await task.promise, lines: Placed[] = [];
    if (doc.numPages > 30) throw new Error('This PDF has more than 30 pages. Split it into one file per song.');
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), { items, styles } = await page.getTextContent();
      const pieces = items.flatMap((i): Piece[] => 'str' in i && i.str.trim() ? [{ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, size: Math.hypot(i.transform[2], i.transform[3]) || 10,
        font: { serif: 'Times New Roman', monospace: 'Courier New' }[styles[i.fontName]?.fontFamily ?? ''] ?? 'Arial' }] : []);
      for (const column of columns(pieces)) { if (lines.length) lines.push({ chars: [], end: 0, size: 0 }); lines.push(...rows(column)); }
    }
    return linesToText(lines);
  } catch (e) {
    const name = (e as Error).name;
    if (name === 'PasswordException') throw new Error('This PDF is locked with a password.');
    if (name === 'InvalidPDFException') throw new Error('This PDF is damaged and can’t be read.');
    throw e;
  } finally { void task.destroy(); }
}
/** Charts are often printed in two columns. Split a page where a second set of lines starts at one position. */
function columns(all: Piece[]): Piece[][] {
  if (!all.length) return [];
  const left = Math.min(...all.map((p) => p.x)), right = Math.max(...all.map((p) => p.x + p.w)), span = right - left;
  for (const x of [...new Set(all.map((p) => Math.round(p.x)))].sort((a, b) => a - b)) {
    if (x < left + span * 0.35 || x > left + span * 0.75) continue;
    const at = all.filter((p) => Math.abs(p.x - x) < 2), top = Math.max(...at.map((p) => p.y + p.size));
    const body = all.filter((p) => p.y < top), over = all.filter((p) => p.y >= top);
    const crossing = body.filter((p) => p.x < x - 2 && p.x + p.w > x - 4);
    const l = body.filter((p) => p.x < x - 2), r = body.filter((p) => p.x >= x - 2);
    if (new Set(at.map((p) => Math.round(p.y))).size >= 4 && !crossing.length && new Set(l.map((p) => Math.round(p.y))).size >= 4) return [[...over, ...l], r];
  }
  return [all];
}
function rows(pieces: Piece[]): Placed[] {
  const sorted = [...pieces].sort((a, b) => b.y - a.y), groups: { y: number; size: number; items: Piece[] }[] = [];
  for (const p of sorted) {
    const g = groups.at(-1);
    if (g && g.y - p.y < Math.max(g.size, p.size) * 0.45) { g.items.push(p); g.size = Math.max(g.size, p.size); } else groups.push({ y: p.y, size: p.size, items: [p] });
  }
  const gaps = groups.slice(1).map((g, i) => groups[i].y - g.y).sort((a, b) => a - b), usual = gaps[gaps.length >> 1] ?? 0;
  const out: Placed[] = [];
  groups.forEach((g, i) => {
    if (i && groups[i - 1].y - g.y > usual * 1.5) out.push({ chars: [], end: 0, size: 0 });
    const line: Placed = { chars: [], end: 0, size: g.size };
    for (const p of g.items.sort((a, b) => a.x - b.x)) {
      if (line.chars.length && p.x - line.end > p.size * 0.15 && line.chars.at(-1)!.ch !== ' ') line.chars.push({ ch: ' ', x: line.end });
      const each = [...p.s].map((c) => width(c, { name: p.font, size: 10 })), total = each.reduce((a, b) => a + b, 0) || 1;
      let x = p.x;
      [...p.s].forEach((ch, k) => { line.chars.push({ ch, x }); x += (each[k] / total) * p.w; });
      line.end = p.x + p.w;
    }
    out.push(line);
  });
  return out;
}
