-- Verified LCD compatibility catalogue. No compatibility is trusted without a source.
ALTER TABLE products ADD COLUMN lcd_ref_id TEXT REFERENCES lcd_references(id);

CREATE TABLE lcd_references (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  technology TEXT NOT NULL CHECK (technology IN ('Original','Incell','TFT','GX','JK','Autre')),
  frame_type TEXT,
  connector TEXT,
  resolution TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE lcd_compatibility (
  id TEXT PRIMARY KEY,
  lcd_id TEXT NOT NULL REFERENCES lcd_references(id),
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  model_code TEXT,
  status TEXT NOT NULL CHECK (status IN ('verified','claimed','needs_check')),
  source_label TEXT NOT NULL,
  source_url TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (lcd_id, brand, model, model_code)
);

CREATE INDEX idx_lcd_compatibility_model ON lcd_compatibility(model, model_code, brand);
CREATE INDEX idx_products_lcd_ref ON products(lcd_ref_id);

CREATE TABLE lcd_evidence (
  id TEXT PRIMARY KEY,
  compatibility_id TEXT NOT NULL REFERENCES lcd_compatibility(id),
  source_label TEXT NOT NULL,
  source_url TEXT,
  evidence_note TEXT NOT NULL,
  checked_at TEXT NOT NULL
);
