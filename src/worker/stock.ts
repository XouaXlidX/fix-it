
import { Hono } from 'hono';
import {
  audit, bad, conflict, dateOnly, isConstraint, like, money, notFound, now,
  phone, readJson, required, text, tunisYear, type Env,
} from './lib';

const CATEGORIES = [
  'accessoires_gsm',
  'pieces_gsm',
  'accessoires_pc',
  'consommables',
  'autre',
] as const;

type Category = (typeof CATEGORIES)[number];

const makeSku = () =>
  `FX-${crypto.randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`;
const nextNumber = (db: D1Database, name: string) =>
  db.prepare(`
    INSERT INTO counters (name, year, value)
    VALUES (?, ?, 1)
    ON CONFLICT (name, year)
    DO UPDATE SET value = value + 1
  `).bind(name, tunisYear());

const refSql = (prefix: string) =>
  `(SELECT '${prefix}-' || substr(year, 3) || '-' ||
    printf('%04d', value)
    FROM counters
    WHERE name = '${prefix}' AND year = ${tunisYear()})`;
function stockMin(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 1_000_000
  ) {
    throw bad('Stock minimum invalide');
  }
  return value;
}
function quantity(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 1_000_000
  ) {
    throw bad('Quantité invalide');
  }
  return value;
}
function category(value: unknown): Category {
  if (!CATEGORIES.includes(value as Category)) {
    throw bad('Catégorie invalide');
  }
  return value as Category;
}

