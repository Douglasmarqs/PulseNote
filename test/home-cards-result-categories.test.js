"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const app = read("src/app.js");
const boards = read("src/boards.css");

test("Resultado do mês: barra 'para onde foi a renda' com legenda e blocos", () => {
  for (const id of ["bdResSub", "bdResMeter", "bdResLegend", "bdResInNote", "bdResOutNote"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /class="bd-res-tile is-in"/);
  assert.match(html, /class="bd-res-tile is-out"/);
  assert.doesNotMatch(html, /bdResMeterSpent|class="bd-res-rows"/, "a barra única antiga saiu");
  // quatro estados, cada um com texto (nunca só cor)
  assert.match(app, /const state = empty \? "empty" : negative \? \(receitas > 0 \? "over" : "noincome"\) : "ok";/);
  assert.match(app, /name: "Acima da renda"/);
  assert.match(app, /name: "Sem receita para cobrir"/);
  assert.match(app, /Nenhuma receita lançada neste mês ainda\./);
  // acima da renda tem textura além do vermelho
  assert.match(boards, /\.bd-res-seg\.is-excess, \.bd-res-legend \.is-excess i \{\s*background: repeating-linear-gradient\(135deg/);
  // 2px entre os segmentos
  assert.match(boards, /\.bd-res-meter \{\s*display: flex; gap: 2px;/);
});

test("Gastos por categoria: resumo ao lado da rosca e comparação com o mês passado", () => {
  assert.match(html, /<h3>Gastos por categoria<\/h3><span class="bd-cats-period" id="bdCatsPeriod" hidden><\/span>/);
  assert.match(app, /function renderBoardsCategories\(monthEntries, prevEntries = \[\]\)/);
  assert.match(app, /renderBoardsCategories\(monthEntries, entries\.filter\(\(f\) => f\.date\.startsWith\(prevMonthKey\) && f\.date <= prevCutoff\)\)/, "mês passado só até o mesmo dia");
  assert.match(app, /<div class="bd-cats-sum" aria-live="polite"><\/div>/);
  assert.match(app, /function bdCatsDeltaHtml\(row, inSummary = false\)/);
  assert.match(app, /Todo o gasto do mês até agora está em/, "uma categoria só tem frase própria");
});

test("rodapé das categorias não fica colado (vence o reset de .bd-shell p)", () => {
  assert.match(boards, /\.bd-cats \.bd-cats-insight \{[^}]*margin: 18px 0 0; padding: 16px 0 0; border-top: 1px solid var\(--bd-line\);/);
  assert.match(boards, /\.bd-cats \{ container-type: inline-size; display: flex; flex-direction: column; padding-bottom: 18px; \}/);
});
