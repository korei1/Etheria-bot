import type { Pool } from "pg";

export interface StoredGameSetting<T = unknown> {
  namespace: string;
  key: string;
  value: T;
  revision: number;
  updatedAt: Date;
}

/** Lecture d'un paramètre centralisé avec valeur de secours avant migration 0036. */
export async function getGameSetting<T>(pool: Pool, namespace: string, key: string, fallback: T): Promise<T> {
  try {
    const result = await pool.query<{ value: T }>(
      "SELECT value FROM admin_settings WHERE namespace=$1 AND setting_key=$2",
      [namespace, key]
    );
    return result.rows[0]?.value ?? fallback;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error &&
        (error as { code: unknown }).code === "42P01") return fallback;
    throw error;
  }
}

export async function listGameSettings(pool: Pool, namespace: string): Promise<StoredGameSetting[]> {
  try {
    const result = await pool.query<{
      namespace: string; setting_key: string; value: unknown; revision: number; updated_at: Date;
    }>(
      "SELECT namespace,setting_key,value,revision,updated_at FROM admin_settings WHERE namespace=$1 ORDER BY setting_key",
      [namespace]
    );
    return result.rows.map(row => ({
      namespace: row.namespace, key: row.setting_key, value: row.value,
      revision: row.revision, updatedAt: row.updated_at
    }));
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error &&
        (error as { code: unknown }).code === "42P01") return [];
    throw error;
  }
}
