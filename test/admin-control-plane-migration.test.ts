import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync("src/database/migrations/0036_admin_control_plane.sql", "utf8");

test("la migration du panneau crée les registres d'administration attendus", () => {
  for (const table of ["admin_users", "admin_settings", "world_laws", "world_institutions", "admin_audit_log"]) {
    assert.match(migration, new RegExp("CREATE TABLE " + table + "\\\\b"));
  }
});

test("les tables d'administration activent RLS", () => {
  for (const table of ["admin_users", "admin_settings", "world_laws", "world_institutions", "admin_audit_log"]) {
    assert.match(migration, new RegExp("ALTER TABLE " + table + " ENABLE ROW LEVEL SECURITY"));
  }
});

test("la migration est transactionnelle et ne contient aucune suppression destructive", () => {
  assert.match(migration, /^BEGIN;/);
  assert.match(migration, /COMMIT;\\s*$/);
  assert.doesNotMatch(migration, /\\bDROP\\s+TABLE\\b/i);
  assert.doesNotMatch(migration, /\\bTRUNCATE\\b/i);
  assert.doesNotMatch(migration, /\\bDELETE\\s+FROM\\b/i);
});

test("les lois distinguent les portées et leurs rattachements territoriaux", () => {
  assert.match(migration, /scope IN \('international', 'national', 'local'\)/);
  assert.match(migration, /world_law_scope_consistency/);
  assert.match(migration, /world_law_area_same_country_fk/);
});

test("les institutions d'Umbrelune ne peuvent pas être publiques", () => {
  assert.match(migration, /enforce_institution_secret_visibility/);
  assert.match(migration, /Une institution d''Umbrelune ne peut pas être publique/);
});
