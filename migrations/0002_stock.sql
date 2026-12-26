-- Fix'it Finance: stock, suppliers, purchase lots, sales and returns.

CREATE TABLE suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX idx_suppliers_name ON suppliers(name);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  barcode TEXT,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'accessoires_gsm',
      'pieces_gsm',
      'accessoires_pc',
      'consommables',
      'autre'
    )
  ),
  description TEXT,
  purchase_price INTEGER NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  sale_price INTEGER NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  stock_min INTEGER NOT NULL DEFAULT 0 CHECK (stock_min >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_products_name ON products(name);
CREATE INDEX idx_products_category ON products(category);
CREATE INDEX idx_products_barcode ON products(barcode);

CREATE TABLE stock_lots (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  supplier_id TEXT REFERENCES suppliers(id),
  purchase_price INTEGER NOT NULL CHECK (purchase_price >= 0),
  initial_quantity INTEGER NOT NULL CHECK (initial_quantity > 0),
  remaining_quantity INTEGER NOT NULL CHECK (remaining_quantity >= 0),
  purchased_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_stock_lots_product ON stock_lots(product_id, purchased_at);

CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  lot_id TEXT REFERENCES stock_lots(id),
  type TEXT NOT NULL CHECK (
    type IN (
      'purchase',
      'sale',
      'repair_use',
      'customer_return',
      'supplier_return',
      'adjustment',
      'exchange'
    )
  ),
  quantity INTEGER NOT NULL CHECK (quantity <> 0),
  unit_price INTEGER NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  reference TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_stock_movements_product ON stock_movements(product_id, created_at);

CREATE TABLE purchases (
  id TEXT PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  supplier_id TEXT REFERENCES suppliers(id),
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  paid INTEGER NOT NULL DEFAULT 0 CHECK (paid >= 0),
  note TEXT,
  purchased_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE purchase_items (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  lot_id TEXT NOT NULL REFERENCES stock_lots(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE INDEX idx_purchase_items_purchase ON purchase_items(purchase_id);

CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  client_id TEXT REFERENCES clients(id),
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  paid INTEGER NOT NULL DEFAULT 0 CHECK (paid >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash')),
  note TEXT,
  sold_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE INDEX idx_sale_items_sale ON sale_items(sale_id);

CREATE TABLE stock_returns (
  id TEXT PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('customer_return','supplier_return','exchange')),
  sale_id TEXT REFERENCES sales(id),
  supplier_id TEXT REFERENCES suppliers(id),
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE stock_return_items (
  id TEXT PRIMARY KEY,
  return_id TEXT NOT NULL REFERENCES stock_returns(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0)
);