export const stock = new Hono<{ Bindings: Env }>()

  // ---- Fournisseurs

  .get('/suppliers', async (c) => {
    const q = (c.req.query('q') ?? '').trim();

    const { results } = await c.env.DB.prepare(`
      SELECT * FROM suppliers
      WHERE deleted_at IS NULL
        AND (name LIKE ? ESCAPE '\\' OR phone LIKE ?)
      ORDER BY name
      LIMIT 200
    `).bind(like(q), like(q)).all();

    return c.json(results);
  })

  .get('/stock/suppliers', async (c) => {
    const q = (c.req.query('q') ?? '').trim();

    const { results } = await c.env.DB.prepare(`
      SELECT * FROM suppliers
      WHERE deleted_at IS NULL
        AND (name LIKE ? ESCAPE '\\' OR phone LIKE ?)
      ORDER BY name
      LIMIT 200
    `).bind(like(q), like(q)).all();

    return c.json(results);
  })

  .post('/stock/suppliers', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);

    const id = crypto.randomUUID();
    const name = required(b, 'name', 'Nom', 150);
    const tel = phone(b);
    const email = text(b, 'email', 'Email', 150);
    const address = text(b, 'address', 'Adresse', 300);
    const notes = text(b, 'notes', 'Notes', 1000);
    const t = now();

    await db.batch([
      db.prepare(`
        INSERT INTO suppliers
          (id, name, phone, email, address, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, name, tel, email, address, notes, t, t),
      audit(db, 'create', 'supplier', id, { name, phone: tel }),
    ]);

    return c.json(
      await db.prepare('SELECT * FROM suppliers WHERE id = ?').bind(id).first(),
      201,
    );
  })

  .put('/stock/suppliers/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const b = await readJson(c.req.raw);

    const name = required(b, 'name', 'Nom', 150);
    const tel = phone(b);
    const email = text(b, 'email', 'Email', 150);
    const address = text(b, 'address', 'Adresse', 300);
    const notes = text(b, 'notes', 'Notes', 1000);

    const result = await db.prepare(`
      UPDATE suppliers
      SET name = ?, phone = ?, email = ?, address = ?,
          notes = ?, updated_at = ?
      WHERE id = ? AND deleted_at IS NULL
    `).bind(name, tel, email, address, notes, now(), id).run();

    if (!result.meta.changes) throw notFound('Fournisseur');

    await audit(db, 'update', 'supplier', id, { name }).run();

    return c.json(
      await db.prepare('SELECT * FROM suppliers WHERE id = ?').bind(id).first(),
    );
  })

  .delete('/stock/suppliers/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');

    const result = await db.prepare(`
      UPDATE suppliers SET deleted_at = ?, updated_at = ?
      WHERE id = ? AND deleted_at IS NULL
    `).bind(now(), now(), id).run();

    if (!result.meta.changes) throw notFound('Fournisseur');

    await audit(db, 'delete', 'supplier', id).run();

    return c.json({ ok: true });
  })

  // ---- Produits

  .get('/stock/products', async (c) => {
    const db = c.env.DB;
    const q = (c.req.query('q') ?? '').trim();
    const cat = c.req.query('category');
    const low = c.req.query('low') === '1';
    const inactive = c.req.query('inactive') === '1';

    if (cat && cat !== 'all') category(cat);

    const { results } = await db.prepare(`
      SELECT * FROM products
      WHERE (?1 = '' OR name LIKE ?2 ESCAPE '\\'
             OR sku LIKE ?2 ESCAPE '\\'
             OR barcode LIKE ?2 ESCAPE '\\')
        AND (?3 = 'all' OR category = ?3)
        AND (?4 = 1 OR active = 1)
        AND (?5 = 0 OR stock_quantity <= stock_min)
      ORDER BY name
      LIMIT 500
    `).bind(
      q,
      like(q),
      cat || 'all',
      inactive ? 1 : 0,
      low ? 1 : 0,
    ).all();

    return c.json(results);
  })

  // ---- Gestion du catalogue LCD
  .get('/stock/lcd/references', async (c) => {
    const { results } = await c.env.DB.prepare(`
      SELECT lr.*,
        (SELECT COUNT(*) FROM lcd_compatibility lc WHERE lc.lcd_id = lr.id) AS compatibility_count,
        (SELECT COUNT(*) FROM products p WHERE p.lcd_ref_id = lr.id AND p.active = 1) AS linked_products
      FROM lcd_references lr
      ORDER BY lr.reference
      LIMIT 500
    `).all();
    return c.json(results);
  })

  .post('/stock/lcd/references', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const id = crypto.randomUUID();
    const reference = required(b, 'reference', 'Référence LCD', 120);
    const technology = required(b, 'technology', 'Technologie', 30);
    if (!['Original', 'Incell', 'TFT', 'GX', 'JK', 'Autre'].includes(technology)) {
      throw bad('Technologie LCD invalide');
    }
    const frameType = text(b, 'frame_type', 'Châssis', 100);
    const connector = text(b, 'connector', 'Connecteur', 150);
    const resolution = text(b, 'resolution', 'Résolution', 100);
    const notes = text(b, 'notes', 'Notes', 1000);
    const stamp = now();
    try {
      await db.batch([
        db.prepare(`INSERT INTO lcd_references
          (id, reference, technology, frame_type, connector, resolution, notes, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, reference, technology, frameType, connector, resolution, notes, stamp, stamp),
        audit(db, 'create', 'lcd_reference', id, { reference, technology }),
      ]);
    } catch (error) {
      if (isConstraint(error)) throw conflict('lcd_reference_exists', 'Cette référence LCD existe déjà.');
      throw error;
    }
    return c.json(await db.prepare('SELECT * FROM lcd_references WHERE id = ?').bind(id).first(), 201);
  })

  .post('/stock/lcd/compatibility', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);
    const lcdId = required(b, 'lcd_id', 'Référence LCD', 100);
    const brand = required(b, 'brand', 'Marque', 100);
    const model = required(b, 'model', 'Modèle', 120);
    const modelCode = text(b, 'model_code', 'Code modèle', 100);
    const status = b.status ?? 'needs_check';
    if (!['verified', 'claimed', 'needs_check'].includes(String(status))) throw bad('Statut de compatibilité invalide');
    const sourceLabel = required(b, 'source_label', 'Source', 200);
    const sourceUrl = text(b, 'source_url', 'Lien source', 500);
    const evidenceNote = text(b, 'evidence_note', 'Preuve', 1000);
    if (status === 'verified' && (!evidenceNote || evidenceNote.length < 10)) {
      throw bad('Une preuve détaillée est obligatoire pour valider une compatibilité.');
    }
    const exists = await db.prepare('SELECT id FROM lcd_references WHERE id = ?').bind(lcdId).first();
    if (!exists) throw notFound('Référence LCD');
    const id = crypto.randomUUID();
    const stamp = now();
    try {
      const statements = [
        db.prepare(`INSERT INTO lcd_compatibility
          (id, lcd_id, brand, model, model_code, status, source_label, source_url, verified_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, lcdId, brand, model, modelCode, status, sourceLabel, sourceUrl, status === 'verified' ? stamp : null, stamp),
      ];
      if (status === 'verified') {
        statements.push(db.prepare(`INSERT INTO lcd_evidence
          (id, compatibility_id, source_label, source_url, evidence_note, checked_at)
          VALUES (?, ?, ?, ?, ?, ?)`)
          .bind(crypto.randomUUID(), id, sourceLabel, sourceUrl, evidenceNote, stamp));
      }
      statements.push(audit(db, 'create', 'lcd_compatibility', id, { lcd_id: lcdId, brand, model, status }));
      await db.batch(statements);
    } catch (error) {
      if (isConstraint(error)) throw conflict('lcd_compatibility_exists', 'Cette compatibilité existe déjà.');
      throw error;
    }
    return c.json(await db.prepare('SELECT * FROM lcd_compatibility WHERE id = ?').bind(id).first(), 201);
  })

  // ---- Catalogue LCD : seules les compatibilités vérifiées sont proposées.
  .get('/stock/lcd/search', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    if (q.length < 2) return c.json([]);
    const pattern = like(q);
    const { results } = await c.env.DB.prepare(`
      SELECT
        lr.id AS lcd_id, lr.reference, lr.technology, lr.frame_type,
        lr.connector, lr.resolution, lr.notes AS lcd_notes,
        lc.brand, lc.model, lc.model_code,
        lc.source_label, lc.source_url, lc.verified_at,
        p.id AS product_id, p.sku, p.name AS product_name,
        p.purchase_price, p.sale_price, p.stock_quantity, p.stock_min
      FROM lcd_compatibility lc
      JOIN lcd_references lr ON lr.id = lc.lcd_id
      LEFT JOIN products p ON p.lcd_ref_id = lr.id AND p.active = 1
      WHERE lc.status = 'verified'
        AND (lc.model LIKE ? ESCAPE '\\'
          OR lc.model_code LIKE ? ESCAPE '\\'
          OR lc.brand LIKE ? ESCAPE '\\'
          OR (lc.brand || ' ' || lc.model) LIKE ? ESCAPE '\\'
          OR lr.reference LIKE ? ESCAPE '\\')
      ORDER BY lc.brand, lc.model, lr.reference, p.name
      LIMIT 200
    `).bind(pattern, pattern, pattern, pattern, pattern).all();
    return c.json(results);
  })

  .get('/stock/alerts', async (c) => {
    const { results } = await c.env.DB.prepare(`
      SELECT id, sku, name, category, stock_quantity, stock_min
      FROM products
      WHERE active = 1 AND stock_quantity <= stock_min
      ORDER BY stock_quantity ASC, name
    `).all();

    return c.json({
      count: results.length,
      products: results,
    });
  })

.get('/stock/products/:id', async (c) => {
    const product = await c.env.DB.prepare(
      'SELECT * FROM products WHERE id = ?',
    ).bind(c.req.param('id')).first();

    if (!product) throw notFound('Produit');

    const { results: lots } = await c.env.DB.prepare(`
      SELECT
        l.id,
        l.product_id,
        l.supplier_id,
        s.name AS supplier_name,
        l.purchase_price,
        l.initial_quantity,
        l.remaining_quantity,
        l.purchased_at,
        l.created_at
      FROM stock_lots l
      LEFT JOIN suppliers s ON s.id = l.supplier_id
      WHERE l.product_id = ?
      ORDER BY l.created_at DESC
    `).bind(c.req.param('id')).all();

    return c.json({
      ...product,
      lots,
    });
  })


  .post('/stock/products', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);

    const id = crypto.randomUUID();
    const name = required(b, 'name', 'Nom du produit', 200);
    const cat = category(b.category);
    const description = text(b, 'description', 'Description', 1000);
    const barcode = text(b, 'barcode', 'Code-barres', 100);
    const purchasePrice = money(b, 'purchase_price', "Prix d'achat");
    const salePrice = money(b, 'sale_price', 'Prix de vente');
    const min = stockMin(b.stock_min ?? 0);

    const mode = b.sku_mode ?? 'manual';
    if (mode !== 'manual' && mode !== 'auto') {
      throw bad('Mode SKU invalide');
    }

    const sku = mode === 'auto'
      ? makeSku()
      : required(b, 'sku', 'SKU', 60);

    const t = now();

    try {
      await db.batch([
        db.prepare(`
          INSERT INTO products (
            id, sku, barcode, name, category, description,
            purchase_price, sale_price, stock_min,
            stock_quantity, active, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
        `).bind(
          id, sku, barcode, name, cat, description,
          purchasePrice, salePrice, min, t, t,
        ),
        audit(db, 'create', 'product', id, {
          sku, name, category: cat,
        }),
      ]);
    } catch (e) {
      if (isConstraint(e)) {
        throw conflict('product_exists', 'SKU ou code-barres déjà utilisé.');
      }
      throw e;
    }

    return c.json(
      await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first(),
      201,
    );
  })

  .put('/stock/products/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const b = await readJson(c.req.raw);

    const name = required(b, 'name', 'Nom du produit', 200);
    const cat = category(b.category);
    const description = text(b, 'description', 'Description', 1000);
    const barcode = text(b, 'barcode', 'Code-barres', 100);
    const purchasePrice = money(b, 'purchase_price', "Prix d'achat");
    const salePrice = money(b, 'sale_price', 'Prix de vente');
    const min = stockMin(b.stock_min ?? 0);
    const sku = required(b, 'sku', 'SKU', 60);

    try {
      const result = await db.prepare(`
        UPDATE products SET
          sku = ?, barcode = ?, name = ?, category = ?,
          description = ?, purchase_price = ?, sale_price = ?,
          stock_min = ?, updated_at = ?
        WHERE id = ?
      `).bind(
        sku, barcode, name, cat, description,
        purchasePrice, salePrice, min, now(), id,
      ).run();

      if (!result.meta.changes) throw notFound('Produit');

      await audit(db, 'update', 'product', id, { sku, name }).run();
    } catch (e) {
      if (isConstraint(e)) {
        throw conflict('product_exists', 'SKU ou code-barres déjà utilisé.');
      }
      throw e;
    }

    return c.json(
      await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first(),
    );
  })

  .post('/stock/products/:id/active', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const b = await readJson(c.req.raw);

    if (typeof b.active !== 'boolean') {
      throw bad('État du produit invalide');
    }

    const result = await db.prepare(`
      UPDATE products SET active = ?, updated_at = ?
      WHERE id = ?
    `).bind(b.active ? 1 : 0, now(), id).run();

    if (!result.meta.changes) throw notFound('Produit');

    await audit(db, b.active ? 'activate' : 'deactivate', 'product', id).run();

    return c.json(
      await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first(),
    );
  })
  // ---- Achats

  .get('/stock/purchases', async (c) => {
    const { results } = await c.env.DB.prepare(`
      SELECT
        p.*,
        s.name AS supplier_name,
        (SELECT COUNT(*) FROM purchase_items i
         WHERE i.purchase_id = p.id) AS items_count
      FROM purchases p
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      ORDER BY p.purchased_at DESC, p.created_at DESC
      LIMIT 200
    `).all();

    return c.json(results);
  })

  .post('/stock/purchases', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);

    const id = crypto.randomUUID();
    const supplierId = text(b, 'supplier_id', 'Fournisseur', 100);
const purchasedAt = dateOnly(b, 'purchased_at', 'Date achat') ?? now().slice(0, 10);    const note = text(b, 'note', 'Note', 1000);
    const paid = money(b, 'paid', 'Montant payé');

    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 20) {
      throw bad('Ajoutez entre 1 et 20 produits');
    }

    if (supplierId) {
      const supplier = await db.prepare(`
        SELECT id FROM suppliers
        WHERE id = ? AND deleted_at IS NULL
      `).bind(supplierId).first();

      if (!supplier) throw notFound('Fournisseur');
    }

    const items = b.items.map((raw: unknown) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw bad('Ligne de produit invalide');
      }

      const item = raw as Record<string, unknown>;
      const productId = required(item, 'product_id', 'Produit', 100);
      const qty = quantity(item.quantity);
      const unitPrice = money(item, 'unit_price', "Prix d'achat");
      const subtotal = qty * unitPrice;

      if (!Number.isSafeInteger(subtotal)) {
        throw bad('Montant de ligne trop élevé');
      }

      return { productId, qty, unitPrice, subtotal };
    });

    const total = items.reduce((sum, item) => sum + item.subtotal, 0);

    if (!Number.isSafeInteger(total) || paid > total) {
      throw bad('Montant payé supérieur au total ou total invalide');
    }

    const cash = await db.prepare(`
      SELECT id FROM cash_sessions
      WHERE closed_at IS NULL
      LIMIT 1
    `).first<{ id: string }>();

    if (paid > 0 && !cash) {
      throw conflict('cash_closed', 'Ouvrez la caisse avant d’enregistrer un paiement.');
    }

    for (const item of items) {
      const product = await db.prepare(`
        SELECT id FROM products WHERE id = ? AND active = 1
      `).bind(item.productId).first();

      if (!product) throw notFound('Produit');
    }

    const t = now();
    const statements = [
      nextNumber(db, 'A'),
      db.prepare(`
        INSERT INTO purchases
          (id, ref, supplier_id, total, paid, note, purchased_at, created_at)
        VALUES (?, ${refSql('A')}, ?, ?, ?, ?, ?, ?)
      `).bind(id, supplierId, total, paid, note, purchasedAt, t),
    ];

    for (const item of items) {
      const lotId = crypto.randomUUID();
      const itemId = crypto.randomUUID();
      const movementId = crypto.randomUUID();

      statements.push(
        db.prepare(`
          INSERT INTO stock_lots
            (id, product_id, supplier_id, purchase_price,
             initial_quantity, remaining_quantity, purchased_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          lotId, item.productId, supplierId, item.unitPrice,
          item.qty, item.qty, purchasedAt, t,
        ),
        db.prepare(`
          INSERT INTO purchase_items
            (id, purchase_id, product_id, lot_id, quantity, unit_price, subtotal)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          itemId, id, item.productId, lotId,
          item.qty, item.unitPrice, item.subtotal,
        ),
        db.prepare(`
          INSERT INTO stock_movements
            (id, product_id, lot_id, type, quantity, unit_price, reference, created_at)
          VALUES (?, ?, ?, 'purchase', ?, ?, ${refSql('A')}, ?)
        `).bind(
          movementId, item.productId, lotId,
          item.qty, item.unitPrice, t,
        ),
        db.prepare(`
          UPDATE products
          SET stock_quantity = stock_quantity + ?,
              purchase_price = ?, updated_at = ?
          WHERE id = ?
        `).bind(item.qty, item.unitPrice, t, item.productId),
      );
    }

    if (paid > 0 && cash) {
      statements.push(
        db.prepare(`
          INSERT INTO cash_movements
            (id, cash_session_id, direction, kind, amount, label, created_at)
          VALUES (?, ?, 'out', 'expense', ?, ?, ?)
        `).bind(
          crypto.randomUUID(), cash.id, paid,
          `Achat ${id}`, t,
        ),
      );
    }

    statements.push(
      audit(db, 'create', 'purchase', id, {
        total, paid, supplier_id: supplierId, items_count: items.length,
      }),
    );

    try {
      await db.batch(statements);
    } catch (e) {
      if (isConstraint(e)) {
        throw conflict('purchase_conflict', 'Impossible d’enregistrer cet achat.');
      }
      throw e;
    }

    return c.json(
      await db.prepare('SELECT * FROM purchases WHERE id = ?').bind(id).first(),
      201,
    );
      })
  .get('/stock/sales', async (c) => {
    const { results } = await c.env.DB.prepare(`
      SELECT
        s.*,
        cl.name AS client_name,
        (
          SELECT COUNT(*)
          FROM sale_items i
          WHERE i.sale_id = s.id
        ) AS items_count
      FROM sales s
      LEFT JOIN clients cl ON cl.id = s.client_id
      ORDER BY s.sold_at DESC, s.created_at DESC
      LIMIT 200
    `).all();

    return c.json(results);
  })

  .post('/stock/sales', async (c) => {
    const db = c.env.DB;
    const b = await readJson(c.req.raw);

    const id = crypto.randomUUID();
    const clientId = text(b, 'client_id', 'Client', 100);
    const soldAt =
      dateOnly(b, 'sold_at', 'Date vente') ?? now().slice(0, 10);
    const note = text(b, 'note', 'Note', 1000);
    const paid = money(b, 'paid', 'Montant payé');

    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 20) {
      throw bad('Une vente doit contenir entre 1 et 20 articles');
    }

    if (clientId) {
      const client = await db.prepare(
        'SELECT id FROM clients WHERE id = ?',
      ).bind(clientId).first();

      if (!client) throw notFound('Client');
    }

    const items = b.items.map((raw: unknown) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw bad('Article invalide');
      }

      const item = raw as Record<string, unknown>;
      const productId = item.product_id;

      if (typeof productId !== 'string' || !productId.trim()) {
        throw bad('Produit obligatoire');
      }

      const qty = quantity(item.quantity);
      const unitPrice = money(
        item as Record<string, unknown>,
        'unit_price',
        'Prix de vente',
      );

      const subtotal = qty * unitPrice;

      if (!Number.isSafeInteger(subtotal)) {
        throw bad('Montant trop élevé');
      }

      return {
        productId,
        qty,
        unitPrice,
        subtotal,
      };
    });

    const total = items.reduce((sum, item) => sum + item.subtotal, 0);

    if (!Number.isSafeInteger(total) || paid > total) {
      throw bad('Montant payé invalide');
    }

    const cash = paid > 0
      ? await db.prepare(`
          SELECT id FROM cash_sessions
          WHERE closed_at IS NULL
          ORDER BY opened_at DESC
          LIMIT 1
        `).first<{ id: string }>()
      : null;

    if (paid > 0 && !cash) {
      throw conflict('cash_closed', 'La caisse est fermée');
    }

    const stockByLot = new Map<string, number>();
    const statements = [nextNumber(db, 'V')];

    statements.push(
      db.prepare(`
        INSERT INTO sales (
          id, ref, client_id, total, paid,
          payment_method, note, sold_at, created_at
        )
        VALUES (?, ${refSql('V')}, ?, ?, ?, 'cash', ?, ?, ?)
      `).bind(id, clientId, total, paid, note, soldAt, now()),
    );

    for (const item of items) {
      const product = await db.prepare(`
        SELECT id, name, stock_quantity, active
        FROM products
        WHERE id = ?
      `).bind(item.productId).first<{
        id: string;
        name: string;
        stock_quantity: number;
        active: number;
      }>();

      if (!product || product.active !== 1) {
        throw notFound('Produit');
      }

      if (product.stock_quantity < item.qty) {
        throw conflict('stock_insufficient', `Stock insuffisant : ${product.name}`);
      }

      const { results: lots } = await db.prepare(`
        SELECT id, purchase_price, remaining_quantity
        FROM stock_lots
        WHERE product_id = ? AND remaining_quantity > 0
        ORDER BY purchased_at ASC, created_at ASC, id ASC
      `).bind(item.productId).all<{
        id: string;
        purchase_price: number;
        remaining_quantity: number;
      }>();

      let remaining = item.qty;
      let totalCost = 0;

      for (const lot of lots) {
        const available =
          stockByLot.has(lot.id)
            ? stockByLot.get(lot.id)!
            : lot.remaining_quantity;

        if (available <= 0 || remaining <= 0) continue;

        const used = Math.min(available, remaining);

        stockByLot.set(lot.id, available - used);
        remaining -= used;
        totalCost += used * lot.purchase_price;

        statements.push(
          db.prepare(`
            UPDATE stock_lots
            SET remaining_quantity = remaining_quantity - ?
            WHERE id = ? AND remaining_quantity >= ?
          `).bind(used, lot.id, used),
        );

        statements.push(
          db.prepare(`
            INSERT INTO stock_movements (
              id, product_id, lot_id, type, quantity,
              unit_price, reference, note, created_at
            )
            VALUES (?, ?, ?, 'sale', ?, ?, ${refSql('V')}, ?, ?)
          `).bind(
            crypto.randomUUID(),
            item.productId,
            lot.id,
            -used,
            item.unitPrice,
            note,
            now(),
          ),
        );
      }

      if (remaining > 0) {
        throw conflict('lots_insufficient', `Lots insuffisants : ${product.name}`);
      }

      const averageCost = Math.round(totalCost / item.qty);

      statements.push(
        db.prepare(`
          INSERT INTO sale_items (
            id, sale_id, product_id, quantity,
            unit_price, unit_cost, subtotal
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          crypto.randomUUID(),
          id,
          item.productId,
          item.qty,
          item.unitPrice,
          averageCost,
          item.subtotal,
        ),
      );

      statements.push(
        db.prepare(`
          UPDATE products
          SET stock_quantity = stock_quantity - ?,
              updated_at = ?
          WHERE id = ? AND stock_quantity >= ?
        `).bind(item.qty, now(), item.productId, item.qty),
      );
    }

    if (paid > 0 && cash) {
      statements.push(
        db.prepare(`
          INSERT INTO cash_movements (
            id, cash_session_id, direction, kind,
            amount, label, created_at
          )
          VALUES (?, ?, 'in', 'payment', ?, ?, ?)
        `).bind(
          crypto.randomUUID(),
          cash.id,
          paid,
          `Vente ${id}`,
          now(),
        ),
      );
    }

    statements.push(
      audit(db, 'create', 'sale', id, {
        total,
        paid,
        items_count: items.length,
      }),
    );

    try {
      await db.batch(statements);
    } catch (error) {
      if (isConstraint(error)) {
        throw conflict('sale_failed', 'Impossible de créer la vente');
      }
      throw error;
    }

    const sale = await db.prepare(
      'SELECT * FROM sales WHERE id = ?',
    ).bind(id).first();

    return c.json(sale, 201);
  });