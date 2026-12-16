import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync("src/database/migrations/0036_admin_control_plane.sql", "utf8");

test("la migration du panneau crée les registres d'administration attendus", () => {
  for (const table of ["admin_users", "admin_settings", "world_laws", "world_institutions", "admin_audit_log"]) {
    assert.match(migration, new RegExp("CREATE TABLE " + table + "\\b"));
  }
});

test("les tables d'administration activent RLS", () => {
  for (const table of ["admin_users", "admin_settings", "world_laws", "world_institutions", "admin_audit_log"]) {
    assert.match(migration, new RegExp("ALTER TABLE " + table + " ENABLE ROW LEVEL SECURITY"));
  }
});

test("la migration est transactionnelle et ne contient aucune suppression destructive", () => {
  assert.match(migration, /\bBEGIN;/);
  assert.match(migration, /COMMIT;\s*$/);
  assert.doesNotMatch(migration, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(migration, /\bTRUNCATE\b/i);
  assert.doesNotMatch(migration, /\bDELETE\s+FROM\b/i);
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

test("la migration SQL est syntaxiquement équilibrée et se termine au COMMIT", () => {
  let depth = 0;
  let state: "normal" | "single" | "double" | "line" | "block" = "normal";
  for (let i = 0; i < migration.length; i += 1) {
    const char = migration[i];
    const next = migration[i + 1];
    if (state === "line") { if (char === "\\n") state = "normal"; continue; }
    if (state === "block") { if (char === "*" && next === "/") { state = "normal"; i += 1; } continue; }
    if (state === "single") { if (char === "'" && next === "'") { i += 1; continue; } if (char === "'") state = "normal"; continue; }
    if (state === "double") { if (char === '"' && next === '"') { i += 1; continue; } if (char === '"') state = "normal"; continue; }
    if (char === "-" && next === "-") { state = "line"; i += 1; continue; }
    if (char === "/" && next === "*") { state = "block"; i += 1; continue; }
    if (char === "'") { state = "single"; continue; }
    if (char === '"') { state = "double"; continue; }
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    assert.ok(depth >= 0, "parenthèse fermante sans ouverture");
  }
  assert.equal(depth, 0, "parenthèses non équilibrées");
  assert.notEqual(state, "single");
  assert.notEqual(state, "double");
  assert.notEqual(state, "block");
  assert.match(migration, /COMMIT;\\s*$/);
  assert.doesNotMatch(migration, /\\),\\s*display_name/);
});

test("le journal d'audit est protégé contre la modification et la suppression", () => {
  assert.match(migration, /CREATE FUNCTION prevent_admin_audit_mutation/);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON admin_audit_log/);
});
