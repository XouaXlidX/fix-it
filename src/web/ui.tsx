import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { get } from './api';
import { parseDt, STATUS } from './format';
import type { Status } from './api';

// ---- Navigation: plain hashes such as #reparations or #reparation-<id>
export const go = (hash: string) => { location.hash = hash; };
export function useRoute(): string {
  const [r, set] = useState(location.hash.slice(1));
  useEffect(() => {
    const on = () => { set(location.hash.slice(1)); scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r || 'accueil';
}

// ---- Theme (Light / Dark shadcn-admin)
export function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('fixit-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('fixit-theme', theme); } catch { /* ignore */ }
  }, [theme]);
  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  return { theme, setTheme, toggle };
}

// ---- Data
/** Reloads when the path changes and when the app comes back to the front, so phone and PC stay in step. */
export function useLoad<T>(path: string | null) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const n = ++latest.current;
    if (path === null) return set({ path });
    try {
      const data = await get<T>(path);
      if (n === latest.current) set({ path, data });
    } catch (e) {
      if (n === latest.current) set((s) => ({ path, data: s.path === path ? s.data : undefined, error: (e as Error).message }));
    }
  }, [path]);
  useEffect(() => {
    void reload();
    const on = () => { if (!document.hidden) void reload(); };
    document.addEventListener('visibilitychange', on);
    addEventListener('fixit:refresh', on);
    return () => { latest.current++; document.removeEventListener('visibilitychange', on); removeEventListener('fixit:refresh', on); };
  }, [reload]);
  // While a new search loads, keep showing the previous list.
  return { data: state.data, error: state.error, reload };
}
/** Runs a save once at a time and keeps the message when it fails. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await fn(); } catch (e) { setError((e as Error).message); }
    lock.current = false; setBusy(false);
  };
  return { busy, error, setError, run };
}
export function useDebounced<T>(v: T, ms = 250): T {
  const [d, set] = useState(v);
  useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v]);
  return d;
}

// ---- Pieces
export const Badge = ({ s }: { s: Status }) => <span class={`badge ${s}`}>{STATUS[s]}</span>;
export const ErrorText = ({ children }: { children?: ComponentChildren }) => children ? <p class="error" role="alert">{children}</p> : null;

export function Field(p: { id: string; label: string; hint?: string; children: ComponentChildren; wide?: boolean }) {
  return <div class={p.wide ? 'field wide' : 'field'}><label for={p.id}>{p.label}</label>{p.children}{p.hint && <small>{p.hint}</small>}</div>;
}
export function Text(p: {
  id: string; label: string; value: string; on: (v: string) => void; hint?: string; wide?: boolean;
  area?: boolean; type?: 'text' | 'password' | 'tel' | 'date' | 'email' | 'number'; required?: boolean;
  list?: string[]; mode?: 'numeric' | 'tel'; max?: number; auto?: string; placeholder?: string; min?: number;
}) {
  const props = {
    id: p.id, value: p.value, required: p.required, maxLength: p.max, inputMode: p.mode,
    autocomplete: p.auto ?? 'off', placeholder: p.placeholder, min: p.min,
    onInput: (e: Event) => p.on((e.currentTarget as HTMLInputElement).value),
  };
  return (
    <Field id={p.id} label={p.label} hint={p.hint} wide={p.wide}>
      {p.area
        ? <textarea {...props} rows={2} />
        : <input {...props} {...({ type: p.type ?? 'text', list: p.list && `${p.id}-list` } as { type: 'text' })} />}
      {p.list && <datalist id={p.id + '-list'}>{p.list.map((x) => <option key={x} value={x} />)}</datalist>}
    </Field>
  );
}
export function Select(p: {
  id: string; label: string; value: string; on: (v: string) => void;
  options: { value: string; label: string }[]; hint?: string; wide?: boolean; required?: boolean;
}) {
  return (
    <Field id={p.id} label={p.label} hint={p.hint} wide={p.wide}>
      <select id={p.id} value={p.value} required={p.required} onChange={(e) => p.on(e.currentTarget.value)}>
        {p.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );
}
export function Money(p: { id: string; label: string; value: string; on: (v: string) => void; hint?: string; required?: boolean; wide?: boolean }) {
  const bad = p.value.trim() !== '' && parseDt(p.value) === null;
  return (
    <Field id={p.id} label={p.label} hint={bad ? 'Montant invalide, exemple : 35 ou 35,500' : p.hint} wide={p.wide}>
      <span class="money"><input id={p.id} inputMode="decimal" autocomplete="off" value={p.value} required={p.required} aria-invalid={bad}
        onInput={(e) => p.on(e.currentTarget.value)} placeholder="0" /><i>DT</i></span>
    </Field>
  );
}

/**
 * shadcn-style Modal Dialog.
 * Stays inside the app shell DOM (not top-layer showModal) so screen locking cleanly hides
 * the shell without discarding half-filled form inputs.
 */
export function Dialog(p: {
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
  onClose: () => void;
  children: ComponentChildren;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') p.onClose(); };
    addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [p.onClose]);

  const sizeClass = p.size === 'lg' ? ' modal-lg' : p.size === 'sm' ? ' modal-sm' : '';
  return (
    <div class="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <dialog open class={`modal-dialog${sizeClass}`} role="dialog" aria-modal="true" aria-label={p.title}>
        <header>
          <div>
            <h2>{p.title}</h2>
            {p.description && <p>{p.description}</p>}
          </div>
          <button type="button" class="subtle icon-btn sm" onClick={p.onClose} aria-label="Fermer">
            <Icon n="close" />
          </button>
        </header>
        <div class="modal-body">
          {p.children}
        </div>
      </dialog>
    </div>
  );
}

const PATHS = {
  home: 'M3 10.5 12 3l9 7.5M5 9.5V20h14V9.5M9.5 20v-6h5v6',
  wrench: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  cash: 'M2 7h20v11H2zM12 15a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM6 10.5v.01M18 14.5v.01',
  box: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16ZM3.3 7l8.7 5 8.7-5M12 22V12',
  truck: 'M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14M17 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  bag: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0',
  receipt: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1ZM8 7h8M8 11h8M8 15h5',
  plus: 'M12 5v14M5 12h14',
  close: 'M18 6 6 18M6 6l12 12',
  back: 'M15 18l-6-6 6-6',
  print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
  lock: 'M5 11h14v10H5zM7.5 11V7.5a4.5 4.5 0 0 1 9 0V11',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  sun: 'M12 4V2M12 22v-2M4.93 4.93 3.51 3.51M20.49 20.49l-1.42-1.42M4 12H2M22 12h-2M4.93 19.07l-1.42 1.42M20.49 3.51l-1.42 1.42M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  panel: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM9 3v18',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.35-4.35',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
  alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0ZM12 9v4M12 17h.01',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  wallet: 'M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M18 12a2 2 0 0 0 0 4h4v-4Z',
  trendingUp: 'M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6',
  trendingDown: 'M22 17 13.5 8.5 8.5 13.5 2 7M16 17h6v-6',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 6v6l4 2',
  check: 'M20 6 9 17l-5-5',
  phone: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.7 2.8a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.35 1.84.58 2.8.7A2 2 0 0 1 22 16.92Z',
  'message-circle': 'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z',
  mail: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm18 3-10 7L2 7',
  scan: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10M12 7v10',
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ n }: { n: IconName }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} /></svg>
);
