import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import test from "node:test";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("la migration 0036 crée les tables, applique les contraintes et protège le journal", {
  skip: !databaseUrl
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  const schema = "etheria_admin_" + randomUUID().replaceAll("-", "");
  try {
    await client.query("CREATE SCHEMA " + '"' + schema + '"');
    await client.query("SET search_path TO " + '"' + schema + '"');
    await client.query(
      "CREATE TABLE countries (" +
      "id UUID PRIMARY KEY DEFAULT gen_random_uuid(), slug TEXT NOT NULL UNIQUE, " +
      "continent_key TEXT NOT NULL, continent_name TEXT NOT NULL, display_name TEXT, " +
      "capital_name TEXT, is_secret BOOLEAN NOT NULL DEFAULT FALSE, " +
      "is_origin_available BOOLEAN NOT NULL DEFAULT TRUE); " +
      "CREATE TABLE world_administrative_areas (" +
      "id UUID PRIMARY KEY DEFAULT gen_random_uuid(), " +
      "country_id UUID NOT NULL REFERENCES countries(id), display_name TEXT NOT NULL, " +
      "area_type TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'public', " +
      "editorial_status TEXT NOT NULL DEFAULT 'approved', UNIQUE (id, country_id));"
    );
    const countries = await client.query<{ id: string }>(
      "INSERT INTO countries(slug,continent_key,continent_name,display_name,is_secret) " +
      "VALUES ('test_public','sylvaria','Sylvaria','Pays de test',FALSE), " +
      "('test_secret','umbrelune','Umbrelune',NULL,TRUE) RETURNING id"
    );
    const publicCountry = countries.rows[0]!.id;
    const secretCountry = countries.rows[1]!.id;
    const areas = await client.query<{ id: string; country_id: string }>(
      "INSERT INTO world_administrative_areas(country_id,display_name,area_type) " +
      "VALUES ($1,'Territoire de test','region'),($2,'Territoire secret','region') " +
      "RETURNING id,country_id",
      [publicCountry,secretCountry]
    );
    const publicArea = areas.rows.find(row => row.country_id === publicCountry)!.id;
    const secretArea = areas.rows.find(row => row.country_id === secretCountry)!.id;

    const migration = await readFile(
      new URL("../src/database/migrations/0036_admin_control_plane.sql", import.meta.url),
      "utf8"
    );
    await client.query(migration);

    const rls = await client.query<{ relname: string; relrowsecurity: boolean }>(
      "SELECT relname,relrowsecurity FROM pg_class " +
      "WHERE relnamespace = current_schema()::regnamespace " +
      "AND relname = ANY($1::text[]) ORDER BY relname",
      [["admin_users","admin_settings","world_laws","world_institutions","admin_audit_log"]]
    );
    assert.equal(rls.rows.length, 5);
    assert.ok(rls.rows.every(row => row.relrowsecurity));

    await client.query(
      "INSERT INTO world_laws(law_key,title,scope,status,content,created_by,updated_by) " +
      "VALUES ('international_test','Loi internationale','international','draft','Texte de test','owner','owner')"
    );
    await client.query(
      "INSERT INTO world_laws(law_key,title,scope,country_id,status,content,created_by,updated_by) " +
      "VALUES ('national_test','Loi nationale','national',$1,'draft','Texte de test','owner','owner')",
      [publicCountry]
    );
    await client.query(
      "INSERT INTO world_laws(law_key,title,scope,country_id,administrative_area_id,status,content,created_by,updated_by) " +
      "VALUES ('local_test','Loi locale','local',$1,$2,'draft','Texte de test','owner','owner')",
      [publicCountry,publicArea]
    );
    await assert.rejects(
      client.query(
        "INSERT INTO world_laws(law_key,title,scope,country_id,administrative_area_id,status,content,created_by,updated_by) " +
        "VALUES ('wrong_area_test','Mauvais territoire','local',$1,$2,'draft','Texte de test','owner','owner')",
        [publicCountry,secretArea]
      )
    );

    await assert.rejects(
      client.query(
        "INSERT INTO world_institutions(institution_key,display_name,institution_type,jurisdiction,country_id,visibility,editorial_status,created_by,updated_by) " +
        "VALUES ('secret_public','Institution secrète','council','national',$1,'public','approved','owner','owner')",
        [secretCountry]
      ),
      /ne peut pas être publique/
    );
    await client.query(
      "INSERT INTO world_institutions(institution_key,display_name,institution_type,jurisdiction,country_id,visibility,editorial_status,created_by,updated_by) " +
      "VALUES ('secret_hidden','Institution secrète','council','national',$1,'discovery_locked','approved','owner','owner')",
      [secretCountry]
    );

    const audit = await client.query<{ id: string }>(
      "INSERT INTO admin_audit_log(actor_username,action,resource_type,resource_id) " +
      "VALUES ('owner','create','test','1') RETURNING id"
    );
    await assert.rejects(
      client.query("UPDATE admin_audit_log SET action='tampered' WHERE id=$1",[audit.rows[0]!.id]),
      /immuable/
    );
    await assert.rejects(
      client.query("DELETE FROM admin_audit_log WHERE id=$1",[audit.rows[0]!.id]),
      /immuable/
    );

    const countryRevision = await client.query<{ admin_revision: number }>(
      "SELECT admin_revision FROM countries WHERE id=$1",[publicCountry]
    );
    assert.equal(countryRevision.rows[0]?.admin_revision,1);
  } finally {
    await client.query("RESET search_path").catch(() => undefined);
    await client.query("DROP SCHEMA IF EXISTS " + '"' + schema + '" CASCADE').catch(() => undefined);
    client.release();
    await pool.end();
  }
});
