-- Etheria - migration 0038
-- Rôles d'équipe et permissions personnalisables par compte.
BEGIN;

ALTER TABLE admin_users
  DROP CONSTRAINT IF EXISTS admin_users_role_check;

ALTER TABLE admin_users
  ADD CONSTRAINT admin_users_role_check
  CHECK (role IN (
    'owner',
    'administrator',
    'technical_developer',
    'gameplay_developer',
    'world_developer',
    'content_developer',
    'observer'
  ));

ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS permission_overrides JSONB NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(permission_overrides) = 'object');

COMMENT ON COLUMN admin_users.permission_overrides IS
  'Permissions explicites par domaine (true/false). Les rôles fournissent les droits par défaut ; owner conserve tous les droits.';

COMMIT;
