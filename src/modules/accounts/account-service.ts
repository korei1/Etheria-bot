import type { Pool, PoolClient } from "pg";

export interface GetOrCreateAccountInput {
  provider: string;
  providerUserId: string;
  displayName: string;
}

export interface EtheriaAccount {
  accountId: string;
  displayName: string;
  created: boolean;
}

/**
 * Retrouve ou crée le compte de jeu rattaché à une identité Discord.
 * Dans Etheria, provider="discord" et providerUserId est le snowflake du membre :
 * tous ses personnages et données de jeu sont rattachés à ce compte unique.
 *
 * Les Teas restent ceux du portefeuille Sweet Tea Economy dans SCNX.
 * Ce service ne crée donc aucun portefeuille TEAS parallèle dans PostgreSQL.
 * La lecture/écriture du solde partagé nécessite le pont d'intégration dédié.
 */
export async function getOrCreateAccount(
  pool: Pool,
  input: GetOrCreateAccountInput
): Promise<EtheriaAccount> {
  const provider = input.provider.trim().toLowerCase();
  const providerUserId = input.providerUserId.trim();
  const displayName = input.displayName.trim();

  if (!provider || !providerUserId || !displayName) {
    throw new Error("Le fournisseur, son identifiant et le nom du joueur sont obligatoires.");
  }

  if (displayName.length > 32) {
    throw new Error("Le nom du joueur ne peut pas dépasser 32 caractères.");
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Sérialise les inscriptions simultanées pour une même identité.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`${provider}:${providerUserId}`]
    );

    const existing = await client.query<{
      account_id: string;
      display_name: string;
    }>(
      `SELECT a.id AS account_id, p.display_name
       FROM account_identities AS i
       JOIN accounts AS a ON a.id = i.account_id
       JOIN player_profiles AS p ON p.account_id = a.id
       WHERE i.provider = $1 AND i.provider_user_id = $2
       LIMIT 1`,
      [provider, providerUserId]
    );

    if (existing.rowCount && existing.rows[0]) {
      const account = existing.rows[0];

      await client.query(
        `UPDATE player_profiles
         SET display_name = $2, updated_at = NOW()
         WHERE account_id = $1 AND display_name IS DISTINCT FROM $2`,
        [account.account_id, displayName]
      );

      await client.query(
        "UPDATE accounts SET last_seen_at = NOW() WHERE id = $1",
        [account.account_id]
      );

      await client.query("COMMIT");

      return {
        accountId: account.account_id,
        displayName,
        created: false
      };
    }

    // La capacité est globale : le verrou transactionnel empêche deux inscriptions
    // simultanées de dépasser la limite configurée.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      ["etheria:player-capacity"]
    );

    let maxPlayers: number | null = null;
    let configuredCapacity: unknown;
    try {
      const capacitySetting = await client.query<{ value: unknown }>(
        "SELECT value FROM admin_settings WHERE namespace='server' AND setting_key='max_players' LIMIT 1"
      );
      configuredCapacity = capacitySetting.rows[0]?.value;
    } catch (error) {
      // Les environnements sans le panneau d'administration restent en capacité illimitée.
      if (!(typeof error === "object" && error !== null && "code" in error &&
          (error as { code: unknown }).code === "42P01")) throw error;
    }
    if (configuredCapacity !== undefined && configuredCapacity !== null) {
      if (typeof configuredCapacity !== "number" ||
          !Number.isSafeInteger(configuredCapacity) ||
          configuredCapacity < 1) {
        throw new Error("Le paramètre server.max_players doit être un entier positif ou null.");
      }
      maxPlayers = configuredCapacity;
    }

    if (maxPlayers !== null) {
      const countResult = await client.query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM accounts"
      );
      const currentPlayers = countResult.rows[0]?.count ?? 0;
      if (currentPlayers >= maxPlayers) {
        throw new Error("Etheria a atteint sa capacité maximale de joueurs. Les inscriptions sont temporairement fermées.");
      }
    }

    const accountResult = await client.query<{ id: string }>(
      "INSERT INTO accounts DEFAULT VALUES RETURNING id"
    );
    const accountId = accountResult.rows[0]?.id;

    if (!accountId) {
      throw new Error("La création du compte Etheria n'a retourné aucun identifiant.");
    }

    await client.query(
      `INSERT INTO account_identities (account_id, provider, provider_user_id)
       VALUES ($1, $2, $3)`,
      [accountId, provider, providerUserId]
    );

    await client.query(
      "INSERT INTO player_profiles (account_id, display_name) VALUES ($1, $2)",
      [accountId, displayName]
    );

    await client.query("COMMIT");

    return { accountId, displayName, created: true };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
