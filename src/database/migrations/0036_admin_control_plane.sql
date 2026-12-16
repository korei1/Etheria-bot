-- Etheria - migration 0036
-- Administration privée : comptes, configuration éditoriale, lois et audit.
-- Migration à appliquer uniquement après sauvegarde restaurable et revue explicite.

BEGIN;

ALTER TABLE countries ADD COLUMN admin_revision INTEGER NOT NULL DEFAULT 1 CHECK (admin_revision > 0);

CREATE TABLE admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,32}$'),
  role TEXT NOT NULL CHECK (role IN ('owner', 'developer')),
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

CREATE INDEX admin_users_active_role_idx ON admin_users(role) WHERE is_active = TRUE;

CREATE TABLE admin_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  namespace TEXT NOT NULL CHECK (namespace ~ '^[a-z][a-z0-9_-]{1,39}$'),
  setting_key TEXT NOT NULL CHECK (setting_key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  value JSONB NOT NULL,
  description TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(namespace, setting_key)
);

CREATE INDEX admin_settings_namespace_idx ON admin_settings(namespace, setting_key);

CREATE TABLE world_laws (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  law_key TEXT NOT NULL UNIQUE CHECK (law_key ~ '^[a-z][a-z0-9_-]{1,79}$'),
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 160),
  scope TEXT NOT NULL CHECK (scope IN ('international', 'national', 'local')),
  country_id UUID REFERENCES countries(id) ON DELETE RESTRICT,
  administrative_area_id UUID,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  summary TEXT NOT NULL DEFAULT '' CHECK (length(summary) <= 500),
  content TEXT NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 20000),
  sanctions JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sanctions) = 'array'),
  effective_at TIMESTAMPTZ,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT world_law_scope_consistency CHECK (
    (scope = 'international' AND country_id IS NULL AND administrative_area_id IS NULL)
    OR (scope = 'national' AND country_id IS NOT NULL AND administrative_area_id IS NULL)
    OR (scope = 'local' AND country_id IS NOT NULL AND administrative_area_id IS NOT NULL)
  ),
  CONSTRAINT world_law_area_same_country_fk
    FOREIGN KEY (administrative_area_id, country_id)
    REFERENCES world_administrative_areas(id, country_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX world_laws_status_scope_idx ON world_laws(status, scope, updated_at DESC);
CREATE INDEX world_laws_country_idx ON world_laws(country_id) WHERE country_id IS NOT NULL;


CREATE TABLE world_institutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_key TEXT NOT NULL UNIQUE CHECK (institution_key ~ '^[a-z][a-z0-9_-]{1,79}
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_username TEXT NOT NULL,
  action TEXT NOT NULL CHECK (length(btrim(action)) > 0),
  resource_type TEXT NOT NULL CHECK (length(btrim(resource_type)) > 0),
  resource_id TEXT,
  before_data JSONB,
  after_data JSONB,
  request_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX admin_audit_created_idx ON admin_audit_log(created_at DESC);
CREATE INDEX admin_audit_resource_idx ON admin_audit_log(resource_type, resource_id, created_at DESC);

ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_laws ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;

COMMIT;
),
  display_name TEXT NOT NULL CHECK (length(btrim(display_name)) BETWEEN 2 AND 160),
  institution_type TEXT NOT NULL CHECK (institution_type IN (
    'government','local_administration','court','mediation','guard','border_authority',
    'rescue','maritime_authority','scientific','guild','council','other'
  )),
  jurisdiction TEXT NOT NULL CHECK (jurisdiction IN ('international','national','local')),
  country_id UUID REFERENCES countries(id) ON DELETE RESTRICT,
  administrative_area_id UUID,
  authority_scope TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','discovery_locked')),
  editorial_status TEXT NOT NULL DEFAULT 'draft' CHECK (editorial_status IN ('draft','approved','retired')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT institution_jurisdiction_consistency CHECK (
    (jurisdiction='international' AND country_id IS NULL AND administrative_area_id IS NULL)
    OR (jurisdiction='national' AND country_id IS NOT NULL AND administrative_area_id IS NULL)
    OR (jurisdiction='local' AND country_id IS NOT NULL AND administrative_area_id IS NOT NULL)
  ),
  CONSTRAINT institution_area_same_country_fk
    FOREIGN KEY (administrative_area_id,country_id)
    REFERENCES world_administrative_areas(id,country_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX world_institutions_jurisdiction_idx ON world_institutions(jurisdiction,institution_type,editorial_status);
CREATE INDEX world_institutions_country_idx ON world_institutions(country_id) WHERE country_id IS NOT NULL;


CREATE FUNCTION enforce_institution_secret_visibility()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $institution_visibility$
BEGIN
  IF NEW.visibility = 'public' AND EXISTS (
    SELECT 1 FROM countries c
    WHERE c.id = NEW.country_id AND c.continent_key = 'umbrelune'
  ) THEN
    RAISE EXCEPTION 'Une institution d''Umbrelune ne peut pas être publique';
  END IF;
  RETURN NEW;
END;
$institution_visibility$;

CREATE TRIGGER world_institutions_secret_visibility
  BEFORE INSERT OR UPDATE OF country_id, visibility
  ON world_institutions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_institution_secret_visibility();

CREATE TABLE admin_audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_username TEXT NOT NULL,
  action TEXT NOT NULL CHECK (length(btrim(action)) > 0),
  resource_type TEXT NOT NULL CHECK (length(btrim(resource_type)) > 0),
  resource_id TEXT,
  before_data JSONB,
  after_data JSONB,
  request_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX admin_audit_created_idx ON admin_audit_log(created_at DESC);
CREATE INDEX admin_audit_resource_idx ON admin_audit_log(resource_type, resource_id, created_at DESC);

ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_laws ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;

COMMIT;
