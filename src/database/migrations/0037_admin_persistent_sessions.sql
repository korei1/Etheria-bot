-- Etheria - migration 0037
-- Sessions d'administration persistantes pour les fonctions serverless Vercel.
-- Les jetons bruts ne sont jamais stockés : seul leur SHA-256 est conservé.
BEGIN;
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  username TEXT NOT NULL REFERENCES admin_users(username) ON UPDATE CASCADE ON DELETE CASCADE,
  csrf_token TEXT NOT NULL CHECK (length(csrf_token) >= 32),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX admin_sessions_username_idx ON admin_sessions(username);
CREATE INDEX admin_sessions_expiry_idx ON admin_sessions(expires_at);
ALTER TABLE admin_sessions ENABLE ROW LEVEL SECURITY;
COMMIT;
