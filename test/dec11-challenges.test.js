// Desafios do mês (11/dez): substituem o "Foco da semana" no Planner.
// Progresso calculado pelos lançamentos e tarefas; o Pulsinho enxerga os
// mesmos números pelo espelho CommonJS em api/_lib/challenges.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = appSource();
const css = read("src/refine.css");
const ch = require("../api/_lib/challenges");
const { buildBrainContext } = require("../api/_lib/pulsinhoBrain");

const TODAY = "2026-12-11"; // sexta-feira, dia 11 de 31
const spend = (date, amount, category = "alimentacao", workspaceId) => ({ type: "despesa", date, amount, category, ...(workspaceId ? { workspaceId } : {}) });
const income = (date, amount) => ({ type: "receita", date, amount, category: "salario" });

test("módulo do app e espelho do servidor têm o mesmo corpo", () => {
  const body = (src) => src
    .replace(/^"use strict";\s*/, "")
    .replace(/^\/\/[^\n]*\n(?:\/\/[^\n]*\n)*/, "") // cabeçalho de comentários
    .replace(/^export /gm, "")
    .replace(/\nmodule\.exports = [^\n]*\n?$/, "\n")
    .trim();
  assert.equal(body(read("api/_lib/challenges.js")), body(read("src/challenges.js")));
  assert.deepEqual(Object.keys(ch).sort(), ["CHALLENGE_KINDS", "challengeHistoryAverage", "challengeProgress", "monthInfo", "normalizeChallenge", "weekDays"]);
});

test("mês e semana: dias restantes contam hoje; semana de segunda a domingo", () => {
  assert.deepEqual(ch.monthInfo(TODAY), { monthKey: "2026-12", day: 11, daysInMonth: 31, daysLeft: 21 });
  const week = ch.weekDays(TODAY);
  assert.equal(week[0], "2026-12-07");
  assert.equal(week[6], "2026-12-13");
  assert.equal(ch.weekDays("2026-12-07")[0], "2026-12-07", "segunda é o primeiro dia");
  assert.equal(ch.weekDays("2026-12-13")[0], "2026-12-07", "domingo fecha a semana");
});

test("gastar até: valor do mês, projeção, quanto sobra por dia e estados", () => {
  const finances = [spend("2026-12-02", 200), spend("2026-12-09", 150), spend("2026-12-10", 50, "transporte"), spend("2026-11-20", 999)];
  const p = ch.challengeProgress({ kind: "spend", categoryId: "alimentacao", target: 1000 }, { finances }, TODAY);
  assert.equal(p.value, 350, "só a categoria e só este mês");
  assert.equal(p.remaining, 650);
  assert.equal(p.perDay, Math.round((650 / 21) * 100) / 100);
  assert.equal(p.status, "ok");
  assert.ok(p.pace > 0.35 && p.pace < 0.36);
  // sem categoria = todos os gastos do mês
  assert.equal(ch.challengeProgress({ kind: "spend", target: 1000 }, { finances }, TODAY).value, 400);
  // passou do limite
  assert.equal(ch.challengeProgress({ kind: "spend", categoryId: "alimentacao", target: 300 }, { finances }, TODAY).status, "over");
  // ritmo alto: 900 em 11 dias projeta ~2.536 para um limite de 1.000
  const fast = ch.challengeProgress({ kind: "spend", categoryId: "alimentacao", target: 1000 }, { finances: [spend("2026-12-05", 900)] }, TODAY);
  assert.equal(fast.status, "warn");
  assert.ok(fast.projected > 1000);
});

test("espaço financeiro: Casal não mistura com Pessoal", () => {
  const finances = [spend("2026-12-03", 100), spend("2026-12-03", 70, "alimentacao", "couple")];
  assert.equal(ch.challengeProgress({ kind: "spend", target: 500 }, { finances }, TODAY).value, 100);
  assert.equal(ch.challengeProgress({ kind: "spend", target: 500, workspaceId: "couple" }, { finances }, TODAY).value, 70);
});

test("sobrar no mês: receitas − despesas, concluído ao bater o alvo", () => {
  const finances = [income("2026-12-05", 5000), spend("2026-12-06", 3000, "moradia")];
  const p = ch.challengeProgress({ kind: "save", target: 1500 }, { finances }, TODAY);
  assert.equal(p.value, 2000);
  assert.equal(p.status, "done");
  const behind = ch.challengeProgress({ kind: "save", target: 10000 }, { finances }, TODAY);
  assert.equal(behind.status, "warn");
  assert.equal(behind.remaining, 8000);
});

test("dias sem gastar: dias que passaram contam; impossível vira 'over'", () => {
  const finances = [spend("2026-12-02", 30, "delivery"), spend("2026-12-08", 45, "delivery"), spend("2026-12-08", 10, "delivery")];
  const p = ch.challengeProgress({ kind: "nospend", categoryId: "delivery", target: 20 }, { finances }, TODAY);
  assert.equal(p.value, 9, "11 dias − 2 dias com gasto");
  assert.equal(p.best, 29);
  assert.equal(p.slack, 9);
  assert.equal(p.status, "ok");
  assert.equal(ch.challengeProgress({ kind: "nospend", categoryId: "delivery", target: 9 }, { finances }, TODAY).status, "done");
  assert.equal(ch.challengeProgress({ kind: "nospend", categoryId: "delivery", target: 30 }, { finances }, TODAY).status, "over");
});

