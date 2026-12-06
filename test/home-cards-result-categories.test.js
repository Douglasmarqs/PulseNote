"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const app = read("src/app.js");
const boards = read("src/boards.css");

test("Resultado do mês: curva do mês com previsão, comparação e três leituras", () => {
  for (const id of ["bdResSub", "bdResChart", "bdResIn", "bdResOut", "bdResDue", "bdResInNote", "bdResOutNote", "bdResDueNote"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<dl class="bd-res-stats">/);
  assert.doesNotMatch(html, /bdResMeterSpent|class="bd-res-rows"|bdResLegend/, "barras antigas saíram");
  assert.match(app, /const state = empty \? "empty" : negative \? \(receitas > 0 \? "over" : "noincome"\) : "ok";/);
  // previsão = resultado + a receber − a pagar (o que já está agendado)
  assert.match(app, /const projected = result \+ toReceive - toPay;/);
  // comparação justa: mesmo dia do mês passado
  assert.match(app, /const prev = finMonthTotalsUntilDay\(prevKey, day\);/);
  // curva acumulada, legenda e dica ao tocar
  assert.match(app, /const points = finMonthPulseSeries\(monthKey\);/);
  assert.match(app, /class="bd-res-key"/);
  assert.match(app, /function bindBoardsResultChart\(chart\)/);
  assert.match(boards, /\.bd-res-line \{[^}]*vector-effect: non-scaling-stroke;/);
  // cartão estreito vira três linhas (nada cortado)
  assert.match(boards, /@container \(max-width: 310px\) \{\n  \.bd-res-stats \{ grid-template-columns: 1fr;/);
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
