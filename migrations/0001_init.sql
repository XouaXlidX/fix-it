-- Fix'it Finance, step 1: clients, repairs, payments, caisse, audit.
-- Money is stored as INTEGER millimes (1 DT = 1000 millimes) to avoid float errors.
-- IDs are client-generated UUIDs so a retried request never creates a duplicate.

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  last_seen   TEXT NOT NULL,
  locked      INTEGER NOT NULL DEFAULT 0,
  pin_fails   INTEGER NOT NULL DEFAULT 0,
  user_agent  TEXT
);

CREATE TABLE login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         TEXT NOT NULL,
  ip         TEXT,
  success    INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts_at ON login_attempts(at);

CREATE TABLE counters (
  name  TEXT NOT NULL,
  year  INTEGER NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (name, year)
);

CREATE TABLE clients (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT,
  notes       TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_clients_name ON clients(name);
CREATE INDEX idx_clients_phone ON clients(phone);

CREATE TABLE repairs (
  id              TEXT PRIMARY KEY,
  ref             TEXT NOT NULL UNIQUE,
  client_id       TEXT NOT NULL REFERENCES clients(id),
  brand           TEXT NOT NULL,
  model           TEXT,
  imei            TEXT,
  device_state    TEXT,          -- condition at drop-off
  accessories     TEXT,          -- what was left with the device
  issue           TEXT NOT NULL, -- panne déclarée
  diagnosis       TEXT,
  parts_price     INTEGER NOT NULL DEFAULT 0 CHECK (parts_price >= 0), -- charged to the client
  labour_price    INTEGER NOT NULL DEFAULT 0 CHECK (labour_price >= 0),
  total           INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  status          TEXT NOT NULL DEFAULT 'en_attente'
                  CHECK (status IN ('en_attente','en_cours','terminee','livree','annulee')),
  promised_at     TEXT,
  received_at     TEXT NOT NULL,
  completed_at    TEXT,
  delivered_at    TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_repairs_client ON repairs(client_id);
CREATE INDEX idx_repairs_status ON repairs(status);

CREATE TABLE repair_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  repair_id  TEXT NOT NULL REFERENCES repairs(id),
  at         TEXT NOT NULL,
  status     TEXT NOT NULL,
  note       TEXT
);
CREATE INDEX idx_repair_events_repair ON repair_events(repair_id);

CREATE TABLE cash_sessions (
  id               TEXT PRIMARY KEY,
  opened_at        TEXT NOT NULL,
  opening_amount   INTEGER NOT NULL CHECK (opening_amount >= 0),
  closed_at        TEXT,
  expected_amount  INTEGER,
  counted_amount   INTEGER,
  difference       INTEGER,
  note             TEXT
);
-- At most one open session at any time.
CREATE UNIQUE INDEX idx_cash_sessions_one_open ON cash_sessions((closed_at IS NULL)) WHERE closed_at IS NULL;

CREATE TABLE payments (
  id               TEXT PRIMARY KEY,
  ref              TEXT NOT NULL UNIQUE,
  client_id        TEXT REFERENCES clients(id),
  repair_id        TEXT REFERENCES repairs(id),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  method           TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash')),
  cash_session_id  TEXT NOT NULL REFERENCES cash_sessions(id),
  note             TEXT,
  created_at       TEXT NOT NULL,
  voided_at        TEXT,
  void_reason      TEXT
);
CREATE INDEX idx_payments_client ON payments(client_id);
CREATE INDEX idx_payments_repair ON payments(repair_id);

CREATE TABLE cash_movements (
  id               TEXT PRIMARY KEY,
  cash_session_id  TEXT NOT NULL REFERENCES cash_sessions(id),
  direction        TEXT NOT NULL CHECK (direction IN ('in','out')),
  kind             TEXT NOT NULL CHECK (kind IN ('payment','payment_void','expense','withdrawal','deposit')),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  payment_id       TEXT REFERENCES payments(id),
  label            TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX idx_cash_movements_session ON cash_movements(cash_session_id);

CREATE TABLE audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         TEXT NOT NULL,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  data       TEXT
);
CREATE INDEX idx_audit_entity ON audit_logs(entity, entity_id);

-- Single definition of "paid" and "remaining", used everywhere.
CREATE VIEW repairs_v AS
SELECT r.*, c.name AS client_name, c.phone AS client_phone,
       COALESCE(p.paid, 0) AS paid,
       CASE WHEN r.status = 'annulee' THEN 0 ELSE r.total - COALESCE(p.paid, 0) END AS remaining
FROM repairs r
JOIN clients c ON c.id = r.client_id
LEFT JOIN (SELECT repair_id, SUM(amount) AS paid FROM payments
           WHERE voided_at IS NULL GROUP BY repair_id) p ON p.repair_id = r.id;

CREATE VIEW cash_balance_v AS
SELECT s.id, s.opening_amount
       + COALESCE((SELECT SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END)
                   FROM cash_movements m WHERE m.cash_session_id = s.id), 0) AS balance
FROM cash_sessions s;
