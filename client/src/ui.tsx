import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isMinorKey, keyChoices, shiftKey, type Notation } from '../../shared/music.ts';
import { COLOURS, paletteOf, PALETTES } from './palettes.ts';

// ---- Messages ----
const Toast = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(Toast);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  const n = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  // Re-opening the popover puts messages above any dialog that is open.
  useEffect(() => {
    const el = box.current;
    if (!el?.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (items.length) el.showPopover();
  }, [items]);
  const show = useCallback((text: string) => {
    const id = ++n.current;
    setItems((x) => [...x.slice(-2), { id, text }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4500);
  }, []);
  return <Toast.Provider value={show}>{children}
    <div ref={box} popover="manual" className="toasts" role="status" aria-live="polite">{items.map((i) => <div key={i.id} className="toast">{i.text}</div>)}</div>
  </Toast.Provider>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title}
    onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}
    onClick={(e) => { if (e.target === e.currentTarget && !wide) onClose(); }}>
    <div className="dialog-body">
      <header className="row"><h2 className="grow">{title}</h2><button className="quiet" onClick={onClose}>Close</button></header>
      {children}
    </div>
  </dialog>;
}

// ---- Data loading ----
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let on = true;
    setError('');
    load().then((d) => on && setData(d), (e) => on && setError(e.message));
    return () => { on = false; };
  }, [...deps, tick]);
  return { data, setData, error, reload: () => setTick((t) => t + 1) };
}

// ---- Keys ----
type KeyProps = { value: string | null; home?: string | null; mode?: 'major' | 'minor' | 'both'; onChange: (k: string) => void; label?: string; empty?: string };
export function KeySelect({ value, home, mode = 'both', onChange, label = 'Key', empty = 'Choose key' }: KeyProps) {
  const group = (minor: boolean) => keyChoices(minor, home ?? value).map((k) => <option key={k} value={k}>{k}</option>);
  return <select aria-label={label} value={value ?? ''} onChange={(e) => e.target.value && onChange(e.target.value)}>
    {!value && <option value="">{empty}</option>}
    {mode === 'both' ? <><optgroup label="Major">{group(false)}</optgroup><optgroup label="Minor">{group(true)}</optgroup></> : group(mode === 'minor')}
  </select>;
}
export const modeOf = (key: string | null, notation: Notation = 'letters'): 'major' | 'minor' | 'both' =>
  !key || notation === 'numbers' ? 'both' : isMinorKey(key) ? 'minor' : 'major';

export function KeyStepper(p: KeyProps) {
  const step = (n: number) => p.value && p.onChange(shiftKey(p.value, n, p.home));
  return <span className="joined">
    <button aria-label="Down a semitone" disabled={!p.value} onClick={() => step(-1)}>−</button>
    <KeySelect {...p} />
    <button aria-label="Up a semitone" disabled={!p.value} onClick={() => step(1)}>+</button>
  </span>;
}

export function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <span className="joined" role="group" aria-label={label}>
    {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
  </span>;
}

export const Gear = () => <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
  <path d="M10.3 2h3.4l.5 2.9 1.9.8 2.4-1.7 2.4 2.4-1.7 2.4.8 1.9 2.9.5v3.4l-2.9.5-.8 1.9 1.7 2.4-2.4 2.4-2.4-1.7-1.9.8-.5 2.9h-3.4l-.5-2.9-1.9-.8-2.4 1.7-2.4-2.4 1.7-2.4-.8-1.9-2.9-.5v-3.4l2.9-.5.8-1.9-1.7-2.4 2.4-2.4 2.4 1.7 1.9-.8z" transform="translate(0 -.9)" /><circle cx="12" cy="12" r="3.2" />
</svg>;

