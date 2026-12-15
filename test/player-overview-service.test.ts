import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { getPlayerOverview } from "../src/modules/accounts/player-overview-service.js";

test("le profil regroupe le compte et les dernières générations", async () => {
  const accountCreatedAt = new Date("2026-12-01T10:00:00.000Z");
  const diedAt = new Date("2026-12-10T10:00:00.000Z");
  const fakePool = {
    query: async (sql: string) => {
      if (sql.includes("FROM accounts a")) {
        return {
          rows: [{
            display_name: "Orion",
            account_status: "active",
            account_created_at: accountCreatedAt,
            total_characters: 2,
            deceased_characters: 1
          }]
        };
      }
      return {
        rows: [{
          first_name: "Ari",
          public_pseudonym: "Ariane",
          age_years: 18,
          level: 4,
          status: "deceased",
          created_at: accountCreatedAt,
          died_at: diedAt
        }]
      };
    }
  } as unknown as Pool;

  const overview = await getPlayerOverview(fakePool, "account-id");

  assert.equal(overview.displayName, "Orion");
  assert.equal(overview.totalCharacters, 2);
  assert.equal(overview.deceasedCharacters, 1);
  assert.equal(overview.recentCharacters[0]?.publicPseudonym, "Ariane");
  assert.equal(overview.recentCharacters[0]?.diedAt, diedAt);
});

test("le profil signale un compte absent", async () => {
  const fakePool = {
    query: async () => ({ rows: [] })
  } as unknown as Pool;

  await assert.rejects(
    getPlayerOverview(fakePool, "missing-account"),
    /compte Etheria est introuvable/
  );
});
