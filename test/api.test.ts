import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toSql } from '../scripts/restore';

// Runs the real Worker bundle on workerd with a real D1 database.
const ORIGIN = 'https://fixit.test';
const PW = 'a'.repeat(64);
const PIN = 'b'.repeat(64);
let mf: Miniflare;
let db: any;
let cookie = '';
const id = () => crypto.randomUUID();

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await mf.dispatchFetch(`${ORIGIN}/api${path}`, {
    method,
    headers: { origin: ORIGIN, cookie, 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const set = res.headers.get('set-cookie');
  return { status: res.status, set, body: (await res.json()) as any };
}
const post = (p: string, b: unknown = {}) => call('POST', p, b);
const get = (p: string) => call('GET', p);
const setup = (token = 'setup') => post('/auth/setup', { setup_token: token, salt: 'c'.repeat(32), password_key: PW, pin_key: PIN });

const schema = () =>
  readdirSync('migrations').sort().map((f) => readFileSync(`migrations/${f}`, 'utf8')).join('\n')
    .replace(/--.*$/gm, '').split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
async function resetDb() {
  const { results } = await db.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all();
  await db.batch([
    db.prepare('PRAGMA defer_foreign_keys = on'),
    ...results.filter((r: any) => r.type === 'view').map((r: any) => db.prepare(`DROP VIEW ${r.name}`)),
    ...results.filter((r: any) => r.type === 'table').map((r: any) => db.prepare(`DROP TABLE ${r.name}`)),
  ]);
  for (const s of schema()) await db.prepare(s).run();
}

beforeAll(async () => {
  const out = await build({ entryPoints: ['src/worker/index.ts'], bundle: true, format: 'esm', write: false, target: 'es2022' });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: out.outputFiles[0]!.text, compatibilityDate: '2026-12-01', d1Databases: ['DB'],
    bindings: { SETUP_TOKEN: 'setup', APP_SECRET: 'secret', BACKUP_TOKEN: 'backup' },
  }));
  db = await mf.getD1Database('DB');
});
afterAll(() => mf?.dispose());
beforeEach(async () => {
  cookie = '';
  await resetDb();
  const r = await setup();
  expect(r.status).toBe(200);
  cookie = r.set!.split(';')[0]!;
});

const repairInput = (over = {}) => ({
  id: id(), client: { id: id(), name: 'Test Client', phone: '+216 20 000 001' }, brand: 'Samsung', model: 'A14',
  issue: 'Écran cassé', parts_price: 60000, labour_price: 20000, total: 80000, ...over,
});
const openCash = (amount = 50000) => post('/cash/open', { id: id(), opening_amount: amount });

describe('auth', () => {
  it('refuses everything without a session', async () => {
    cookie = '';
    for (const p of ['/clients', '/repairs', '/cash', '/dashboard', '/backup']) expect((await get(p)).status).toBe(401);
  });
  it('sets a hardened cookie and cannot be set up twice', async () => {
    const again = await setup();
    expect(again.status).toBe(409);
    const login = await post('/auth/login', { password_key: PW });
    expect(login.set).toMatch(/__Host-fixit=.*HttpOnly.*Secure.*SameSite=Strict/i);
  });
  it('requires the setup token', async () => {
    await resetDb();
    expect((await setup('nope')).status).toBe(403);
  });
  it('blocks after 5 wrong passwords, even with the right one', async () => {
    for (let i = 0; i < 5; i++) expect((await post('/auth/login', { password_key: 'f'.repeat(64) })).status).toBe(403);
    expect((await post('/auth/login', { password_key: PW })).status).toBe(429);
  });
  it('locks when idle and unlocks with the PIN', async () => {
    await db.prepare('UPDATE sessions SET last_seen = ?').bind(new Date(Date.now() - 16 * 60_000).toISOString()).run();
    expect((await get('/clients')).status).toBe(423);
    expect((await post('/auth/unlock', { pin_key: PW })).status).toBe(403);
    expect((await post('/auth/unlock', { pin_key: PIN })).status).toBe(200);
    expect((await get('/clients')).status).toBe(200);
  });
  it('ends the session after 5 wrong PINs', async () => {
    await post('/auth/lock');
    for (let i = 0; i < 5; i++) expect((await post('/auth/unlock', { pin_key: PW })).status).toBe(403);
    expect((await post('/auth/unlock', { pin_key: PIN })).status).toBe(401);
    expect((await get('/clients')).status).toBe(401);
  });
  it('rejects writes from another origin', async () => {
    expect((await call('POST', '/clients', { id: id(), name: 'X' }, { origin: 'https://evil.test' })).status).toBe(403);
  });
});

