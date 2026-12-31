
import type { Env } from './lib';
import { now, ApiError } from './lib';

/** Business tables only. Authentication data is never exported or restored. */
const CORE_TABLES = [
  'counters', 'clients', 'repairs', 'repair_events',
  'cash_sessions', 'payments', 'cash_movements', 'audit_logs',
] as const;

const STOCK_TABLES = [
  'suppliers', 'lcd_references', 'products', 'lcd_compatibility', 'lcd_evidence',
  'stock_lots', 'stock_movements', 'purchases', 'purchase_items',
  'sales', 'sale_items', 'stock_returns', 'stock_return_items',
] as const;

export const TABLES = [...CORE_TABLES, ...STOCK_TABLES] as const;

const MAX_BACKUP_ROWS = 10_000;

const COLUMNS = {
  counters: ['name', 'year', 'value'],
  clients: ['id', 'name', 'phone', 'notes', 'created_at', 'updated_at', 'deleted_at'],
  repairs: [
    'id', 'ref', 'client_id', 'brand', 'model', 'imei',
    'device_state', 'accessories', 'issue', 'diagnosis',
    'parts_price', 'labour_price', 'total', 'status',
    'promised_at', 'received_at', 'completed_at',
    'delivered_at', 'created_at', 'updated_at',
  ],
  repair_events: ['id', 'repair_id', 'at', 'status', 'note'],
  cash_sessions: [
    'id', 'opened_at', 'opening_amount', 'closed_at',
    'expected_amount', 'counted_amount', 'difference', 'note',
  ],
  payments: [
    'id', 'ref', 'client_id', 'repair_id', 'amount',
    'method', 'cash_session_id', 'note', 'created_at',
    'voided_at', 'void_reason',
  ],
  cash_movements: [
    'id', 'cash_session_id', 'direction', 'kind',
    'amount', 'payment_id', 'label', 'created_at',
  ],
  audit_logs: ['id', 'at', 'action', 'entity', 'entity_id', 'data'],
  suppliers: ['id', 'name', 'phone', 'email', 'address', 'notes', 'created_at', 'updated_at', 'deleted_at'],
  lcd_references: ['id', 'reference', 'technology', 'frame_type', 'connector', 'resolution', 'notes', 'created_at', 'updated_at'],
  products: ['id', 'sku', 'barcode', 'name', 'category', 'description', 'purchase_price', 'sale_price', 'stock_min', 'stock_quantity', 'active', 'created_at', 'updated_at', 'lcd_ref_id'],
  lcd_compatibility: ['id', 'lcd_id', 'brand', 'model', 'model_code', 'status', 'source_label', 'source_url', 'verified_at', 'created_at'],
  lcd_evidence: ['id', 'compatibility_id', 'source_label', 'source_url', 'evidence_note', 'checked_at'],
  stock_lots: ['id', 'product_id', 'supplier_id', 'purchase_price', 'initial_quantity', 'remaining_quantity', 'purchased_at', 'created_at'],
  stock_movements: ['id', 'product_id', 'lot_id', 'type', 'quantity', 'unit_price', 'reference', 'note', 'created_at'],
  purchases: ['id', 'ref', 'supplier_id', 'total', 'paid', 'note', 'purchased_at', 'created_at'],
  purchase_items: ['id', 'purchase_id', 'product_id', 'lot_id', 'quantity', 'unit_price', 'subtotal'],
  sales: ['id', 'ref', 'client_id', 'total', 'paid', 'payment_method', 'note', 'sold_at', 'created_at'],
  sale_items: ['id', 'sale_id', 'product_id', 'quantity', 'unit_price', 'unit_cost', 'subtotal'],
  stock_returns: ['id', 'ref', 'type', 'sale_id', 'supplier_id', 'note', 'created_at'],
  stock_return_items: ['id', 'return_id', 'product_id', 'quantity', 'unit_price'],
} as const;

type TableName = keyof typeof COLUMNS;
type Cell = string | number | null;

type Backup = {
  app: 'fixit-finance';
  schema: 1 | 2 | 3;
  exported_at: string;
  tables: Record<TableName, unknown>;
};

/** Export business data in one consistent D1 batch. */
export async function exportAll(env: Env) {
  const res = await env.DB.batch<Record<string, unknown>>(
    TABLES.map((t) => env.DB.prepare(`SELECT * FROM ${t}`)),
  );

  return {
    app: 'fixit-finance',
    schema: 3,
    exported_at: now(),
    tables: Object.fromEntries(
      TABLES.map((t, i) => [t, res[i]!.results]),
    ),
  };
}

