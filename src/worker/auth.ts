import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { ApiError, audit, bad, conflict, now, readJson, type Env } from './lib';

/*
 * The browser stretches the password/PIN with PBKDF2 (600k rounds) and sends only
 * the derived key. The Workers free plan gives ~10 ms CPU per request, too little to
 * do that here. We store HMAC(APP_SECRET, derived key), so a leaked database alone
 * can neither be replayed nor brute-forced.
 */
const COOKIE = '__Host-fixit';
const SESSION_DAYS = 30;
const IDLE_LOCK_MS = 15 * 60_000;
const MAX_PIN_FAILS = 5;
const WINDOW_MS = 15 * 60_000;
const MAX_FAILS_PER_IP = 5;
const MAX_FAILS_TOTAL = 50;

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) =>
  [...(b instanceof Uint8Array ? b : new Uint8Array(b))].map((x) => x.toString(16).padStart(2, '0')).join('');
const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function hmac(secret: string | undefined, value: string): Promise<string> {
  if (!secret) throw new ApiError(500, 'config', 'APP_SECRET manquant');
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
}
/** Compares digests, so timing reveals nothing about the inputs. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

function derived(b: Record<string, unknown>, key: string): string {
  const v = b[key];
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw bad('Identifiants invalides');
  return v;
}
const setting = (db: D1Database, key: string) =>
  db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<string>('value');

type C = Context<{ Bindings: Env }>;
type Session = { token_hash: string; expires_at: string; last_seen: string; locked: number; pin_fails: number };

async function currentSession(c: C): Promise<Session | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const s = await c.env.DB.prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(await sha256(token), now())
    .first<Session>();
  if (!s) return null;
  const idle = Date.now() - Date.parse(s.last_seen);
  if (!s.locked && idle > IDLE_LOCK_MS) {
    await c.env.DB.prepare('UPDATE sessions SET locked = 1 WHERE token_hash = ?').bind(s.token_hash).run();
    s.locked = 1;
  } else if (!s.locked && idle > 60_000) {
    await c.env.DB.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').bind(now(), s.token_hash).run();
  }
  return s;
}

async function startSession(c: C) {
  const token = randomHex(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()),
    c.env.DB.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, last_seen, user_agent) VALUES (?,?,?,?,?)')
      .bind(await sha256(token), now(), expires.toISOString(), now(), (c.req.header('user-agent') ?? '').slice(0, 200)),
    audit(c.env.DB, 'login', 'session', null),
  ]);
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', expires });
}

export const requireSession: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const s = await currentSession(c);
  if (!s) throw new ApiError(401, 'login', 'Connectez-vous');
  if (s.locked) throw new ApiError(423, 'locked', 'Application verrouillée');
  await next();
};

/** Counts this attempt before checking it, so parallel guesses cannot slip through. */
async function throttle(c: C): Promise<number> {
  const db = c.env.DB;
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const res = await db.batch<{ id: number; mine: number; total: number }>([
    db.prepare('DELETE FROM login_attempts WHERE at <= ?').bind(since),
    db.prepare('INSERT INTO login_attempts (at, ip, success) VALUES (?,?,0) RETURNING id').bind(now(), ip),
    db.prepare('SELECT COALESCE(SUM(ip = ?),0) AS mine, COUNT(*) AS total FROM login_attempts WHERE success = 0').bind(ip),
  ]);
  const count = res[2]!.results[0]!;
  if (count.mine > MAX_FAILS_PER_IP || count.total > MAX_FAILS_TOTAL) {
    throw new ApiError(429, 'throttled', 'Trop de tentatives. Réessayez dans 15 minutes.');
  }
  return res[1]!.results[0]!.id;
}
const clearAttempt = (db: D1Database, id: number) =>
  db.prepare('UPDATE login_attempts SET success = 1 WHERE id = ?').bind(id).run();

export const auth = new Hono<{ Bindings: Env }>()
  .get('/status', async (c) => {
    const salt = await setting(c.env.DB, 'auth_salt');
    const s = salt ? await currentSession(c) : null;
    return c.json({ state: !salt ? 'setup' : !s ? 'login' : s.locked ? 'locked' : 'open', salt });
  })
  .post('/setup', async (c) => {
    const b = await readJson(c.req.raw);
    const attempt = await throttle(c);
    if (!c.env.SETUP_TOKEN || !(await safeEqual(String(b.setup_token ?? ''), c.env.SETUP_TOKEN))) {
      throw new ApiError(403, 'setup_token', "Code d'installation incorrect");
    }
    const salt = b.salt;
    if (typeof salt !== 'string' || !/^[0-9a-f]{32}$/.test(salt)) throw bad('Requête invalide');
    const db = c.env.DB;
    const put = (k: string, v: string) => db.prepare('INSERT INTO settings (key, value) VALUES (?,?)').bind(k, v);
    try {
      await db.batch([
        put('auth_salt', salt),
        put('password_hash', await hmac(c.env.APP_SECRET, 'pw:' + derived(b, 'password_key'))),
        put('pin_hash', await hmac(c.env.APP_SECRET, 'pin:' + derived(b, 'pin_key'))),
        audit(db, 'setup', 'settings', null),
      ]);
    } catch (e) {
      if (/constraint/i.test(String(e))) throw conflict('already_setup', 'Le compte existe déjà');
      throw e;
    }
    await clearAttempt(db, attempt);
    await startSession(c);
    return c.json({ ok: true });
  })
  .post('/login', async (c) => {
    const b = await readJson(c.req.raw);
    const attempt = await throttle(c);
    const stored = await setting(c.env.DB, 'password_hash');
    const given = await hmac(c.env.APP_SECRET, 'pw:' + derived(b, 'password_key'));
    if (!stored || !(await safeEqual(given, stored))) {
      throw new ApiError(403, 'wrong_password', 'Mot de passe incorrect');
    }
    await clearAttempt(c.env.DB, attempt);
    await startSession(c);
    return c.json({ ok: true });
  })
  .post('/unlock', async (c) => {
    const b = await readJson(c.req.raw);
    const s = await currentSession(c);
    if (!s) throw new ApiError(401, 'login', 'Connectez-vous');
    const db = c.env.DB;
    const fails = await db
      .prepare('UPDATE sessions SET pin_fails = pin_fails + 1 WHERE token_hash = ? RETURNING pin_fails')
      .bind(s.token_hash)
      .first<number>('pin_fails');
    if (fails === null || fails > MAX_PIN_FAILS) {
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(s.token_hash).run();
      deleteCookie(c, COOKIE, { path: '/', secure: true });
      throw new ApiError(401, 'login', 'Trop de PIN incorrects. Entrez le mot de passe.');
    }
    const given = await hmac(c.env.APP_SECRET, 'pin:' + derived(b, 'pin_key'));
    if (!(await safeEqual(given, (await setting(db, 'pin_hash')) ?? ''))) {
      throw new ApiError(403, 'wrong_pin', 'PIN incorrect');
    }
    await db.prepare('UPDATE sessions SET locked = 0, pin_fails = 0, last_seen = ? WHERE token_hash = ?').bind(now(), s.token_hash).run();
    return c.json({ ok: true });
  })
  .post('/lock', async (c) => {
    const s = await currentSession(c);
    if (s) await c.env.DB.prepare('UPDATE sessions SET locked = 1 WHERE token_hash = ?').bind(s.token_hash).run();
    return c.json({ ok: true });
  })
  .post('/logout', async (c) => {
    const s = await currentSession(c);
    if (s) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(s.token_hash).run();
    deleteCookie(c, COOKIE, { path: '/', secure: true });
    return c.json({ ok: true });
  });
