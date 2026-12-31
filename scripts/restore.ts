// Turns a backup JSON into SQL for an EMPTY database (run the migrations first).
//   node scripts/restore.ts backup.json > restore.sql
//   npx wrangler d1 execute fixit-finance --remote --file restore.sql
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CORE_TABLES = ['counters', 'clients', 'repairs', 'repair_events', 'cash_sessions', 'payments', 'cash_movements', 'audit_logs'];
const STOCK_TABLES = ['suppliers', 'products', 'stock_lots', 'stock_movements', 'purchases', 'purchase_items', 'sales', 'sale_items', 'stock_returns', 'stock_return_items'];
const quote = (v: unknown) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replaceAll("'", "''") + "'");
const ident = (s: string) => {
  if (!/^[a-z_]+$/.test(s)) throw new Error('Colonne invalide: ' + s);
  return s;
};

export function toSql(backup: { app?: string; schema?: number; tables: Record<string, Record<string, unknown>[]> }): string[] {
  if (backup?.app !== 'fixit-finance' || (backup.schema !== 1 && backup.schema !== 2 && backup.schema !== 3)) {
    throw new Error("Ce fichier n'est pas une sauvegarde Fix'it Finance");
  }
  const tables = backup.schema === 3
    ? [...CORE_TABLES, 'suppliers', 'lcd_references', 'products', 'lcd_compatibility', 'lcd_evidence', ...STOCK_TABLES.filter((t) => t !== 'suppliers' && t !== 'products')]
    : backup.schema === 2
      ? [...CORE_TABLES, ...STOCK_TABLES]
      : CORE_TABLES;

  // Migrations may seed reference/catalogue rows (for example supplier-listed LCD
  // compatibility). Clear business tables in child-first order before importing
  // the snapshot, otherwise seeded unique keys collide with the backup rows.
  const deleteOrder = backup.schema === 3
    ? [
        'lcd_evidence', 'lcd_compatibility', 'stock_return_items', 'stock_returns',
        'sale_items', 'sales', 'purchase_items', 'purchases', 'stock_movements',
        'stock_lots', 'products', 'lcd_references', 'suppliers',
        'cash_movements', 'payments', 'repair_events', 'repairs', 'clients',
        'cash_sessions', 'counters', 'audit_logs',
      ]
    : backup.schema === 2
      ? [
          'stock_return_items', 'stock_returns', 'sale_items', 'sales',
          'purchase_items', 'purchases', 'stock_movements', 'stock_lots',
          'products', 'suppliers', 'cash_movements', 'payments',
          'repair_events', 'repairs', 'clients', 'cash_sessions',
          'counters', 'audit_logs',
        ]
      : [
          'cash_movements', 'payments', 'repair_events', 'repairs',
          'clients', 'cash_sessions', 'counters', 'audit_logs',
        ];

  return [
    ...deleteOrder.map((table) => 'DELETE FROM ' + table + ';'),
    ...tables.flatMap((t) =>
      (backup.tables[t] ?? []).map((row) => {
        const cols = Object.keys(row);
        return 'INSERT INTO ' + t + ' (' + cols.map(ident).join(', ') + ') VALUES (' +
          cols.map((c) => quote(row[c])).join(', ') + ');';
      }),
    ),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(toSql(JSON.parse(readFileSync(process.argv[2]!, 'utf8'))).join('\n') + '\n');
}
