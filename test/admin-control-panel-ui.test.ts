import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { test } from "node:test";

const html = readFileSync("admin/public/index.html", "utf8");
const app = readFileSync("admin/public/app.js", "utf8");

test("le script du panneau est syntaxiquement valide", () => {
  assert.doesNotThrow(() => new Script(app));
});

test("tous les identifiants DOM statiques utilisés par le script existent", () => {
  const ids = [...app.matchAll(/getElementById\(["']([^"']+)["']\)/g)].map(match => match[1]);
  const missing = [...new Set(ids)].filter(id => !html.includes("id=\"" + id + "\"") && !html.includes("id=\x27" + id + "\x27"));
  assert.deepEqual(missing, []);
});

test("les espaces privés de gestion sont présents", () => {
  for (const id of ["page-world", "page-companions", "page-settings", "world-clock-form", "world-clock-speed", "world-clock-paused", "law-form", "institution-form", "species-form", "admin-user-form", "admin-reset-form", "setting-form"]) {
    assert.ok(html.includes('id="' + id + '"') || html.includes('id=' + String.fromCharCode(39) + id + String.fromCharCode(39)));
  }
});

test("les identifiants HTML sont uniques", () => {
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual([...new Set(duplicates)], []);
});
