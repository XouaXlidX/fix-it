export type Env = {
  DB: D1Database;
  SETUP_TOKEN?: string;
  APP_SECRET?: string;
  BACKUP_TOKEN?: string;
};

export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 423 | 429 | 500, public code: string, message: string) {
    super(message);
  }
}
export const bad = (message: string) => new ApiError(400, 'invalid', message);
export const notFound = (what: string) => new ApiError(404, 'not_found', `${what} introuvable`);
export const conflict = (code: string, message: string) => new ApiError(409, code, message);

export const now = () => new Date().toISOString();

// Tunisia is UTC+1 all year (no DST).
const TUNIS_MS = 3_600_000;
export const tunisYear = (d = new Date()) => new Date(d.getTime() + TUNIS_MS).getUTCFullYear();
export function periodStart(period: 'day' | 'month', d = new Date()): string {
  const t = new Date(d.getTime() + TUNIS_MS);
  const start = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), period === 'day' ? t.getUTCDate() : 1);
  return new Date(start - TUNIS_MS).toISOString();
}

type Body = Record<string, unknown>;

export async function readJson(req: Request): Promise<Body> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Requête invalide');
  return body as Body;
}

export function text(b: Body, key: string, label: string, max = 500): string | null {
  const v = b[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw bad(`${label} : valeur invalide`);
  const s = v.trim();
  if (s.length > max) throw bad(`${label} : ${max} caractères maximum`);
  return s || null;
}
export function required(b: Body, key: string, label: string, max = 500): string {
  const s = text(b, key, label, max);
  if (!s) throw bad(`${label} : champ obligatoire`);
  return s;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function uuid(b: Body, key = 'id'): string {
  const v = b[key];
  if (typeof v !== 'string' || !UUID.test(v)) throw bad(`${key} : identifiant invalide`);
  return v;
}
/** Millimes. The cap (1,000,000 DT) catches typing errors. */
export function money(b: Body, key: string, label: string, opts: { min?: number } = {}): number {
  const v = b[key];
  const min = opts.min ?? 0;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > 1_000_000_000) {
    throw bad(`${label} : montant invalide`);
  }
  return v;
}
export function dateOnly(b: Body, key: string, label: string): string | null {
  const s = text(b, key, label, 10);
  if (s && (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)))) throw bad(`${label} : date invalide`);
  return s;
}
/** Keeps digits, drops the Tunisian country code so one number has one form. */
export function phone(b: Body, key = 'phone'): string | null {
  const s = text(b, key, 'Téléphone', 30);
  if (!s) return null;
  const digits = s.replace(/[^\d]/g, '').replace(/^00/, '').replace(/^216(?=\d{8}$)/, '');
  if (digits.length < 8 || digits.length > 15) throw bad('Téléphone : numéro invalide');
  return digits;
}

export const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

export function audit(db: D1Database, action: string, entity: string, id: string | null, data?: unknown) {
  return db
    .prepare('INSERT INTO audit_logs (at, action, entity, entity_id, data) VALUES (?,?,?,?,?)')
    .bind(now(), action, entity, id, data === undefined ? null : JSON.stringify(data));
}

/**
 * D1 has no interactive transactions, only atomic batches. Business rules are
 * therefore written inside the SQL: when a rule fails the value becomes NULL,
 * a NOT NULL constraint fires and the whole batch rolls back.
 */
export const isConstraint = (e: unknown) => /constraint/i.test(String((e as Error)?.message ?? e));
