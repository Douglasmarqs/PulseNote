"use strict";
// Painel: organização em cinco áreas, Início enxuto, Relatórios e topo que respeita o entalhe.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const pages = read("src/console/pages.js");
const actions = read("src/console/actions.js");
const html = read("src/console.html");
const css = read("src/console-org.css");

const block = (src, start, end) => src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));

test("cinco áreas e toda página pertence a uma delas", () => {
  const areas = [...block(pages, "const AREAS=", "\n").matchAll(/\["([^"]+)","[\w-]+"\]/g)].map((m) => m[1]);
  assert.deepEqual(areas, ["Início", "Pessoas", "Planos", "Cobranças", "Sistema"]);
  const groups = [...block(pages, "const PAGES=[", "}];").matchAll(/\{g:"([^"]+)",id:"(\w+)"/g)];
  assert.ok(groups.length >= 14);
  for (const [, g, id] of groups) assert.ok(areas.includes(g), `${id} está em ${g}`);
  const ids = groups.map((m) => m[2]);
  assert.equal(new Set(ids).size, ids.length, "ids repetidos");
  // A vitrine (escolher quais planos lançar) é a primeira página da área Planos.
  assert.equal(groups.find((m) => m[1] === "Planos")[2], "vitrine");
});

test("Início sem o fluxo de acessos: só números, pendências, planos e saúde", () => {
  const central = block(pages, "V.central=()=>", "/* ============================ RELATÓRIOS");
  for (const gone of ['id="feed"', "drawFeed", 'id="typed"', 'id="cLive"', "data-blk", 'data-act="customize"']) assert.ok(!central.includes(gone), gone);
  assert.doesNotMatch(pages + actions + read("src/console/admin-pages.js"), /function drawFeed|feedItems|PREFS\.blocks\b(?!;)|ACTS\.sheet|customize:/);
  assert.match(central, /kpiLink/);
  assert.match(central, /homePlans\(\)/);
  assert.match(central, /homeHealth\(\)/);
  assert.match(pages, /data-act="vt-toggle"/, "liga e desliga planos da vitrine direto do Início");
  assert.match(read("src/console/vitrine.js"), /if\(S\.route==="vitrine"\|\|S\.route==="central"\)refresh\(\)/);
});

test("Relatórios guarda os gráficos e o CSV funciona", () => {
  assert.match(pages, /V\.relatorios=\(\)=>/);
  assert.match(pages, /V\.relatorios\.after=/);
  assert.match(pages, /data-act="report"/);
  assert.match(actions, /ACTS\.report=\(\)=>\{/);
  assert.match(actions, /csvDownload\(`relatorio-\$\{spToday\(\)\}\.csv`/);
  // Sem histórico real, nada de gráfico vazio: mostra o aviso compacto.
  assert.match(pages, /hasLine=!!ser&&ser\.values\.some\(v=>v>0\)/);
});

test("fila do Início mostra os primeiros itens e abre o resto em Ver todos", () => {
  const n = +pages.match(/const TASKS_FIRST=(\d+)/)[1];
  assert.match(css, new RegExp(`#tasks:not\\(\\.all\\)>\\.task:nth-child\\(n\\+${n + 1}\\)\\{display:none\\}`));
  assert.match(actions, /ACTS\["tasks-all"\]=/);
});

test("topo desconta o entalhe do iPhone e a barra de baixo fica presa na borda", () => {
  assert.match(html, /<link rel="stylesheet" href="\/src\/console-vitrine\.css\?v=1">\n<link rel="stylesheet" href="\/src\/console-org\.css\?v=1">\n<\/head>/);
  assert.match(css, /:root\{--sat:env\(safe-area-inset-top,0px\)/);
  // Margem e posição presa iguais: a barra não desce por cima do título.
  assert.match(css, /\.top\{margin-top:calc\(12px \+ var\(--sat\)\);top:calc\(12px \+ var\(--sat\)\)\}/);
  assert.match(css, /\.top\{margin-top:calc\(8px \+ var\(--sat\)\);top:calc\(8px \+ var\(--sat\)\)\}/);
  assert.match(css, /\.tabbar\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\);left:0;right:0;bottom:0;/);
  assert.doesNotMatch(html, /id="dateBtn"|id="sheet"/);
});
