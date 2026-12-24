-- Armstrong's tables. The Worker also creates these on first use if they're missing,
-- so running this by hand is optional.

-- One row per saved document: a workout day (id = YYYY-MM-DD) or "profile" (body weight).
-- rev goes up with every write, so a device can ask for only what changed since it last synced.
CREATE TABLE IF NOT EXISTS docs (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  rev INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS docs_rev ON docs (rev);

-- Wrong passcode tries, per hashed network address and overall, for limiting.
CREATE TABLE IF NOT EXISTS login_fails (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  until INTEGER NOT NULL
);
