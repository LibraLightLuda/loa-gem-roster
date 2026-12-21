CREATE TABLE IF NOT EXISTS profile_cache (
  name TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'ready', 'error')),
  profile TEXT
);
CREATE INDEX IF NOT EXISTS profile_cache_expiration ON profile_cache(expires_at);
