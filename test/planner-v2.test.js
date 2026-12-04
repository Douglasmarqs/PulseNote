"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = appSource();
const html = read("src/index.html");
const css = read("src/planner-v2.css");

test("Planner: cartão de tarefa com check animado e folha da tarefa", () => {
  assert.match(app, /function renderPlannerTaskRow\(task\)/);
  assert.match(app, /class="bp-check pt-check/, "o check mantém .bp-check (faísca do web-motion)");
  assert.match(app, /function plannerCheckTask\(id, button, event\)/);
  assert.match(app, /card\.classList\.add\("is-completing"\)/);
  assert.match(app, /function openTaskSheet\(id\)/);
  for (const action of ["data-ts-date", "data-ts-prio", "data-ts-status", "data-ts-rec", "data-ts-sub", "data-ts-sub-form", "data-ts-delete"]) assert.ok(app.includes(action), action);
  assert.match(app, /window\.plannerCheckTask = plannerCheckTask;/);
  assert.match(app, /window\.openTaskSheet = openTaskSheet;/);
});

test("Dia: tarefas com horário entram na grade junto dos compromissos", () => {
  const block = app.slice(app.indexOf("function renderPlannerDay()"), app.indexOf("function bindPlannerDayLens()"));
  assert.match(block, /tasks\.filter\(\(t\) => t\.dueTime\)\.map/);
  assert.match(block, /class="pd-item pd-task pt-card/);
  assert.match(block, /class="pd-now"/, "linha do agora");
  assert.match(block, /data-pd-slot/, "toque num horário livre adiciona");
  assert.match(html, /id="plannerDayContent"/);
  assert.match(html, /id="plannerDaySummary"/);
});

test("Faixa da semana fica parada e a pílula desliza até o dia", () => {
  const block = app.slice(app.indexOf("function renderPlannerDayStrip()"), app.indexOf("function jumpPlannerToDay("));
  assert.match(block, /getWeekDays\(new Date\(`\$\{plannerDayDate\}T12:00:00`\)\)/);
  assert.match(block, /--sel-i/);
  assert.match(css, /\.pd-strip-pill \{[^}]*transform: translateX\(calc\(var\(--sel-i\) \* 100%\)\)/);
});

test("Semana: visão geral com carga por dia e dias livres compactos", () => {
  assert.match(app, /class="pw-overview"/);
  assert.match(app, /data-week-jump/);
  assert.match(app, /\$\{items\.length \? "" : " is-free"\}/);
});

test("sem seleção de texto nem menu de cópia ao segurar (exceto onde se escreve)", () => {
  assert.match(css, /html \{ -webkit-touch-callout: none;/);
  assert.match(css, /body \{ -webkit-user-select: none; user-select: none; \}/);
  assert.match(css, /input, textarea, select, \[contenteditable\]/);
  assert.match(html, /planner-v2\.css\?v=\d+/);
});

test("CSS sem atalho de fonte inválido (font: 600 13px inherit derruba a regra)", () => {
  for (const file of ["src/planner-v2.css", "src/admin-sheets.css", "src/admin-studio.css", "src/plan-cards.css"]) {
    assert.doesNotMatch(read(file), /font:\s*\d{3}\s+[\d.]+px[^;]*\binherit;/, file);
  }
});