describe('repairs and payments', () => {
  it('creates client, file and deposit in one call', async () => {
    await openCash();
    const r = await post('/repairs', repairInput({ deposit: { id: id(), amount: 30000 } }));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ client_name: 'Test Client', client_phone: '20000001', paid: 30000, remaining: 50000, status: 'en_attente' });
    expect(r.body.ref).toMatch(/^R-\d\d-0001$/);
    expect((await get('/cash')).body.session.balance).toBe(80000);
  });
  it('saves nothing when the deposit fails because the caisse is closed', async () => {
    const r = await post('/repairs', repairInput({ deposit: { id: id(), amount: 30000 } }));
    expect(r.body.error).toBe('cash_closed');
    expect((await get('/clients')).body).toHaveLength(0);
  });
  it('does not duplicate when the phone retries', async () => {
    await openCash();
    const input = repairInput({ deposit: { id: id(), amount: 10000 } });
    const all = await Promise.all([post('/repairs', input), post('/repairs', input), post('/repairs', input)]);
    expect(new Set(all.map((r) => r.body.ref)).size).toBe(1);
    expect((await get('/repairs')).body).toHaveLength(1);
    expect((await get('/cash')).body.session.balance).toBe(60000);
  });
  it('gives unique numbers to simultaneous files', async () => {
    const all = await Promise.all(Array.from({ length: 8 }, () => post('/repairs', repairInput())));
    expect(new Set(all.map((r) => r.body.ref)).size).toBe(8);
  });
  it('never accepts more than what is left, even in parallel', async () => {
    await openCash(0);
    const r = await post('/repairs', repairInput());
    const all = await Promise.all([1, 2, 3].map(() => post('/payments', { id: id(), repair_id: r.body.id, amount: 80000 })));
    expect(all.filter((x) => x.status === 201)).toHaveLength(1);
    expect(all.filter((x) => x.status === 409)).toHaveLength(2);
    expect((await get('/cash')).body.session.balance).toBe(80000);
  });
  it('voids a payment once, keeps the row and returns the cash', async () => {
    await openCash(0);
    const pay = id();
    const r = await post('/repairs', repairInput({ deposit: { id: pay, amount: 30000 } }));
    const voids = await Promise.all([1, 2].map(() => post(`/payments/${pay}/void`, { reason: 'erreur' })));
    expect(voids.some((v) => v.status === 200)).toBe(true);
    const file = (await get(`/repairs/${r.body.id}`)).body;
    expect(file).toMatchObject({ paid: 0, remaining: 80000 });
    expect(file.payments).toHaveLength(1);
    expect(file.payments[0].void_reason).toBe('erreur');
    expect((await get('/cash')).body.session.balance).toBe(0);
  });
  it('detects phone/PC conflicts instead of overwriting', async () => {
    const r = (await post('/repairs', repairInput())).body;
    const first = await call('PATCH', `/repairs/${r.id}`, { base: r.updated_at, status: 'en_cours' });
    expect(first.status).toBe(200);
    const second = await call('PATCH', `/repairs/${r.id}`, { base: r.updated_at, diagnosis: 'x' });
    expect(second.body.error).toBe('changed');
  });
  it('protects totals and cancellation when money was received', async () => {
    await openCash();
    const r = (await post('/repairs', repairInput({ deposit: { id: id(), amount: 30000 } }))).body;
    expect((await call('PATCH', `/repairs/${r.id}`, { base: r.updated_at, total: 20000 })).body.error).toBe('below_paid');
    expect((await call('PATCH', `/repairs/${r.id}`, { base: r.updated_at, status: 'annulee' })).body.error).toBe('has_payments');
  });
  it('counts a delivered unpaid repair as debt', async () => {
    const r = (await post('/repairs', repairInput())).body;
    expect((await get('/dashboard')).body.debts.total).toBe(0);
    await call('PATCH', `/repairs/${r.id}`, { base: r.updated_at, status: 'livree' });
    expect((await get('/dashboard')).body.debts).toMatchObject({ total: 80000, n: 1 });
    expect((await get('/clients')).body[0].debt).toBe(80000);
    expect((await get('/repairs?status=dettes')).body).toHaveLength(1);
  });
  it('searches safely by phone, name and model', async () => {
    await post('/repairs', repairInput());
    for (const q of ['20 000 001', 'test', 'samsung a14']) expect((await get(`/repairs?q=${encodeURIComponent(q)}`)).body).toHaveLength(1);
    for (const q of ['%', "' OR 1=1 --"]) expect((await get(`/repairs?q=${encodeURIComponent(q)}`)).body).toHaveLength(0);
  });
  it('reuses the existing client when a new repair has the same name and phone', async () => {
    const first = await post('/repairs', repairInput());
    const second = await post('/repairs', repairInput());
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.client_id).toBe(first.body.client_id);
    expect((await get('/clients')).body).toHaveLength(1);
    expect((await get('/repairs')).body).toHaveLength(2);
  });
  it('matches an existing repair client by both name and phone', async () => {
    await post('/repairs', repairInput());
    expect((await get('/clients?name=Test%20Client&phone=20000001')).body).toHaveLength(1);
    expect((await get('/clients?name=Test%20Client&phone=20000002')).body).toHaveLength(0);
    expect((await get('/clients?name=Other%20Client&phone=20000001')).body).toHaveLength(0);
  });
  it('rejects bad input', async () => {
    for (const over of [{ total: -1 }, { total: 1.5 }, { brand: ' ' }, { id: 'x' }, { promised_at: '2026-13-40' }]) {
      expect((await post('/repairs', repairInput(over))).status).toBe(400);
    }
  });
});

