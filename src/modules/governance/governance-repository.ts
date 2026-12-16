import type { Pool } from "pg";

export type LawScope = "international" | "national" | "local";

export interface PublishedLaw {
  id: string;
  key: string;
  title: string;
  scope: LawScope;
  countryId: string | null;
  administrativeAreaId: string | null;
  summary: string;
  content: string;
  sanctions: readonly unknown[];
  effectiveAt: Date | null;
  revision: number;
}

/** Source de lecture commune aux futures interfaces Discord, web et mobile. */
export async function listEffectivePublishedLaws(
  pool: Pool,
  input: { countryId?: string; administrativeAreaId?: string } = {}
): Promise<PublishedLaw[]> {
  const sql =
    "SELECT id,law_key,title,scope,country_id,administrative_area_id,summary,content,sanctions,effective_at,revision " +
    "FROM world_laws WHERE status='published' AND (effective_at IS NULL OR effective_at <= NOW()) " +
    "AND (scope='international' " +
    "OR (scope='national' AND $1::uuid IS NOT NULL AND country_id=$1) " +
    "OR (scope='local' AND $1::uuid IS NOT NULL AND country_id=$1 " +
    "AND ($2::uuid IS NULL OR administrative_area_id=$2))) ORDER BY scope,title";
  const result = await pool.query<{
    id: string; law_key: string; title: string; scope: LawScope;
    country_id: string | null; administrative_area_id: string | null;
    summary: string; content: string; sanctions: unknown[]; effective_at: Date | null; revision: number;
  }>(sql, [input.countryId ?? null, input.administrativeAreaId ?? null]);
  return result.rows.map(row => ({
    id: row.id, key: row.law_key, title: row.title, scope: row.scope,
    countryId: row.country_id, administrativeAreaId: row.administrative_area_id,
    summary: row.summary, content: row.content, sanctions: row.sanctions,
    effectiveAt: row.effective_at, revision: row.revision
  }));
}

export interface InstitutionRecord {
  id: string; key: string; name: string; type: string;
  jurisdiction: "international" | "national" | "local";
  countryId: string | null; administrativeAreaId: string | null;
  authorityScope: string; description: string;
  visibility: "public" | "discovery_locked"; revision: number;
}

/** Ne retourne que les institutions approuvées et visibles dans le contexte demandé. */
export async function listApprovedInstitutions(
  pool: Pool,
  input: { countryId?: string; administrativeAreaId?: string; includeSecret?: boolean } = {}
): Promise<InstitutionRecord[]> {
  const sql =
    "SELECT i.id,i.institution_key,i.display_name,i.institution_type,i.jurisdiction," +
    "i.country_id,i.administrative_area_id,i.authority_scope,i.description,i.visibility,i.revision " +
    "FROM world_institutions i LEFT JOIN countries c ON c.id=i.country_id " +
    "WHERE i.editorial_status='approved' AND (i.visibility='public' OR $3::boolean=TRUE) " +
    "AND (c.continent_key IS DISTINCT FROM 'umbrelune' OR $3::boolean=TRUE) " +
    "AND (i.jurisdiction='international' " +
    "OR (i.jurisdiction='national' AND $1::uuid IS NOT NULL AND i.country_id=$1) " +
    "OR (i.jurisdiction='local' AND $1::uuid IS NOT NULL AND i.country_id=$1 " +
    "AND ($2::uuid IS NULL OR i.administrative_area_id=$2))) ORDER BY i.jurisdiction,i.display_name";
  const result = await pool.query<{
    id: string; institution_key: string; display_name: string; institution_type: string;
    jurisdiction: InstitutionRecord["jurisdiction"]; country_id: string | null;
    administrative_area_id: string | null; authority_scope: string; description: string;
    visibility: InstitutionRecord["visibility"]; revision: number;
  }>(sql, [input.countryId ?? null, input.administrativeAreaId ?? null, input.includeSecret === true]);
  return result.rows.map(row => ({
    id: row.id, key: row.institution_key, name: row.display_name, type: row.institution_type,
    jurisdiction: row.jurisdiction, countryId: row.country_id,
    administrativeAreaId: row.administrative_area_id, authorityScope: row.authority_scope,
    description: row.description, visibility: row.visibility, revision: row.revision
  }));
}
