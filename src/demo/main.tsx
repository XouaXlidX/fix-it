// Clickable demo: the real server code runs inside the page on an in-memory SQLite
// filled with invented data. Nothing is sent or stored anywhere.
import { render } from 'preact';
import initSqlJs from 'sql.js/dist/sql-asm.js';
import type { Database, SqlValue } from 'sql.js';
import migration1 from '../../migrations/0001_init.sql?raw';
import migration2 from '../../migrations/0002_stock.sql?raw';
import { buildApp } from '../worker/app';
import { App } from '../web/app';
import { api, useDemo, type Repair } from '../web/api';
import '../web/style.css';

class Stmt {
  constructor(private db: Database, private sql: string, private args: SqlValue[] = []) {}
  bind(...args: SqlValue[]) { return new Stmt(this.db, this.sql, args); }
  exec() {
    const st = this.db.prepare(this.sql);
    try {
      st.bind(this.args);
      const results: Record<string, unknown>[] = [];
      while (st.step()) results.push(st.getAsObject());
      return { results, success: true, meta: { changes: this.db.getRowsModified() } };
    } finally { st.free(); }
  }
  async all() { return this.exec(); }
  async run() { return this.exec(); }
  async first(col?: string) { const r = this.exec().results[0]; return r === undefined ? null : col ? r[col] : r; }
}
function d1(db: Database) {
  return {
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(list: Stmt[]) {
      db.run('BEGIN');
      try { const out = list.map((s) => s.exec()); db.run('COMMIT'); return out; } catch (e) { db.run('ROLLBACK'); throw e; }
    },
  } as unknown as D1Database;
}

async function seed(db: Database) {
  const id = () => crypto.randomUUID();
  const ago = (days: number, hour = 10) => new Date(Date.now() - days * 86_400_000 - (days ? hour * 60_000 : 0)).toISOString();
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  await api('POST', '/cash/open', { id: id(), opening_amount: 100_000 });
  const people = [['Sami Exemple', '10 555 001'], ['Mouna Exemple', '10 555 002'], ['Karim Exemple', '10 555 003'], ['Nadia Exemple', '10 555 004'], ['Walid Exemple', '10 555 005'], ['Ines Exemple', '10 555 006']];
  const jobs: [number, string, string, string, number, number, number, Repair['status'], number, number | null][] = [
    // client, brand, model, issue, parts, labour, deposit, status, days ago, promised in
    [3, 'Apple', 'iPhone 11', 'Batterie gonflée', 90, 25, 115, 'livree', 6, -4],
    [4, 'Oppo', 'A54', 'Écran cassé', 95, 30, 60, 'livree', 5, -3],
    [0, 'Samsung', 'Galaxy A14', 'Écran cassé, tactile ne répond plus', 85, 30, 50, 'terminee', 3, 0],
    [1, 'Xiaomi', 'Redmi Note 12', 'Ne charge plus', 20, 25, 0, 'terminee', 2, 0],
    [2, 'PC portable', 'HP 250', 'Très lent, installation SSD', 140, 40, 80, 'en_cours', 4, -1],
    [5, 'Infinix', 'Hot 30', 'Haut-parleur sans son', 18, 20, 0, 'en_cours', 1, 1],
    [1, 'Huawei', 'Y7', 'Tombé dans l’eau', 0, 40, 20, 'en_attente', 0, 3],
    [0, 'Samsung', 'Galaxy Tab A8', 'Connecteur de charge cassé', 25, 30, 0, 'en_attente', 0, 2],
  ];
  const clients = people.map(([name, phone]) => ({ id: id(), name, phone }));
  for (const c of clients) await api('POST', '/clients', c);
  for (const [c, brand, model, issue, parts, labour, deposit, status, days, promised] of jobs) {
    let r = await api<Repair>('POST', '/repairs', {
      id: id(), client_id: clients[c]!.id, brand, model, issue, parts_price: parts * 1000, labour_price: labour * 1000, total: (parts + labour) * 1000,
      promised_at: promised === null ? null : day(promised), ...(deposit ? { deposit: { id: id(), amount: deposit * 1000 } } : {}),
    });
    const path = ['en_attente', 'en_cours', 'terminee', 'livree'] as const;
    for (const s of path.slice(1, path.indexOf(status as 'livree') + 1)) r = await api<Repair>('PATCH', `/repairs/${r.id}`, { base: r.updated_at, status: s });
    db.run('UPDATE repairs SET received_at = ? WHERE id = ?', [ago(days), r.id]);
    db.run("UPDATE repair_events SET at = ? WHERE repair_id = ? AND status = 'en_attente'", [ago(days), r.id]);
  }
  await api('POST', '/cash/movements', { id: id(), kind: 'expense', amount: 12_500, label: 'Colle et alcool isopropylique' });
  await api('POST', '/cash/movements', { id: id(), kind: 'withdrawal', amount: 40_000, label: '' });
  db.run('INSERT INTO cash_sessions VALUES (?,?,?,?,?,?,?,?)', [id(), ago(1, 600), 80_000, ago(1), 215_000, 214_000, -1_000, null]);

  // Seed demo stock (suppliers, products, purchase, sale)
  const sup = await api<{ id: string }>('POST', '/stock/suppliers', {
    name: 'Tunis GSM Pièces', phone: '71 200 300', email: 'commandes@tunisgsm.tn', address: 'Centre Ville, Tunis',
  });
  const p1 = await api<{ id: string }>('POST', '/stock/products', {
    name: 'Écran Samsung A14 Original', category: 'pieces_gsm', sku_mode: 'manual', sku: 'ECR-A14',
    purchase_price: 75_000, sale_price: 115_000, stock_min: 3,
  });
  const p2 = await api<{ id: string }>('POST', '/stock/products', {
    name: 'Câble USB-C Charge Rapide 25W', category: 'accessoires_gsm', sku_mode: 'manual', sku: 'CAB-USBC',
    purchase_price: 8_000, sale_price: 18_000, stock_min: 5,
  });
  const p3 = await api<{ id: string }>('POST', '/stock/products', {
    name: 'Verre trempé 9D universel', category: 'accessoires_gsm', sku_mode: 'manual', sku: 'VTR-9D',
    purchase_price: 3_000, sale_price: 10_000, stock_min: 10,
  });
  await api('POST', '/stock/purchases', {
    supplier_id: sup.id, purchased_at: day(-2), paid: 0, note: 'Réapprovisionnement atelier',
    items: [
      { product_id: p1.id, quantity: 2, unit_price: 75_000 },
      { product_id: p2.id, quantity: 12, unit_price: 8_000 },
      { product_id: p3.id, quantity: 15, unit_price: 3_000 },
    ],
  });
  await api('POST', '/stock/sales', {
    client_id: clients[0]!.id, sold_at: day(0), paid: 28_000, note: 'Accessoires comptoir',
    items: [
      { product_id: p2.id, quantity: 1, unit_price: 18_000 },
      { product_id: p3.id, quantity: 1, unit_price: 10_000 },
    ],
  });
}

const SQL = await initSqlJs();
const db = new SQL.Database();
db.run('PRAGMA foreign_keys = ON');
db.exec(migration1);
db.exec(migration2);
const app = buildApp({ protect: false });
useDemo(async (req) => app.fetch(req, { DB: d1(db) }));
await seed(db);
const root = document.getElementById('app')!;
root.replaceChildren();
render(<App />, root);
