CREATE TABLE IF NOT EXISTS user_credentials (
  user_id TEXT PRIMARY KEY,
  novacal_user_id INTEGER NOT NULL,
  email TEXT,
  full_name TEXT,
  api_key TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS user_credentials_novacal_user_id_idx
  ON user_credentials (novacal_user_id);