test("tarefas por semana: conta concluídas de segunda até hoje, com bolinhas por dia", () => {
  const tasks = [
    { completedAt: "2026-12-07" }, { completedAt: "2026-12-09" }, { completedAt: "2026-12-09T15:00:00Z" },
    { completedAt: "2026-12-06" }, // semana passada
    { status: "Pendente" },
  ];
  const p = ch.challengeProgress({ kind: "tasks", target: 5 }, { tasks }, TODAY);
  assert.equal(p.value, 3);
  assert.equal(p.week.length, 7);
  assert.deepEqual(p.week.map((d) => d.done), [true, false, true, false, false, false, false]);
  assert.deepEqual(p.week.map((d) => d.future), [false, false, false, false, false, true, true]);
  assert.equal(p.daysLeftInWeek, 3);
  assert.equal(p.status, "warn", "3 de 5 na sexta fica abaixo do ritmo (5 × 5/7 ≈ 3,6)");
  assert.equal(ch.challengeProgress({ kind: "tasks", target: 4 }, { tasks }, TODAY).status, "ok", "4 × 5/7 ≈ 2,9");
  assert.equal(ch.challengeProgress({ kind: "tasks", target: 3 }, { tasks }, TODAY).status, "done");
});

test("sequência: meses anteriores cumpridos contam só depois de criado", () => {
  const finances = [spend("2026-10-10", 400), spend("2026-11-10", 450), spend("2026-09-10", 2000)];
  const challenge = { kind: "spend", categoryId: "alimentacao", target: 500 };
  assert.equal(ch.challengeProgress({ ...challenge, createdAt: "2026-08-01" }, { finances }, TODAY).streak, 2, "setembro estourou e quebra a sequência");
  assert.equal(ch.challengeProgress({ ...challenge, createdAt: "2026-11-02" }, { finances }, TODAY).streak, 1);
  assert.equal(ch.challengeProgress({ ...challenge, createdAt: TODAY }, { finances }, TODAY).streak, 0);
});

test("média dos últimos meses sugere o alvo; normalização descarta lixo", () => {
  const finances = [spend("2026-09-10", 600), spend("2026-10-10", 900), spend("2026-11-10", 750)];
  assert.equal(ch.challengeHistoryAverage({ kind: "spend", categoryId: "alimentacao" }, { finances }, TODAY), 750);
  assert.equal(ch.challengeHistoryAverage({ kind: "spend", categoryId: "lazer" }, { finances }, TODAY), 0);
  assert.equal(ch.challengeHistoryAverage({ kind: "save" }, { finances: [] }, TODAY), null);
  assert.equal(ch.normalizeChallenge({ kind: "voar", target: 3 }), null);
  assert.equal(ch.normalizeChallenge({ kind: "spend", target: 0 }), null);
  assert.deepEqual(ch.normalizeChallenge({ id: "a", kind: "tasks", target: 4.6, categoryId: "x" }),
    { id: "a", kind: "tasks", target: 5, categoryId: "", workspaceId: "personal", createdAt: "" });
});

test("Pulsinho recebe os desafios com os números da tela (Limite da categoria vale)", () => {
  const state = {
    finances: [spend("2026-12-04", 300), spend("2026-12-04", 80, "alimentacao", "couple")],
    finGoals: [{ categoryId: "alimentacao", limit: 800, workspaceId: "personal" }],
    challenges: [
      { id: "c1", kind: "spend", categoryId: "alimentacao", target: 1000 },
      { id: "c2", kind: "tasks", target: 4 },
      { id: "c3", kind: "save", target: 500, workspaceId: "couple" },
      { id: "bad", kind: "x", target: 1 },
    ],
    tasks: [],
  };
  const ctx = buildBrainContext(state, { now: { today: TODAY, weekday: "sexta-feira", time: "10:00" }, workspaceId: "personal" });
  assert.deepEqual(ctx.desafiosDoMes.map((d) => d.id), ["c1", "c2"], "outro espaço e inválidos ficam de fora");
  assert.equal(ctx.desafiosDoMes[0].alvo, 800, "Limite de Finanças é a fonte da verdade");
  assert.equal(ctx.desafiosDoMes[0].atual, 300);
  assert.equal(ctx.desafiosDoMes[0].situacao, "no ritmo");
  assert.match(read("api/_lib/pulsinhoBrain.js"), /DESAFIOS do mês[^\n]*Planner → Desafios/);
});

test("app: cartão Desafios no lugar do Foco, janela de criar e Limite compartilhado", () => {
  assert.match(app, /import \{ challengeProgress, challengeHistoryAverage, normalizeChallenge \} from "\.\/challenges\.js";/);
  assert.match(app, /if \(!Array\.isArray\(parsed\.challenges\)\) parsed\.challenges = \[\];/);
  assert.doesNotMatch(app, /plannerFocusGoal|GOAL_IDEAS|plannerFocusAdvanceTimer/);
  assert.match(app, /function openChallengeSheet\(/);
  assert.match(app, /function saveChallenge\(/);
  assert.match(app, /function deleteChallenge\(/);
  // gasto com categoria grava também o Limite (uma fonte só)
  const save = app.slice(app.indexOf("function saveChallenge("), app.indexOf("function deleteChallenge("));
  assert.match(save, /finGoals/);
  // metas antigas continuam acessíveis
  assert.match(app, /Metas com etapas/);
  assert.match(app, /data-dz-action/);
  // estilos: barra com marcador do ritmo, bolinhas da semana, cores por estado
  for (const rule of [".dz-row", ".dz-bar > em", ".dz-week i.is-done", ".dz-row.is-over .dz-pill", ".dz-row.is-warn .dz-pill", ".dz-template", ".dz-pick-item"]) {
    assert.ok(css.includes(rule), `refine.css tem ${rule}`);
  }
});