// ---- This device's display settings ----
/** Fonts that come with phones and computers, so there is nothing to download and they work offline. */
const FONTS = {
  sans: ['Sans serif', 'ui-sans-serif, system-ui, sans-serif'],
  wide: ['Sans serif, wide', 'Verdana, "DejaVu Sans", sans-serif'],
  condensed: ['Sans serif, condensed', '"Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif-condensed, sans-serif'],
  serif: ['Serif', 'Georgia, "Noto Serif", serif'],
  mono: ['Monospace', 'ui-monospace, Menlo, Consolas, "Roboto Mono", monospace'],
} satisfies Record<string, [string, string]>;
type Font = keyof typeof FONTS;
const fontFamily = (f: Font) => (FONTS[f] ?? FONTS.sans)[1];
export type Display = { size: number; font: Font; theme: 'auto' | 'light' | 'dark'; palette: string; notation: Notation | null };
const DEFAULTS: Display = { size: 20, font: 'sans', theme: 'auto', palette: 'original', notation: null };
export function readStore<T>(key: string, fallback: T): T {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return fallback; }
}
export function writeStore(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }

const darkDevice = matchMedia('(prefers-color-scheme: dark)');
/** Whether this screen is light or dark right now. "Auto" follows the device. */
function useMode(theme: Display['theme']): 'light' | 'dark' {
  const [dark, setDark] = useState(darkDevice.matches);
  useEffect(() => {
    const look = () => setDark(darkDevice.matches);
    look(); darkDevice.addEventListener('change', look);
    return () => darkDevice.removeEventListener('change', look);
  }, []);
  return theme === 'auto' ? (dark ? 'dark' : 'light') : theme;
}

const DisplayCtx = createContext<[Display, (d: Partial<Display>) => void]>([DEFAULTS, () => {}]);
export const useDisplay = () => useContext(DisplayCtx);
export function DisplayProvider({ children }: { children: ReactNode }) {
  const [d, set] = useState(() => readStore('display', DEFAULTS));
  const mode = useMode(d.theme);
  useLayoutEffect(() => {
    writeStore('display', d);
    if (d.theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = d.theme;
    document.documentElement.style.setProperty('--song-size', d.size + 'px');
    document.documentElement.style.setProperty('--song-font', fontFamily(d.font));
    const colours = paletteOf(d.palette)[mode].split(' ');
    COLOURS.forEach((name, i) => document.documentElement.style.setProperty('--' + name, colours[i]));
  }, [d, mode]);
  return <DisplayCtx.Provider value={[d, (p) => set((x) => ({ ...x, ...p }))]}>{children}</DisplayCtx.Provider>;
}
export function DisplayControls() {
  const [d, set] = useDisplay();
  const mode = useMode(d.theme);
  return <>
    <div className="setting"><span>Text size</span><span className="joined">
      <button aria-label="Smaller text" disabled={d.size <= 12} onClick={() => set({ size: d.size - 2 })}>A−</button>
      <output>{d.size}</output>
      <button aria-label="Larger text" disabled={d.size >= 48} onClick={() => set({ size: d.size + 2 })}>A+</button>
    </span></div>
    <div className="setting"><span>Song font</span>
      <select aria-label="Song font" value={d.font} style={{ fontFamily: fontFamily(d.font) }} onChange={(e) => set({ font: e.target.value as Font })}>
        {Object.entries(FONTS).map(([id, [name, family]]) => <option key={id} value={id} style={{ fontFamily: family }}>{name}</option>)}
      </select></div>
    <div className="setting"><span>Screen</span>
      <Choice label="Screen" value={d.theme} onChange={(theme) => set({ theme })} options={[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]} /></div>
    <div className="stack tight"><span>Colours</span><div className="palettes" role="group" aria-label="Colours">
      {PALETTES.map((p) => <button key={p.id} type="button" aria-pressed={p === paletteOf(d.palette)} onClick={() => set({ palette: p.id })}>
        <span className="swatch" aria-hidden="true">{[0, 2, 5].map((i) => <i key={i} style={{ background: p[mode].split(' ')[i] }} />)}</span>{p.name}</button>)}
    </div></div>
  </>;
}
