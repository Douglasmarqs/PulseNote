const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("cartão Hoje fica no topo do Início, antes dos KPIs", () => {
  const html = read("src/index.html");
  const hoje = html.indexOf('<section class="bd-card bd-hoje" id="bdHoje"');
  assert.ok(hoje > 0);
  assert.ok(hoje < html.indexOf('<div class="bd-kpis" id="bdKpis">'));
  assert.match(html, /<div class="bd-hoje-tiles" id="bdHojeTiles"><\/div>/);
});

test("cartão Hoje: três blocos, navegação, odômetro e animação só no 1º render do dia", () => {
  const app = appSource();
  assert.match(app, /const tiles = \[bdHojeSpendTile\(\), bdHojeAgendaTile\(snapshot\), bdHojeBillTile\(upcoming\)\];/);
  assert.match(app, /renderBdHoje\(\);\n  bindBdHoje\(\);\n\}/);
  assert.match(app, /const animKey = `\$\{todayIso\}:\$\{activeWorkspaceId\}`;/);
  assert.match(app, /if \(tilesEl\.dataset\.html !== html\)/);
  assert.match(app, /renderBdHoje\.animTimer = setTimeout\(\(\) => host\.classList\.remove\("is-anim"\), 1200\);/);
  assert.match(app, /setFinBoardTab\("controle"\);/);
  assert.match(read("src/web-motion.js"), /\.bd-hoje-money";/);
  // Pulsinho começa na altura do primeiro cartão de resumo.
  assert.match(read("src/web-motion.js"), /dash\.querySelector\("\.bd-hoje:not\(\[hidden\]\)"\) \|\| dashKpis/);
});

test("número na bolinha do ícone usa a Badging API com segurança", () => {
  const app = appSource();
  assert.match(app, /function updateAppBadge\(count\)/);
  assert.match(app, /typeof navigator\.setAppBadge === "function"\) navigator\.setAppBadge\(value\)\.catch\(\(\) => \{\}\)/);
  assert.match(app, /navigator\.clearAppBadge\(\)\.catch\(\(\) => \{\}\)/);
  assert.match(app, /if \(value === bdHojeBadge\) return;/);
});

test("atalhos ao segurar o ícone apontam para ações tratadas pelo app", () => {
  const manifest = JSON.parse(read("src/manifest.json"));
  const actions = manifest.shortcuts.map((s) => new URL(s.url, "https://x").searchParams.get("action"));
  assert.deepEqual(actions, ["new-expense", "new-task", "chat", "new-note"]);
  const app = appSource();
  for (const action of actions) assert.ok(app.includes(`action === "${action}"`), action);
  assert.ok(manifest.shortcuts.every((s) => s.name && s.short_name && s.icons?.length));
});
