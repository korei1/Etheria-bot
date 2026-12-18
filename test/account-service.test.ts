import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { getOrCreateAccount } from "../src/modules/accounts/account-service.js";

class FakeClient {
  statements: string[] = [];
  insertedAccount = false;
  rolledBack = false;

  constructor(
    private readonly capacityValue: number | null | undefined,
    private readonly currentPlayers: number,
    private readonly missingSettingsTable = false
  ) {}

  async query<T = unknown>(sql: string): Promise<{ rows: T[]; rowCount: number }> {
    this.statements.push(sql);
    if (sql === "ROLLBACK") this.rolledBack = true;
    if (sql.includes("FROM account_identities")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM admin_settings")) {
      if (this.missingSettingsTable) {
        throw Object.assign(new Error("relation admin_settings does not exist"), { code: "42P01" });
      }
      return {
        rows: this.capacityValue === undefined ? [] : [{ value: this.capacityValue } as T],
        rowCount: this.capacityValue === undefined ? 0 : 1
      };
    }
    if (sql.includes("COUNT(*)::int AS count FROM accounts")) {
      return { rows: [{ count: this.currentPlayers } as T], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO accounts")) {
      this.insertedAccount = true;
      return { rows: [{ id: "test-account-id" } as T], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  }

  release(): void {}
}

function fakePool(client: FakeClient): Pool {
  return { connect: async () => client } as unknown as Pool;
}

const input = {
  provider: "discord",
  providerUserId: "123456789",
  displayName: "Joueur test"
};

test("refuse une nouvelle inscription lorsque la capacité est atteinte", async () => {
  const client = new FakeClient(2, 2);
  await assert.rejects(
    getOrCreateAccount(fakePool(client), input),
    /capacité maximale de joueurs/
  );
  assert.equal(client.insertedAccount, false);
  assert.equal(client.rolledBack, true);
});

test("autorise une inscription sous la capacité configurée", async () => {
  const client = new FakeClient(3, 2);
  const account = await getOrCreateAccount(fakePool(client), input);
  assert.equal(account.created, true);
  assert.equal(account.accountId, "test-account-id");
  assert.equal(client.insertedAccount, true);
});

test("conserve les inscriptions illimitées sans paramètre de capacité", async () => {
  const client = new FakeClient(undefined, 500);
  const account = await getOrCreateAccount(fakePool(client), input);
  assert.equal(account.created, true);
});

test("conserve les inscriptions illimitées si la table des paramètres n'existe pas", async () => {
  const client = new FakeClient(undefined, 500, true);
  const account = await getOrCreateAccount(fakePool(client), input);
  assert.equal(account.created, true);
});
