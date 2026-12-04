const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("Início sem o cartão Hoje: a tela começa pelos KPIs", () => {
  const html = read("src/index.html");
  const app = appSource();
  assert.doesNotMatch(html, /bd-hoje|bdHoje/);
  assert.doesNotMatch(app, /bdHoje|renderBdHoje|bd-hoje/);
  assert.doesNotMatch(read("src/boards.css"), /bd-hoje/);
  assert.doesNotMatch(read("src/web-motion.js"), /bd-hoje/);
  assert.match(app, /refreshAppBadge\(\);\n\}/);
});

test("número na bolinha do ícone usa a Badging API com segurança", () => {
  const app = appSource();
  assert.match(app, /function updateAppBadge\(count\)/);
  assert.match(app, /typeof navigator\.setAppBadge === "function"\) navigator\.setAppBadge\(value\)\.catch\(\(\) => \{\}\)/);
  assert.match(app, /navigator\.clearAppBadge\(\)\.catch\(\(\) => \{\}\)/);
  assert.match(app, /if \(value === appBadgeCount\) return;/);
});

test("atalhos ao segurar o ícone apontam para ações tratadas pelo app", () => {
  const manifest = JSON.parse(read("src/manifest.json"));
  const actions = manifest.shortcuts.map((s) => new URL(s.url, "https://x").searchParams.get("action"));
  assert.deepEqual(actions, ["new-expense", "new-task", "chat", "new-note"]);
  const app = appSource();
  for (const action of actions) assert.ok(app.includes(`action === "${action}"`), action);
  assert.ok(manifest.shortcuts.every((s) => s.name && s.short_name && s.icons?.length));
});
