import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccessChatChannel,
  canWriteChatChannel,
  hasPermission,
  type Role
} from "../src/admin/permissions.js";

const roles: Role[] = [
  "owner",
  "administrator",
  "technical_developer",
  "gameplay_developer",
  "world_developer",
  "content_developer",
  "observer"
];

test("les permissions par défaut correspondent aux responsabilités de chaque rôle", () => {
  const expected: Record<Role, string[]> = {
    owner: ["dashboard", "players", "technical", "gameplay", "world", "content", "settings", "audit"],
    administrator: ["dashboard", "players", "technical", "gameplay", "world", "content", "settings", "audit"],
    technical_developer: ["dashboard", "technical"],
    gameplay_developer: ["dashboard", "players", "gameplay"],
    world_developer: ["dashboard", "world"],
    content_developer: ["dashboard", "content", "gameplay"],
    observer: ["dashboard", "players", "audit"]
  };

  for (const role of roles) {
    for (const permission of ["dashboard", "players", "technical", "gameplay", "world", "content", "settings", "audit"]) {
      assert.equal(hasPermission({ role, permissions: {} }, permission), expected[role].includes(permission), `${role} / ${permission}`);
    }
  }
});

test("les dérogations explicites remplacent les permissions du rôle, sauf le propriétaire qui garde tout", () => {
  assert.equal(hasPermission({ role: "technical_developer", permissions: { world: true } }, "world"), true);
  assert.equal(hasPermission({ role: "administrator", permissions: { settings: false } }, "settings"), false);
  assert.equal(hasPermission({ role: "owner", permissions: { settings: false } }, "settings"), true);
});

test("chaque catégorie accède à son salon, tandis que propriétaire et administrateur accèdent à tous", () => {
  const channels: Record<string, Role[]> = {
    general: roles,
    technical: ["owner", "administrator", "technical_developer"],
    gameplay: ["owner", "administrator", "gameplay_developer"],
    world: ["owner", "administrator", "world_developer"],
    content: ["owner", "administrator", "content_developer"]
  };

  for (const [channel, allowedRoles] of Object.entries(channels)) {
    for (const role of roles) {
      assert.equal(canAccessChatChannel(role, channel), allowedRoles.includes(role), `${role} / #${channel}`);
    }
  }
  assert.equal(canAccessChatChannel("owner", "unknown"), false);
});

test("l'observateur peut lire le salon général mais ne peut écrire dans aucun salon", () => {
  assert.equal(canAccessChatChannel("observer", "general"), true);
  assert.equal(canWriteChatChannel("observer", "general"), false);
  for (const channel of ["technical", "gameplay", "world", "content"]) {
    assert.equal(canAccessChatChannel("observer", channel), false);
    assert.equal(canWriteChatChannel("observer", channel), false);
  }
});

test("les développeurs écrivent uniquement dans leur salon et propriétaire/administrateur dans tous", () => {
  const channels: Record<string, Role> = {
    technical: "technical_developer",
    gameplay: "gameplay_developer",
    world: "world_developer",
    content: "content_developer"
  };

  for (const [channel, role] of Object.entries(channels)) {
    assert.equal(canWriteChatChannel(role, channel), true);
    for (const otherRole of roles.filter((candidate) => candidate !== role && candidate !== "owner" && candidate !== "administrator")) {
      assert.equal(canWriteChatChannel(otherRole, channel), false, `${otherRole} / #${channel}`);
    }
    assert.equal(canWriteChatChannel("owner", channel), true);
    assert.equal(canWriteChatChannel("administrator", channel), true);
  }
});
