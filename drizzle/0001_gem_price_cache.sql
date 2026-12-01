CREATE TABLE gem_price_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  refresh_after INTEGER NOT NULL,
  checked_at INTEGER,
  prices TEXT
);
