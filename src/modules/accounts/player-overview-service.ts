import type { Pool } from "pg";

export interface PlayerCharacterSummary {
  firstName: string;
  publicPseudonym: string;
  ageYears: number;
  level: number;
  status: "active" | "deceased";
  createdAt: Date;
  diedAt: Date | null;
}

export interface PlayerOverview {
  displayName: string;
  accountStatus: "active" | "suspended" | "closed";
  accountCreatedAt: Date;
  totalCharacters: number;
  deceasedCharacters: number;
  recentCharacters: PlayerCharacterSummary[];
}

interface AccountRow {
  display_name: string;
  account_status: "active" | "suspended" | "closed";
  account_created_at: Date;
  total_characters: number;
  deceased_characters: number;
}

interface CharacterRow {
  first_name: string;
  public_pseudonym: string;
  age_years: number;
  level: number;
  status: "active" | "deceased";
  created_at: Date;
  died_at: Date | null;
}

/** Retourne les informations privées du compte et les dernières générations du joueur. */
export async function getPlayerOverview(
  pool: Pool,
  accountId: string
): Promise<PlayerOverview> {
  const accountResult = await pool.query<AccountRow>(
    `SELECT
       p.display_name,
       a.status AS account_status,
       a.created_at AS account_created_at,
       (SELECT COUNT(*)::integer FROM characters c WHERE c.account_id = a.id) AS total_characters,
       (SELECT COUNT(*)::integer FROM characters c WHERE c.account_id = a.id AND c.status = 'deceased') AS deceased_characters
     FROM accounts a
     JOIN player_profiles p ON p.account_id = a.id
     WHERE a.id = $1
     LIMIT 1`,
    [accountId]
  );

  const account = accountResult.rows[0];
  if (!account) {
    throw new Error("Le compte Etheria est introuvable.");
  }

  const charactersResult = await pool.query<CharacterRow>(
    `SELECT first_name, public_pseudonym, age_years, level, status, created_at, died_at
     FROM characters
     WHERE account_id = $1
     ORDER BY created_at DESC
     LIMIT 5`,
    [accountId]
  );

  return {
    displayName: account.display_name,
    accountStatus: account.account_status,
    accountCreatedAt: account.account_created_at,
    totalCharacters: Number(account.total_characters),
    deceasedCharacters: Number(account.deceased_characters),
    recentCharacters: charactersResult.rows.map((row) => ({
      firstName: row.first_name,
      publicPseudonym: row.public_pseudonym,
      ageYears: row.age_years,
      level: row.level,
      status: row.status,
      createdAt: row.created_at,
      diedAt: row.died_at
    }))
  };
}


/** Retourne une page de l'historique complet des personnages d'un compte. */
export async function getPlayerCharacterHistory(
  pool: Pool,
  accountId: string,
  offset = 0,
  pageSize = 5
): Promise<PlayerCharacterSummary[]> {
  const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
  const safePageSize = Number.isFinite(pageSize)
    ? Math.min(20, Math.max(1, Math.floor(pageSize)))
    : 5;

  const result = await pool.query<CharacterRow>(
    `SELECT first_name, public_pseudonym, age_years, level, status, created_at, died_at
     FROM characters
     WHERE account_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2 OFFSET $3`,
    [accountId, safePageSize, safeOffset]
  );

  return result.rows.map((row) => ({
    firstName: row.first_name,
    publicPseudonym: row.public_pseudonym,
    ageYears: row.age_years,
    level: row.level,
    status: row.status,
    createdAt: row.created_at,
    diedAt: row.died_at
  }));
}
