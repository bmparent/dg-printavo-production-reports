CREATE TABLE IF NOT EXISTS schedule_items (
  invoice_id TEXT PRIMARY KEY,
  visual_id TEXT,
  department TEXT NOT NULL DEFAULT 'Needs Review',
  department_source TEXT,
  production_due TEXT,
  production_due_iso TEXT,
  customer_due TEXT,
  customer_name TEXT,
  contact_name TEXT,
  job_name TEXT,
  status_name TEXT,
  status_type TEXT,
  quantity INTEGER,
  tags TEXT,
  owner_name TEXT,
  owner_email TEXT,
  invoice_url TEXT,
  workorder_url TEXT,
  production_note TEXT,
  raw_updated_at TEXT,
  pulled_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  is_completed INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_schedule_due ON schedule_items(production_due);
CREATE INDEX IF NOT EXISTS idx_schedule_department ON schedule_items(department);
CREATE INDEX IF NOT EXISTS idx_schedule_status ON schedule_items(status_name);

CREATE TABLE IF NOT EXISTS refresh_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  invoice_count INTEGER NOT NULL DEFAULT 0,
  page_count INTEGER NOT NULL DEFAULT 0,
  fetched_complete INTEGER NOT NULL DEFAULT 0,
  date_from TEXT,
  date_to TEXT,
  message TEXT
);

CREATE TABLE IF NOT EXISTS department_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  department TEXT NOT NULL,
  match_text TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(department, match_text)
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

INSERT OR IGNORE INTO department_rules (department, match_text, priority, active) VALUES
  ('Embroidery', 'embroidery', 1, 1),
  ('Embroidery', 'embroider', 2, 1),
  ('Screen Print', 'screen print', 10, 1),
  ('Screen Print', 'screenprint', 11, 1),
  ('Screen Print', 'screen printing', 12, 1),
  ('Digital', 'digital', 20, 1),
  ('Digital', 'dtf', 21, 1),
  ('Digital', 'dtg', 22, 1),
  ('Digital', 'wide format', 23, 1),
  ('Receiving', 'receiving', 30, 1),
  ('Receiving', 'goods', 31, 1),
  ('Finishing', 'finishing', 40, 1),
  ('Finishing', 'folding', 41, 1),
  ('Finishing', 'bagging', 42, 1),
  ('Finishing', 'qc', 43, 1),
  ('Shipping', 'shipping', 50, 1),
  ('Shipping', 'ship', 51, 1),
  ('Delivery', 'delivery', 60, 1),
  ('Delivery', 'route', 61, 1),
  ('Needs Review', 'unmatched', 99, 0);
