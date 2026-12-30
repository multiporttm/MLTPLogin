-- Shares the Multiport Games database. "users" already exists there and is never altered;
-- it is declared here (same shape as the games site) so that local development works.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  google_id TEXT UNIQUE,
  created_at INTEGER NOT NULL   -- milliseconds, as the games site writes it
);
-- Everything below belongs to this sign-in service.
CREATE TABLE IF NOT EXISTS login_links (
  hash TEXT PRIMARY KEY,        -- of the token in the emailed link
  kind TEXT NOT NULL,           -- 'signin' or 'signup'
  user_id INTEGER,              -- signin
  email TEXT,                   -- signup
  username TEXT,                -- signup
  password_hash TEXT,           -- signup
  next TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_sessions (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_clients (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  secret_hash TEXT,          -- NULL for public clients (PKCE only)
  redirect_uris TEXT NOT NULL -- newline separated, matched exactly
);
CREATE TABLE IF NOT EXISTS login_grants (
  user_id INTEGER NOT NULL,
  client_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  PRIMARY KEY (user_id, client_id)
);
CREATE TABLE IF NOT EXISTS login_codes (
  hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  challenge TEXT,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_tokens (
  hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,         -- 'access' or 'refresh'
  client_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
