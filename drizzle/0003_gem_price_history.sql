CREATE TABLE IF NOT EXISTS gem_price_history (
  minute INTEGER PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  quotes TEXT NOT NULL
);
