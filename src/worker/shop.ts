import { Hono } from 'hono';
import {
  audit, bad, conflict, dateOnly, isConstraint, like, money, notFound, now, periodStart, phone, readJson,
  required, text, tunisYear, uuid, type Env,
} from './lib';

export const STATUSES = ['en_attente', 'en_cours', 'terminee', 'livree', 'annulee'] as const;
type Status = (typeof STATUSES)[number];
type Repair = {
  id: string; ref: string; client_id: string; status: Status; total: number; paid: number; remaining: number;
  updated_at: string; [k: string]: unknown;
};

const OPEN_SESSION = '(SELECT id FROM cash_sessions WHERE closed_at IS NULL)';

const getRepair = (db: D1Database, id: string) =>
  db.prepare('SELECT * FROM repairs_v WHERE id = ?').bind(id).first<Repair>();
const getPayment = (db: D1Database, id: string) =>
  db.prepare(`SELECT p.*, r.ref AS repair_ref, r.brand, r.model, r.total AS repair_total, r.remaining AS repair_remaining,
                     c.name AS client_name, c.phone AS client_phone
              FROM payments p LEFT JOIN repairs_v r ON r.id = p.repair_id LEFT JOIN clients c ON c.id = p.client_id
              WHERE p.id = ?`).bind(id).first<Record<string, unknown>>();
const openSession = (db: D1Database) =>
  db.prepare(`SELECT s.*, b.balance FROM cash_sessions s JOIN cash_balance_v b ON b.id = s.id
              WHERE s.closed_at IS NULL`).first<{ id: string; balance: number }>();

const nextNumber = (db: D1Database, name: string) =>
  db.prepare(`INSERT INTO counters (name, year, value) VALUES (?,?,1)
              ON CONFLICT (name, year) DO UPDATE SET value = value + 1`).bind(name, tunisYear());
/** Reads the number taken by nextNumber() earlier in the same batch. */
const refSql = (prefix: string) =>
  `(SELECT '${prefix}-' || substr(year, 3) || '-' || printf('%04d', value) FROM counters WHERE name = '${prefix}' AND year = ${tunisYear()})`;

function insertClient(db: D1Database, id: string, name: string, tel: string | null, notes: string | null) {
  const t = now();
  return [
    db.prepare('INSERT INTO clients (id, name, phone, notes, created_at, updated_at) VALUES (?,?,?,?,?,?)').bind(id, name, tel, notes, t, t),
    audit(db, 'create', 'client', id, { name, phone: tel }),
  ];
}

/** No open caisse or amount above what is left: a NULL lands in a NOT NULL column and the batch rolls back. */
function insertPayment(db: D1Database, p: { id: string; repair_id: string; amount: number; note: string | null }) {
  const t = now();
  return [
    nextNumber(db, 'P'),
    db.prepare(`INSERT INTO payments (id, ref, client_id, repair_id, amount, cash_session_id, note, created_at)
                VALUES (?1, ${refSql('P')}, (SELECT client_id FROM repairs WHERE id = ?2), ?2,
                        (SELECT CASE WHEN remaining >= ?3 THEN ?3 END FROM repairs_v WHERE id = ?2),
                        ${OPEN_SESSION}, ?4, ?5)`).bind(p.id, p.repair_id, p.amount, p.note, t),
    db.prepare(`INSERT INTO cash_movements (id, cash_session_id, direction, kind, amount, payment_id, label, created_at)
                VALUES (?1, ${OPEN_SESSION}, 'in', 'payment', ?2, ?1, (SELECT ref FROM repairs WHERE id = ?3), ?4)`)
      .bind(p.id, p.amount, p.repair_id, t),
    audit(db, 'create', 'payment', p.id, { repair_id: p.repair_id, amount: p.amount }),
  ];
}
async function requireOpenCash(db: D1Database) {
  const s = await openSession(db);
  if (!s) throw conflict('cash_closed', "La caisse est fermée. Ouvrez-la d'abord.");
  return s;
}
const raced = () => conflict('changed', 'Les données ont changé entre-temps. Rechargez et réessayez.');