describe('caisse', () => {
  it('opens once', async () => {
    const all = await Promise.all([openCash(), openCash()]);
    expect(all.map((r) => r.status).sort()).toEqual([201, 409]);
  });
  it('separates expenses from withdrawals and computes the gap at closing', async () => {
    const s = (await openCash(100000)).body;
    await post('/cash/movements', { id: id(), kind: 'expense', amount: 15000, label: 'Café' });
    await post('/cash/movements', { id: id(), kind: 'withdrawal', amount: 20000 });
    expect((await post('/cash/movements', { id: id(), kind: 'withdrawal', amount: 70000 })).body.error).toBe('cash_low');
    expect((await get('/dashboard')).body.day.expenses).toBe(15000);
    const closed = (await post('/cash/close', { id: s.id, counted_amount: 64000 })).body;
    expect(closed).toMatchObject({ expected_amount: 65000, counted_amount: 64000, difference: -1000 });
    expect((await post('/cash/movements', { id: id(), kind: 'deposit', amount: 1000 })).body.error).toBe('cash_closed');
    expect((await get('/cash')).body.last_counted).toBe(64000);
  });
});

describe('stock barcode', () => {
  const productInput = (barcode: string, over = {}) => ({
    name: 'LCD Test',
    category: 'pieces_gsm',
    barcode,
    purchase_price: 45000,
    sale_price: 75000,
    stock_min: 2,
    sku_mode: 'auto',
    ...over,
  });

  it('creates a product with a barcode and rejects a duplicate barcode', async () => {
    const first = await post('/stock/products', productInput('5901234123457'));
    expect(first.status).toBe(201);
    const second = await post('/stock/products', productInput('5901234123457', { name: 'LCD Duplicate' }));
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('product_exists');
    expect((await get('/stock/products?q=5901234123457')).body).toHaveLength(1);
  });

  it('does not allow changing a product to another product barcode', async () => {
    const first = (await post('/stock/products', productInput('5901234123457'))).body;
    const second = (await post('/stock/products', productInput('4006381333931', { name: 'Second LCD' }))).body;
    const result = await call('PUT', `/stock/products/${second.id}`, {
      name: second.name,
      category: second.category,
      barcode: first.barcode,
      description: second.description,
      purchase_price: second.purchase_price,
      sale_price: second.sale_price,
      stock_min: second.stock_min,
      sku: second.sku,
    });
    expect(result.status).toBe(409);
    expect(result.body.error).toBe('product_exists');
  });
});


  it('returns only verified LCD compatibility matches with linked stock data', async () => {
    const product = await post('/stock/products', {
      name: 'LCD test Smart 7', category: 'pieces_gsm', purchase_price: 50000,
      sale_price: 75000, stock_min: 1, sku_mode: 'auto',
    });
    const lcdId = id();
    const compatId = id();
    const stamp = new Date().toISOString();
    await db.prepare(`
      INSERT INTO lcd_references (id, reference, technology, created_at, updated_at)
      VALUES (?, ?, 'Incell', ?, ?)
    `).bind(lcdId, 'TEST-SMART7-IN', stamp, stamp).run();
    await db.prepare('UPDATE products SET lcd_ref_id = ? WHERE id = ?').bind(lcdId, product.body.id).run();
    await db.prepare(`
      INSERT INTO lcd_compatibility
        (id, lcd_id, brand, model, model_code, status, source_label, source_url, verified_at, created_at)
      VALUES (?, ?, 'Infinix', 'Smart 7', 'X6515', 'verified', 'Test source', NULL, ?, ?)
    `).bind(compatId, lcdId, stamp, stamp).run();
    await db.prepare(`
      INSERT INTO lcd_compatibility
        (id, lcd_id, brand, model, model_code, status, source_label, source_url, verified_at, created_at)
      VALUES (?, ?, 'Infinix', 'Smart 7 Plus', NULL, 'claimed', 'Unverified supplier claim', NULL, NULL, ?)
    `).bind(id(), lcdId, stamp).run();

    const result = await get('/stock/lcd/search?q=Smart%207');
    expect(result.status).toBe(200);
    expect(result.body).toHaveLength(1);
    expect(result.body[0]).toMatchObject({
      reference: 'TEST-SMART7-IN', brand: 'Infinix', model: 'Smart 7',
      model_code: 'X6515', product_id: product.body.id,
      product_name: 'LCD test Smart 7', purchase_price: 50000, sale_price: 75000,
    });
  });