/** Validate an imported backup before preparing any database changes. */
function validateBackup(input: unknown): Backup {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ApiError(400, 'backup_invalid', 'Fichier de sauvegarde invalide.');
  }

  const data = input as Record<string, unknown>;

  if (data.app !== 'fixit-finance' || (data.schema !== 1 && data.schema !== 2 && data.schema !== 3)) {
    throw new ApiError(400, 'backup_version', 'Version de sauvegarde non compatible.');
  }

  if (
    typeof data.exported_at !== 'string' ||
    !data.tables ||
    typeof data.tables !== 'object' ||
    Array.isArray(data.tables)
  ) {
    throw new ApiError(400, 'backup_invalid', 'Structure de sauvegarde invalide.');
  }

  const tables = data.tables as Record<string, unknown>;
  let totalRows = 0;

  const tablesToValidate = data.schema === 3 ? TABLES : data.schema === 2 ? TABLES.filter((table) => !['lcd_references', 'lcd_compatibility', 'lcd_evidence'].includes(table)) : CORE_TABLES;

  for (const table of tablesToValidate) {
    if (!Array.isArray(tables[table])) {
      throw new ApiError(400, 'backup_invalid', `Données invalides: ${table}`);
    }

    totalRows += tables[table].length;

    if (totalRows > MAX_BACKUP_ROWS) {
      throw new ApiError(400, 'backup_too_large', 'La sauvegarde contient trop de données.');
    }

    for (const row of tables[table] as unknown[]) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new ApiError(400, 'backup_invalid', `Ligne invalide: ${table}`);
      }

      const record = row as Record<string, unknown>;
      const expected = (data.schema === 2 && table === 'products'
        ? ['id', 'sku', 'barcode', 'name', 'category', 'description', 'purchase_price', 'sale_price', 'stock_min', 'stock_quantity', 'active', 'created_at', 'updated_at']
        : COLUMNS[table]) as readonly string[];
      const keys = Object.keys(record);

      if (
        keys.length !== expected.length ||
        expected.some((column) => !Object.hasOwn(record, column))
      ) {
        throw new ApiError(400, 'backup_invalid', `Colonnes invalides: ${table}`);
      }

      for (const column of expected) {
        const value = record[column];

        if (
          value !== null &&
          typeof value !== 'string' &&
          (typeof value !== 'number' || !Number.isFinite(value))
        ) {
          throw new ApiError(400, 'backup_invalid', `Valeur invalide: ${table}.${column}`);
        }
      }
    }
  }

  return data as Backup;
}

/**
 * Replace business data atomically.
 * D1 batch rolls back the complete batch if a statement fails.
 * Authentication settings are preserved.
 */
export async function restoreAll(env: Env, input: unknown) {
  const backup = validateBackup(input);
  const statements = [];

  // Delete children before parents.
  const deleteOrder: TableName[] = [
    ...(backup.schema >= 2 ? [
      ...(backup.schema === 3 ? ['lcd_evidence', 'lcd_compatibility'] as TableName[] : []),
      'stock_return_items', 'stock_returns', 'sale_items', 'sales',
      'purchase_items', 'purchases', 'stock_movements', 'stock_lots',
      'products', ...(backup.schema === 3 ? ['lcd_references'] as TableName[] : []), 'suppliers',
    ] as TableName[] : []),
    'cash_movements', 'payments', 'repair_events', 'repairs',
    ...(backup.schema >= 2 ? ['clients'] as TableName[] : []),
    'cash_sessions', 'counters', 'audit_logs',
  ];

  for (const table of deleteOrder) {
    statements.push(env.DB.prepare(`DELETE FROM ${table}`));
  }

  // Insert parents before children.
  const tablesToRestore = backup.schema === 3 ? TABLES : backup.schema === 2 ? TABLES.filter((table) => !['lcd_references', 'lcd_compatibility', 'lcd_evidence'].includes(table)) : CORE_TABLES;
  for (const table of tablesToRestore) {
    const columns = (backup.schema === 2 && table === 'products'
      ? ['id', 'sku', 'barcode', 'name', 'category', 'description', 'purchase_price', 'sale_price', 'stock_min', 'stock_quantity', 'active', 'created_at', 'updated_at']
      : COLUMNS[table]) as readonly string[];
    const insert = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
    const sql = table === 'clients' && backup.schema === 1
      ? insert + ` ON CONFLICT(id) DO UPDATE SET ${columns.filter((column) => column !== 'id').map((column) => `${column} = excluded.${column}`).join(', ')}`
      : insert;

    for (const row of backup.tables[table] as Record<string, Cell>[]) {
      statements.push(
        env.DB.prepare(sql).bind(...columns.map((column) => row[column])),
      );
    }
  }

  await env.DB.batch(statements);

  return {
    restored_at: now(),
    tables: Object.fromEntries(
      tablesToRestore.map((table) => [table, (backup.tables[table] as unknown[]).length]),
    ),
  };
}