export const shop = new Hono<{ Bindings: Env }>()
  // ---- Dashboard
  .get('/dashboard', async (c) => {
    const db = c.env.DB;
    const net = `SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount WHEN 'payment_void' THEN -amount ELSE 0 END),0) AS income,
                        COALESCE(SUM(CASE kind WHEN 'expense' THEN amount ELSE 0 END),0) AS expenses
                 FROM cash_movements WHERE created_at >= ?`;
    const today = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    const [day, month, counts, debts, late] = await db.batch<Record<string, unknown>>([
      db.prepare(net).bind(periodStart('day')),
      db.prepare(net).bind(periodStart('month')),
      db.prepare('SELECT status, COUNT(*) AS n FROM repairs GROUP BY status'),
      db.prepare("SELECT COALESCE(SUM(remaining),0) AS total, COUNT(*) AS n FROM repairs_v WHERE status = 'livree' AND remaining > 0"),
      db.prepare(`SELECT id, ref, client_name, brand, model, promised_at, status FROM repairs_v
                  WHERE status IN ('en_attente','en_cours') AND promised_at < ? ORDER BY promised_at LIMIT 10`).bind(today),
    ]);
    const cash = await openSession(db);
    return c.json({
      cash, day: day!.results[0], month: month!.results[0], debts: debts!.results[0], late: late!.results,
      counts: Object.fromEntries(counts!.results.map((r) => [r.status, r.n])),
    });
  })

  // ---- Clients
  .get('/clients', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    const name = (c.req.query('name') ?? '').trim();
    const phoneQuery = (c.req.query('phone') ?? '').replace(/\D/g, '');
    const searchName = name || (!phoneQuery ? q : '');
    const searchPhone = phoneQuery || (!name ? q.replace(/\D/g, '') : '');
    const hasBoth = !!name && !!phoneQuery;
    const base = `SELECT c.*, COALESCE((SELECT SUM(remaining) FROM repairs_v r WHERE r.client_id = c.id AND r.status = 'livree'),0) AS debt,
              (SELECT COUNT(*) FROM repairs r WHERE r.client_id = c.id) AS repairs
       FROM clients c WHERE c.deleted_at IS NULL`;
    const stmt = hasBoth
      ? c.env.DB.prepare(base + ` AND c.name LIKE ?1 ESCAPE '\\\\' AND c.phone LIKE ?2 ORDER BY c.updated_at DESC LIMIT 100`)
          .bind(like(name), `%${phoneQuery}%`)
      : searchName || searchPhone
        ? c.env.DB.prepare(base + ` AND ((?1 <> '' AND c.name LIKE ?2 ESCAPE '\\\\') OR (?3 <> '' AND c.phone LIKE ?4)) ORDER BY c.updated_at DESC LIMIT 100`)
            .bind(searchName ? like(searchName) : '', like(searchName), searchPhone, `%${searchPhone}%`)
        : c.env.DB.prepare(base + ` ORDER BY c.updated_at DESC LIMIT 100`);
    const { results } = await stmt.all();
    return c.json(results);
  })
  .post('/clients', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const id = uuid(b);
    const get = () => db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
    const existing = await get();
    if (existing) return c.json(existing);
    await db.batch(insertClient(db, id, required(b, 'name', 'Nom', 120), phone(b), text(b, 'notes', 'Notes', 1000)));
    return c.json(await get(), 201);
  })
  .get('/clients/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const [client, repairs, payments] = await db.batch<Record<string, unknown>>([
      db.prepare('SELECT * FROM clients WHERE id = ? AND deleted_at IS NULL').bind(id),
      db.prepare('SELECT * FROM repairs_v WHERE client_id = ? ORDER BY received_at DESC').bind(id),
      db.prepare(`SELECT p.*, r.ref AS repair_ref FROM payments p LEFT JOIN repairs r ON r.id = p.repair_id
                  WHERE p.client_id = ? ORDER BY p.created_at DESC`).bind(id),
    ]);
    if (!client!.results[0]) throw notFound('Client');
    return c.json({ ...client!.results[0], repairs: repairs!.results, payments: payments!.results });
  })
  .patch('/clients/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const b = await readJson(c.req.raw);
    const before = await db.prepare('SELECT * FROM clients WHERE id = ? AND deleted_at IS NULL').bind(id).first();
    if (!before) throw notFound('Client');
    const after = { name: required(b, 'name', 'Nom', 120), phone: phone(b), notes: text(b, 'notes', 'Notes', 1000) };
    await db.batch([
      db.prepare('UPDATE clients SET name = ?, phone = ?, notes = ?, updated_at = ? WHERE id = ?').bind(after.name, after.phone, after.notes, now(), id),
      audit(db, 'update', 'client', id, { before: { name: before.name, phone: before.phone, notes: before.notes }, after }),
    ]);
    return c.json(await db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first());
  })
  .delete('/clients/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const n = await db.prepare('SELECT COUNT(*) AS n FROM repairs WHERE client_id = ?').bind(id).first<number>('n');
    if (n) throw conflict('has_repairs', 'Ce client a des réparations, il ne peut pas être supprimé.');
    await db.batch([
      db.prepare('UPDATE clients SET deleted_at = ? WHERE id = ?').bind(now(), id),
      audit(db, 'delete', 'client', id),
    ]);
    return c.json({ ok: true });
  })

  // ---- Repairs
  .get('/repairs', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    const status = c.req.query('status') ?? '';
    const filter =
      status === 'actives' ? "status IN ('en_attente','en_cours','terminee')"
      : status === 'dettes' ? "status = 'livree' AND remaining > 0"
      : (STATUSES as readonly string[]).includes(status) ? `status = '${status}'`
      : '1=1';
    const digits = q.replace(/\D/g, '');
    const { results } = await c.env.DB.prepare(
      `SELECT * FROM repairs_v WHERE ${filter}
       AND (ref LIKE ?1 ESCAPE '\\' OR client_name LIKE ?1 ESCAPE '\\' OR (brand || ' ' || COALESCE(model,'')) LIKE ?1 ESCAPE '\\'
            OR (?2 <> '' AND (client_phone LIKE ?3 OR imei LIKE ?3)))
       ORDER BY received_at DESC LIMIT 200`,
    ).bind(like(q), digits, `%${digits}%`).all();
    return c.json(results);
  })
  // One call creates the client (if new), the file and the deposit, all or nothing.
  .post('/repairs', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const id = uuid(b);
    const existing = await getRepair(db, id);
    if (existing) return c.json(existing);

    const stmts: D1PreparedStatement[] = [];
    let clientId: string;
    if (b.client && typeof b.client === 'object') {
      const nc = b.client as Record<string, unknown>;
      const clientName = required(nc, 'name', 'Nom', 120);
      const clientPhone = phone(nc);
      const matched = clientPhone
        ? await db.prepare(`SELECT id FROM clients
            WHERE deleted_at IS NULL
              AND lower(trim(name)) = lower(trim(?))
              AND phone = ?
            LIMIT 1`).bind(clientName, clientPhone).first<{ id: string }>()
        : null;
      clientId = matched?.id ?? uuid(nc);
      if (!matched) stmts.push(...insertClient(db, clientId, clientName, clientPhone, null));
    } else {
      clientId = uuid(b, 'client_id');
      if (!(await db.prepare('SELECT 1 FROM clients WHERE id = ? AND deleted_at IS NULL').bind(clientId).first())) throw notFound('Client');
    }
    const parts = money(b, 'parts_price', 'Pièces');
    const labour = money(b, 'labour_price', "Main-d'œuvre");
    const total = money(b, 'total', 'Total');
    const t = now();
    const brand = required(b, 'brand', 'Marque', 60);
    stmts.push(
      nextNumber(db, 'R'),
      db.prepare(`INSERT INTO repairs (id, ref, client_id, brand, model, imei, device_state, accessories, issue, diagnosis,
                    parts_price, labour_price, total, promised_at, received_at, created_at, updated_at)
                  VALUES (?, ${refSql('R')}, ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, clientId, brand, text(b, 'model', 'Modèle', 80), text(b, 'imei', 'IMEI', 20),
          text(b, 'device_state', 'État', 500), text(b, 'accessories', 'Accessoires', 200),
          required(b, 'issue', 'Panne', 1000), text(b, 'diagnosis', 'Diagnostic', 1000),
          parts, labour, total, dateOnly(b, 'promised_at', 'Date prévue'), t, t, t),
      db.prepare("INSERT INTO repair_events (repair_id, at, status) VALUES (?,?,'en_attente')").bind(id, t),
      audit(db, 'create', 'repair', id, { client_id: clientId, brand, total }),
    );
    if (b.deposit) {
      const d = b.deposit as Record<string, unknown>;
      const amount = money(d, 'amount', 'Avance', { min: 1 });
      if (amount > total) throw bad("L'avance dépasse le prix total");
      await requireOpenCash(db);
      stmts.push(...insertPayment(db, { id: uuid(d), repair_id: id, amount, note: 'Avance' }));
    }
    try {
      await db.batch(stmts);
    } catch (e) {
      if (!isConstraint(e)) throw e;
      const twin = await getRepair(db, id); // the same request arrived twice at once
      if (twin) return c.json(twin);
      throw raced();
    }
    return c.json(await getRepair(db, id), 201);
  })
  .get('/repairs/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const repair = await getRepair(db, id);
    if (!repair) throw notFound('Réparation');
    const [events, payments] = await db.batch([
      db.prepare('SELECT at, status, note FROM repair_events WHERE repair_id = ? ORDER BY id').bind(id),
      db.prepare('SELECT * FROM payments WHERE repair_id = ? ORDER BY created_at').bind(id),
    ]);
    return c.json({ ...repair, events: events!.results, payments: payments!.results });
  })
  .patch('/repairs/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const b = await readJson(c.req.raw);
    const before = await getRepair(db, id);
    if (!before) throw notFound('Réparation');
    // Phone and PC can both have the file open: refuse to overwrite the other one's work.
    if (b.base !== before.updated_at) throw raced();

    const after: Record<string, string | number | null> = {};
    if ('brand' in b) after.brand = required(b, 'brand', 'Marque', 60);
    if ('issue' in b) after.issue = required(b, 'issue', 'Panne', 1000);
    const optional = [['model', 'Modèle', 80], ['imei', 'IMEI', 20], ['device_state', 'État', 500], ['accessories', 'Accessoires', 200], ['diagnosis', 'Diagnostic', 1000]] as const;
    for (const [k, label, max] of optional) if (k in b) after[k] = text(b, k, label, max);
    if ('promised_at' in b) after.promised_at = dateOnly(b, 'promised_at', 'Date prévue');
    if ('parts_price' in b) after.parts_price = money(b, 'parts_price', 'Pièces');
    if ('labour_price' in b) after.labour_price = money(b, 'labour_price', "Main-d'œuvre");
    if ('total' in b) after.total = money(b, 'total', 'Total');

    const status = b.status as Status | undefined;
    if (status !== undefined && !STATUSES.includes(status)) throw bad('Statut invalide');
    const total = (after.total as number | undefined) ?? before.total;
    if (total < before.paid) throw conflict('below_paid', 'Le total ne peut pas être inférieur à ce qui est déjà payé.');
    if (status === 'annulee' && before.paid > 0) {
      throw conflict('has_payments', "Remboursez d'abord les paiements (bouton Annuler sur chaque paiement).");
    }
    const t = now() > before.updated_at ? now() : new Date(Date.parse(before.updated_at) + 1).toISOString();
    const changed = status !== undefined && status !== before.status;
    if (changed) {
      after.status = status;
      after.completed_at = status === 'terminee' || status === 'livree' ? ((before.completed_at as string | null) ?? t) : null;
      after.delivered_at = status === 'livree' ? t : null;
    }
    const keys = Object.keys(after);
    if (!keys.length) return c.json(before);
    const stmts = [
      // client_id goes NULL (and the batch fails) if the row changed or was paid beyond the new total meanwhile.
      db.prepare(`UPDATE repairs SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ?,
                  client_id = CASE WHEN updated_at = ? AND (SELECT paid FROM repairs_v v WHERE v.id = repairs.id) <= ? THEN client_id END
                  WHERE id = ?`).bind(...keys.map((k) => after[k]!), t, before.updated_at, status === 'annulee' ? 0 : total, id),
      audit(db, 'update', 'repair', id, { before: Object.fromEntries(keys.map((k) => [k, before[k]])), after }),
    ];
    if (changed) {
      stmts.push(db.prepare('INSERT INTO repair_events (repair_id, at, status, note) VALUES (?,?,?,?)').bind(id, t, status, text(b, 'note', 'Note', 300)));
    }
    try {
      await db.batch(stmts);
    } catch (e) {
      throw isConstraint(e) ? raced() : e;
    }
    return c.json(await getRepair(db, id));
  })

  // ---- Payments
  .get('/payments/:id', async (c) => {
    const p = await getPayment(c.env.DB, c.req.param('id'));
    if (!p) throw notFound('Paiement');
    return c.json(p);
  })
  .post('/payments', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const id = uuid(b);
    const existing = await getPayment(db, id);
    if (existing) return c.json(existing);
    const amount = money(b, 'amount', 'Montant', { min: 1 });
    const repair = await getRepair(db, uuid(b, 'repair_id'));
    if (!repair) throw notFound('Réparation');
    if (amount > repair.remaining) throw conflict('overpaid', 'Le montant dépasse le reste à payer.');
    await requireOpenCash(db);
    try {
      await db.batch(insertPayment(db, { id, repair_id: repair.id, amount, note: text(b, 'note', 'Note', 200) }));
    } catch (e) {
      if (!isConstraint(e)) throw e;
      const twin = await getPayment(db, id);
      if (twin) return c.json(twin);
      throw raced();
    }
    return c.json(await getPayment(db, id), 201);
  })
  // Payments are never deleted: voiding keeps the row and takes the cash back out.
  .post('/payments/:id/void', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const reason = required(await readJson(c.req.raw), 'reason', 'Motif', 200);
    const p = await getPayment(db, id);
    if (!p) throw notFound('Paiement');
    if (p.voided_at) return c.json(p);
    const cash = await requireOpenCash(db);
    if (cash.balance < (p.amount as number)) throw conflict('cash_low', 'Solde de caisse insuffisant pour rembourser.');
    const t = now();
    try {
      await db.batch([
        db.prepare(`INSERT INTO cash_movements (id, cash_session_id, direction, kind, amount, payment_id, label, created_at)
                    VALUES (?1 || ':void', ${OPEN_SESSION}, 'out', 'payment_void',
                      (SELECT CASE WHEN (SELECT balance FROM cash_balance_v WHERE id = ${OPEN_SESSION}) >= amount THEN amount END
                       FROM payments WHERE id = ?1 AND voided_at IS NULL), ?1, ?2, ?3)`).bind(id, reason, t),
        db.prepare('UPDATE payments SET voided_at = ?, void_reason = ? WHERE id = ?').bind(t, reason, id),
        audit(db, 'void', 'payment', id, { reason, amount: p.amount }),
      ]);
    } catch (e) {
      throw isConstraint(e) ? raced() : e;
    }
    return c.json(await getPayment(db, id));
  })

  // ---- Caisse
  .get('/cash', async (c) => {
    const db = c.env.DB;
    const session = await openSession(db);
    const [movements, history, last] = await db.batch<Record<string, unknown>>([
      db.prepare(`SELECT m.*, c.name AS client_name FROM cash_movements m LEFT JOIN payments p ON p.id = m.payment_id
                  LEFT JOIN clients c ON c.id = p.client_id WHERE m.cash_session_id = ? ORDER BY m.created_at DESC, m.rowid DESC`).bind(session?.id ?? ''),
      db.prepare('SELECT * FROM cash_sessions WHERE closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 31'),
      db.prepare('SELECT counted_amount FROM cash_sessions WHERE closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 1'),
    ]);
    return c.json({ session, movements: movements!.results, history: history!.results, last_counted: last!.results[0]?.counted_amount ?? 0 });
  })
  .post('/cash/open', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const id = uuid(b);
    const amount = money(b, 'opening_amount', "Fond de caisse");
    const current = await openSession(db);
    if (current?.id === id) return c.json(current);
    if (current) throw conflict('already_open', 'La caisse est déjà ouverte.');
    try {
      await db.batch([
        db.prepare('INSERT INTO cash_sessions (id, opened_at, opening_amount) VALUES (?,?,?)').bind(id, now(), amount),
        audit(db, 'open', 'cash_session', id, { opening_amount: amount }),
      ]);
    } catch (e) {
      throw isConstraint(e) ? conflict('already_open', 'La caisse est déjà ouverte.') : e;
    }
    return c.json(await openSession(db), 201);
  })
  .post('/cash/movements', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const id = uuid(b);
    const kind = b.kind;
    if (kind !== 'expense' && kind !== 'withdrawal' && kind !== 'deposit') throw bad('Type invalide');
    const amount = money(b, 'amount', 'Montant', { min: 1 });
    const label = kind === 'expense' ? required(b, 'label', 'Motif', 200) : text(b, 'label', 'Motif', 200);
    const get = () => db.prepare('SELECT * FROM cash_movements WHERE id = ?').bind(id).first();
    const existing = await get();
    if (existing) return c.json(existing);
    const cash = await requireOpenCash(db);
    const out = kind !== 'deposit';
    if (out && cash.balance < amount) throw conflict('cash_low', 'Solde de caisse insuffisant.');
    try {
      await db.batch([
        db.prepare(`INSERT INTO cash_movements (id, cash_session_id, direction, kind, amount, label, created_at)
                    VALUES (?1, ${OPEN_SESSION}, ?2, ?3,
                      CASE WHEN ?2 = 'in' OR (SELECT balance FROM cash_balance_v WHERE id = ${OPEN_SESSION}) >= ?4 THEN ?4 END, ?5, ?6)`)
          .bind(id, out ? 'out' : 'in', kind, amount, label, now()),
        audit(db, 'create', 'cash_movement', id, { kind, amount, label }),
      ]);
    } catch (e) {
      if (!isConstraint(e)) throw e;
      const twin = await get();
      if (twin) return c.json(twin);
      throw raced();
    }
    return c.json(await get(), 201);
  })
  .post('/cash/close', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const id = uuid(b);
    const counted = money(b, 'counted_amount', 'Montant compté');
    const note = text(b, 'note', 'Note', 500);
    const closed = await db.prepare(
      `UPDATE cash_sessions SET closed_at = ?1, counted_amount = ?2, note = ?3,
         expected_amount = (SELECT balance FROM cash_balance_v WHERE id = ?4),
         difference = ?2 - (SELECT balance FROM cash_balance_v WHERE id = ?4)
       WHERE id = ?4 AND closed_at IS NULL RETURNING *`,
    ).bind(now(), counted, note, id).first<Record<string, unknown>>();
    if (!closed) {
      const s = await db.prepare('SELECT * FROM cash_sessions WHERE id = ?').bind(id).first();
      if (!s) throw notFound('Caisse');
      return c.json(s);
    }
    await audit(db, 'close', 'cash_session', id, { expected: closed.expected_amount, counted, difference: closed.difference }).run();
    return c.json(closed);
  });
