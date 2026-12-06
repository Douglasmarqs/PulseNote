"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const app = read("src/app.js");
const boards = read("src/boards.css");

test("Resultado do mês: painel com o resultado, barra da renda e entrou/saiu", () => {
  for (const id of ["bdResPeriod", "bdResSub", "bdResMeter", "bdResEnds", "bdResIn", "bdResOut", "bdResInNote", "bdResOutNote", "bdResPlan"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<div class="bd-res-panel">/);
  assert.doesNotMatch(html, /bdResChart|bdResDue|bdResMeterSpent|bdResInBar/, "sem curva nem faixas extras");
  assert.match(app, /const state = empty \? "empty" : negative \? \(receitas > 0 \? "over" : "noincome"\) : "ok";/);
  assert.match(app, /const prev = finMonthTotalsUntilDay\(prevKey, day\);/, "compara com o mesmo dia do mês passado");
  // rótulos nas pontas da barra: nada depende só da cor
  assert.match(app, /name: "Gastou"/);
  assert.match(app, /name: "Renda cobriu"/);
  assert.match(boards, /\.bd-res-meter \{ display: flex; gap: 2px;/);
  assert.match(boards, /\.bd-res-seg\.is-excess, \.bd-res-ends \.is-excess i \{ background: repeating-linear-gradient\(135deg/);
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
