export type Status = 'en_attente' | 'en_cours' | 'terminee' | 'livree' | 'annulee';
export type Payment = {
  id: string; ref: string; repair_id: string; amount: number; note: string | null; created_at: string;
  voided_at: string | null; void_reason: string | null; repair_ref?: string; brand?: string; model?: string | null;
  client_name?: string; client_phone?: string | null; repair_total?: number; repair_remaining?: number;
};
export type Repair = {
  id: string; ref: string; client_id: string; client_name: string; client_phone: string | null;
  brand: string; model: string | null; imei: string | null; device_state: string | null; accessories: string | null;
  issue: string; diagnosis: string | null; parts_price: number; labour_price: number; total: number; paid: number;
  remaining: number; status: Status; promised_at: string | null; received_at: string; delivered_at: string | null;
  updated_at: string; events?: { at: string; status: Status; note: string | null }[]; payments?: Payment[];
};
export type Client = {
  id: string; name: string; phone: string | null; notes: string | null; debt?: number; repairs?: number | Repair[]; payments?: Payment[];
};
export type CashSession = {
  id: string; opened_at: string; opening_amount: number; balance: number; closed_at: string | null;
  expected_amount: number | null; counted_amount: number | null; difference: number | null; note: string | null;
};
export type Movement = {
  id: string; direction: 'in' | 'out'; kind: 'payment' | 'payment_void' | 'expense' | 'withdrawal' | 'deposit';
  amount: number; payment_id: string | null; label: string | null; client_name: string | null; created_at: string;
};

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

type Transport = (req: Request) => Promise<Response>;
let transport: Transport = (req) => fetch(req);
let onAuth: (state: 'login' | 'locked') => void = () => {};
export let demo = false;
export const useDemo = (t: Transport) => { transport = t; demo = true; };
export const onAuthLost = (fn: typeof onAuth) => { onAuth = fn; };

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await transport(new Request(new URL('/api' + path, demo ? 'https://demo.invalid' : location.origin), {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(demo ? {} : { signal: AbortSignal.timeout(20_000) }),
    }));
  } catch {
    // Safe to retry: every creation carries its own id, the server ignores repeats.
    throw new ApiError(0, 'offline', 'Pas de connexion. Rien n’est perdu : vérifiez internet et réessayez.');
  }
  const data = await res.json().catch(() => null) as { error?: string; message?: string } | null;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) onAuth('login');
    if (res.status === 423) onAuth('locked');
    throw new ApiError(res.status, data?.error ?? 'server', data?.message ?? 'Erreur du serveur');
  }
  return data as T;
}
export const get = <T,>(p: string) => api<T>('GET', p);
export const post = <T,>(p: string, b: unknown = {}) => api<T>('POST', p, b);
export const put = <T,>(p: string, b: unknown) => api<T>('PUT', p, b);
export const patch = <T,>(p: string, b: unknown) => api<T>('PATCH', p, b);
export const del = <T,>(p: string) => api<T>('DELETE', p);

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
/** Slow on purpose. The secret itself never leaves this device. */
export async function stretch(secret: string, salt: string, use: 'pw' | 'pin'): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`${use}:${salt}`), iterations: 600_000 }, key, 256);
  return hex(new Uint8Array(bits));
}
