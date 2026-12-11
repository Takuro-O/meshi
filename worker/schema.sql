CREATE TABLE IF NOT EXISTS users (
  sub TEXT PRIMARY KEY,
  email TEXT,
  name TEXT,
  data TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nearby_usage (
  sub TEXT NOT NULL,
  month TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sub, month)
);

CREATE TABLE IF NOT EXISTS subscriptions (
  sub TEXT PRIMARY KEY,
  customer_id TEXT,
  subscription_id TEXT,
  status TEXT NOT NULL,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  current_period_end INTEGER,
  last_event_at INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_customer ON subscriptions(customer_id);

CREATE TABLE IF NOT EXISTS slot_purchases (
  session_id TEXT PRIMARY KEY,
  sub TEXT NOT NULL,
  units INTEGER NOT NULL,
  refunded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_slot_purchases_sub ON slot_purchases(sub);

-- 匿名の利用統計（日ごと・イベントごとの回数と、その日に使った端末の数）
CREATE TABLE IF NOT EXISTS event_counts (
  day TEXT NOT NULL,
  name TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name)
);
CREATE TABLE IF NOT EXISTS active_devices (
  day TEXT NOT NULL,
  h TEXT NOT NULL,
  PRIMARY KEY (day, h)
);