describe('LCD catalogue management', () => {
  it('creates references and requires evidence before marking compatibility verified', async () => {
    const created = await post('/stock/lcd/references', {
      reference: 'TEST-SMART9-IN', technology: 'Incell',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ reference: 'TEST-SMART9-IN', technology: 'Incell' });

    const missingEvidence = await post('/stock/lcd/compatibility', {
      lcd_id: created.body.id, brand: 'Infinix', model: 'Smart 9',
      model_code: 'X6532', status: 'verified', source_label: 'Supplier sheet',
    });
    expect(missingEvidence.status).toBe(400);

    const unverified = await post('/stock/lcd/compatibility', {
      lcd_id: created.body.id, brand: 'Infinix', model: 'Smart 9 Plus',
      model_code: 'X6532B', status: 'claimed', source_label: 'Supplier sheet',
    });
    expect(unverified.status).toBe(201);
    expect((await get('/stock/lcd/search?q=Smart%209')).body).toHaveLength(0);

    const verified = await post('/stock/lcd/compatibility', {
      lcd_id: created.body.id, brand: 'Infinix', model: 'Smart 9',
      model_code: 'X6532', status: 'verified', source_label: 'Bench test',
      evidence_note: 'Matched flex reference and connector; tested on exact model code.',
    });
    expect(verified.status).toBe(201);
    expect((await get('/stock/lcd/search?q=Smart%209')).body).toHaveLength(1);
    expect((await get('/stock/lcd/references')).body[0].compatibility_count).toBe(2);
  });
});

