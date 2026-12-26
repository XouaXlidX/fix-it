
import type { Env } from './lib';
import { now, ApiError } from './lib';

/** Business tables only. Authentication data is never exported or restored. */
export const TABLES = [
  'counters',
  'clients',
  'repairs',
  'repair_events',
  'cash_sessions',
  'payments',
  'cash_movements',
  'audit_logs',
] as const;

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
} as const;

type TableName = keyof typeof COLUMNS;
type Cell = string | number | null;

type Backup = {
  app: 'fixit-finance';
  schema: 1;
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
    schema: 1,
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

  if (data.app !== 'fixit-finance' || data.schema !== 1) {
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

  for (const table of TABLES) {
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
      const expected = COLUMNS[table] as readonly string[];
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
    'cash_movements',
    'payments',
    'repair_events',
    'repairs',
    'clients',
    'cash_sessions',
    'counters',
    'audit_logs',
  ];

  for (const table of deleteOrder) {
    statements.push(env.DB.prepare(`DELETE FROM ${table}`));
  }

  // Insert parents before children.
  for (const table of TABLES) {
    const columns = COLUMNS[table] as readonly string[];
    const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;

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
      TABLES.map((table) => [table, (backup.tables[table] as unknown[]).length]),
    ),
  };
}
