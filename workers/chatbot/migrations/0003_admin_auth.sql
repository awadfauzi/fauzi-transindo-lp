CREATE TABLE admin_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role = 'owner'),
  password_salt TEXT NOT NULL CHECK (length(password_salt) = 64),
  password_hash TEXT NOT NULL CHECK (length(password_hash) = 64),
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1))
);

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
  account_id TEXT NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_admin_sessions_account ON admin_sessions (account_id);
CREATE INDEX idx_admin_sessions_expiry ON admin_sessions (expires_at);

CREATE TRIGGER revoke_admin_sessions_on_account_change
AFTER UPDATE OF is_enabled, password_salt, password_hash, role ON admin_accounts
WHEN OLD.is_enabled <> NEW.is_enabled OR OLD.password_salt <> NEW.password_salt
  OR OLD.password_hash <> NEW.password_hash OR OLD.role <> NEW.role
BEGIN
  DELETE FROM admin_sessions WHERE account_id = NEW.id;
END;