describe('backup', () => {
  it('nightly export needs its token and never contains secrets', async () => {
    await post('/repairs', repairInput());
    cookie = '';
    expect((await get('/backup/nightly')).status).toBe(403);
    const r = await call('GET', '/backup/nightly', undefined, { authorization: 'Bearer backup' });
    expect(r.status).toBe(200);
    expect(r.body.tables.repairs).toHaveLength(1);
    expect(JSON.stringify(r.body)).not.toMatch(/password_hash|token_hash|auth_salt/);
  });
  it('keeps stock intact when importing a legacy schema 1 backup', async () => {
    const repair = await post('/repairs', repairInput());
    const supplier = await post('/stock/suppliers', { name: 'Fournisseur legacy', phone: '20111222' });
    const product = await post('/stock/products', {
      name: 'LCD conservé', category: 'pieces_gsm', barcode: 'LCD-LEGACY-01',
      purchase_price: 30000, sale_price: 50000, stock_min: 1, sku_mode: 'auto',
    });
    await post('/stock/purchases', {
      supplier_id: supplier.body.id, paid: 0,
      items: [{ product_id: product.body.id, quantity: 1, unit_price: 30000 }],
    });
    await post('/stock/sales', {
      client_id: repair.body.client_id, paid: 0,
      items: [{ product_id: product.body.id, quantity: 1, unit_price: 50000 }],
    });
    const current = (await get('/backup')).body;
    const core = ['counters', 'clients', 'repairs', 'repair_events', 'cash_sessions', 'payments', 'cash_movements', 'audit_logs'];
    const legacy = {
      app: 'fixit-finance',
      schema: 1,
      exported_at: current.exported_at,
      tables: Object.fromEntries(core.map((table) => [table, current.tables[table]])),
    };
    const restored = await call('POST', '/backup/restore', legacy);
    expect(restored.status).toBe(200);
    expect((await get('/stock/products')).body).toHaveLength(1);
    expect((await get('/stock/suppliers')).body).toHaveLength(1);
    expect((await get('/stock/sales')).body).toHaveLength(1);
    expect((await get('/clients')).body).toHaveLength(1);
  });
  it('restores into an empty database exactly', async () => {
    await openCash();
    await post('/repairs', repairInput({ issue: "L'écran; ne s'allume\npas", deposit: { id: id(), amount: 30000 } }));
    const supplier = await post('/stock/suppliers', { name: 'Fournisseur test', phone: '20111222', email: 'test@example.tn' });
    expect(supplier.status).toBe(201);
    const product = await post('/stock/products', {
      name: 'LCD iPhone test', category: 'pieces_gsm', barcode: 'LCD-BACKUP-01',
      purchase_price: 45000, sale_price: 75000, stock_min: 2, sku_mode: 'auto',
    });
    expect(product.status).toBe(201);
    const before = (await get('/backup')).body;
    expect(before.schema).toBe(3);
    expect(before.tables.suppliers).toHaveLength(1);
    expect(before.tables.products).toHaveLength(1);
    await resetDb();
    await db.batch(toSql(before).map((s: string) => db.prepare(s)));
    cookie = '';
    const after = (await call('GET', '/backup/nightly', undefined, { authorization: 'Bearer backup' })).body;
    expect(after.tables).toEqual(before.tables);
  });
});
