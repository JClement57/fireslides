import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { isMinorKey, keyChoices, shiftKey, type Notation } from '../../shared/music.ts';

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

// ---- This device's display settings ----
export type Display = { size: number; theme: 'auto' | 'light' | 'dark'; notation: Notation | null };
const DEFAULTS: Display = { size: 20, theme: 'auto', notation: null };
export function readStore<T>(key: string, fallback: T): T {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return fallback; }
}
export function writeStore(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }

const DisplayCtx = createContext<[Display, (d: Partial<Display>) => void]>([DEFAULTS, () => {}]);
export const useDisplay = () => useContext(DisplayCtx);
export function DisplayProvider({ children }: { children: ReactNode }) {
  const [d, set] = useState(() => readStore('display', DEFAULTS));
  useEffect(() => {
    writeStore('display', d);
    if (d.theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = d.theme;
    document.documentElement.style.setProperty('--song-size', d.size + 'px');
  }, [d]);
  return <DisplayCtx.Provider value={[d, (p) => set((x) => ({ ...x, ...p }))]}>{children}</DisplayCtx.Provider>;
}
export function DisplayControls() {
  const [d, set] = useDisplay();
  return <>
    <div className="setting"><span>Text size</span><span className="joined">
      <button aria-label="Smaller text" disabled={d.size <= 12} onClick={() => set({ size: d.size - 2 })}>A−</button>
      <output>{d.size}</output>
      <button aria-label="Larger text" disabled={d.size >= 48} onClick={() => set({ size: d.size + 2 })}>A+</button>
    </span></div>
    <div className="setting"><span>Screen</span>
      <Choice label="Screen" value={d.theme} onChange={(theme) => set({ theme })} options={[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]} /></div>
  </>;
}
