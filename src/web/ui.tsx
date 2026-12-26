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
export function Text(p: { id: string; label: string; value: string; on: (v: string) => void; hint?: string; wide?: boolean; area?: boolean; type?: 'text' | 'password' | 'tel' | 'date'; required?: boolean; list?: string[]; mode?: 'numeric' | 'tel'; max?: number; auto?: string }) {
  const props = {
    id: p.id, value: p.value, required: p.required, maxLength: p.max, inputMode: p.mode, autocomplete: p.auto ?? 'off',
    onInput: (e: Event) => p.on((e.currentTarget as HTMLInputElement).value),
  };
  return (
    <Field id={p.id} label={p.label} hint={p.hint} wide={p.wide}>
      {p.area ? <textarea {...props} rows={2} /> : <input {...props} {...({ type: p.type ?? 'text', list: p.list && `${p.id}-list` } as { type: 'text' })} />}
      {p.list && <datalist id={p.id + '-list'}>{p.list.map((x) => <option key={x} value={x} />)}</datalist>}
    </Field>
  );
}
export function Money(p: { id: string; label: string; value: string; on: (v: string) => void; hint?: string; required?: boolean }) {
  const bad = p.value.trim() !== '' && parseDt(p.value) === null;
  return (
    <Field id={p.id} label={p.label} hint={bad ? 'Montant invalide, exemple : 35 ou 35,500' : p.hint}>
      <span class="money"><input id={p.id} inputMode="decimal" autocomplete="off" value={p.value} required={p.required} aria-invalid={bad}
        onInput={(e) => p.on(e.currentTarget.value)} placeholder="0" /><i>DT</i></span>
    </Field>
  );
}
export function Dialog(p: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={p.title} onCancel={(e) => { e.preventDefault(); p.onClose(); }}>
      <header><h2>{p.title}</h2><button type="button" class="ghost" onClick={p.onClose} aria-label="Fermer"><Icon n="close" /></button></header>
      {p.children}
    </dialog>
  );
}

const PATHS = {
  home: 'M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6',
  wrench: 'M14.5 6.5a4 4 0 0 1 5-3.9l-2.4 2.4.4 2.1 2.1.4L22 5.1a4 4 0 0 1-5.4 4.8L7.4 19.1a2 2 0 0 1-2.9-2.9l9.2-9.2a4 4 0 0 1 .8-.5Z',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.4-3.6 3-5.5 6.5-5.5s6.1 1.9 6.5 5.5M16 4.4a3.5 3.5 0 0 1 0 6.2M18.5 14.9c1.8.8 2.8 2.5 3 5.1',
  cash: 'M3 7h18v11H3zM12 15a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM6 10.5v.01M18 14.5v.01',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  print: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
};
export const Icon = ({ n }: { n: keyof typeof PATHS }) => <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} /></svg>;
