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
const css = read("src/planner-v2.css");
const html = read("src/index.html");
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

test("app: aba Desafios no Planner, janela de criar e Limite compartilhado", () => {
  assert.match(app, /import \{ challengeProgress, challengeHistoryAverage, normalizeChallenge, monthInfo \} from "\.\/challenges\.js\?v=104";/);
  assert.match(app, /if \(!Array\.isArray\(parsed\.challenges\)\) parsed\.challenges = \[\];/);
  assert.doesNotMatch(app, /plannerFocusGoal|GOAL_IDEAS|plannerFocusAdvanceTimer|renderPlannerFocus/);
  // aba própria (5ª) e o cartão grande saiu da Lista
  assert.match(html, /data-planner-tab="challenges"><svg class="i"><use href="#i-trophy"\/><\/svg><span>Desafios<\/span>/);
  assert.match(html, /data-planner-subview="challenges">\s*<section id="plannerChallenges"/);
  assert.doesNotMatch(html, /id="plannerFocus"|bp-focus/);
  assert.match(app, /if \(plannerActiveTab === "challenges"\) renderPlannerChallenges\(\);/);
  assert.match(app, /if \(plannerFocus === "goals"\) setPlannerTab\("challenges"\);/);
  for (const name of ["openChallengeSheet", "saveChallenge", "deleteChallenge", "renderChallengesTabBadge", "dzCardHtml"]) assert.match(app, new RegExp(`function ${name}\\(`));
  // gasto com categoria grava também o Limite (uma fonte só)
  const save = app.slice(app.indexOf("function saveChallenge("), app.indexOf("async function deleteChallenge("));
  assert.match(save, /finGoals/);
  // caixinha: a contagem começa no valor que já estava guardado
  assert.match(app, /draft\.baseline = Number\(goal\?\.saved\) \|\| 0;/);
  // "1.200" é mil e duzentos
  assert.match(app, /\/\^\\d\{1,3\}\(\\\.\\d\{3\}\)\+\$\/\.test/);
  // metas antigas continuam acessíveis
  assert.match(app, /Metas com etapas/);
  // os 5 modelos da proposta, nessa ordem
  const templates = app.slice(app.indexOf("const DZ_TEMPLATES = ["), app.indexOf("const DZ_STATUS_LABEL"));
  assert.deepEqual([...templates.matchAll(/kind: "(\w+)"/g)].map((m) => m[1]), ["spend", "save", "nospend", "tasks", "bills"]);
  // estilos: barra com marcador do ritmo, semana, pílulas por estado, segmentado do espaço
  for (const rule of [".dzc-bar > em", ".dzc-week i.is-done", ".dzc-pill.is-warn", ".dzc-pill.is-over", ".dzc-person i", ".dz-pick-item.is-selected", ".dz-seg button[aria-checked=\"true\"]", ".modal-backdrop .dz-amount input:focus"]) {
    assert.ok(css.includes(rule), `planner-v2.css tem ${rule}`);
  }
  // valores em frases não ganham o "R$/centavos" miúdo
  assert.match(app, /<span class="dzc-hint" data-money>/);
});

test("guardar na caixinha: conta a partir da linha de base, por dia e por semana", () => {
  const goals = [{ id: "s1", name: "Reserva", target: 5000, saved: 1350 }];
  const c = ch.normalizeChallenge({ id: "x", kind: "save", target: 500, savingsId: "s1", baseline: 1000, deadline: "2026-12-31", createdAt: "2026-12-01" });
  assert.deepEqual([c.savingsId, c.baseline, c.deadline], ["s1", 1000, "2026-12-31"]);
  const p = ch.challengeProgress(c, { savingsGoals: goals }, TODAY);
  assert.equal(p.value, 350);
  assert.equal(p.remaining, 150);
  assert.equal(p.daysLeft, 21);
  assert.equal(p.perDay, 7.14);
  assert.equal(p.perWeek, 50);
  assert.equal(p.status, "ok");
  assert.equal(p.savingsName, "Reserva");
  assert.equal(ch.challengeProgress(c, { savingsGoals: [{ ...goals[0], saved: 1600 }] }, TODAY).status, "done");
  assert.equal(ch.challengeProgress(c, { savingsGoals: [] }, TODAY).status, "lost", "caixinha excluída");
  const ended = ch.challengeProgress(c, { savingsGoals: goals }, "2027-01-02");
  assert.equal(ended.status, "over");
  assert.equal(ended.ended, true);
  // sem caixinha continua sendo a sobra do mês (desafios antigos)
  assert.equal(ch.normalizeChallenge({ kind: "save", target: 200 }).savingsId, undefined);
});

test("contas em dia: paga até o vencimento conta; atrasada derruba; sequência de meses", () => {
  const data = {
    finances: [{ type: "despesa", amount: 200, date: "2026-12-05", scheduledId: "b1" }, { type: "despesa", amount: 90, date: "2026-11-09", scheduledId: "n1" }],
    scheduledFinances: [
      { id: "b1", description: "Luz", type: "despesa", date: "2026-12-05", status: "paid", paidAt: "2026-12-06T01:00:00Z" },
      { id: "b2", description: "Net", type: "despesa", date: "2026-12-10", status: "paid", paidAt: "2026-12-09T12:00:00Z" },
      { id: "b3", description: "Aluguel", type: "despesa", date: "2026-12-20", status: "scheduled" },
      { id: "b4", description: "Seguro", type: "despesa", date: "2026-12-15", status: "cancelled" },
      { id: "r1", description: "Salário", type: "receita", date: "2026-12-05", status: "scheduled" },
      { id: "n1", description: "Luz", type: "despesa", date: "2026-11-10", status: "paid" },
    ],
  };
  const c = ch.normalizeChallenge({ id: "y", kind: "bills", createdAt: "2026-10-01" });
  assert.equal(c.target, 0, "contas não pedem alvo");
  const p = ch.challengeProgress(c, data, TODAY);
  assert.deepEqual([p.value, p.total, p.late, p.status], [2, 3, 0, "ok"], "data do lançamento (fuso local) vale mais que paidAt em UTC");
  assert.equal(p.next.description, "Aluguel");
  assert.equal(p.streak, 1, "novembro: a única conta foi paga antes");
  const late = ch.challengeProgress(c, data, "2026-12-21");
  assert.deepEqual([late.late, late.status, late.lateNames[0]], [1, "over", "Aluguel"]);
});

test("casal: soma por pessoa só com lançamentos que dizem quem lançou", () => {
  const entries = [
    { ...spend("2026-12-02", 260, "mercado", "casa"), addedBy: "u1" },
    { ...spend("2026-12-03", 310, "mercado", "casa"), addedBy: "u2" },
    { ...spend("2026-12-04", 160, "mercado", "casa"), addedBy: "u1" },
    spend("2026-12-05", 50, "mercado", "casa"),
  ];
  const p = ch.challengeProgress({ kind: "spend", categoryId: "mercado", target: 1200, workspaceId: "casa" }, { finances: entries }, TODAY);
  assert.equal(p.value, 780);
  assert.deepEqual(p.byMember, [{ uid: "u1", value: 420 }, { uid: "u2", value: 310 }]);
  assert.deepEqual(ch.challengeProgress({ kind: "spend", target: 100 }, { finances: entries }, TODAY).byMember, [], "Pessoal não divide");
  // quem lança num espaço compartilhado fica registrado (app e WhatsApp)
  assert.match(app, /function addedByStamp\(workspaceId\) \{\n  return workspaceId && workspaceId !== "personal" && currentUser\?\.uid \? \{ addedBy: currentUser\.uid \} : \{\};/);
  assert.equal((app.match(/\.\.\.addedByStamp\(activeWorkspaceId\)/g) || []).length, 2);
  assert.match(read("api/whatsapp-webhook.js"), /workspaceId: workspace\.id, addedBy: uid \}/);
});

test("Plano de gastos: 'Quanto entra por mês' com uma borda só no foco", () => {
  const fin = read("src/finance-v2.css");
  // o anel de foco é do contorno (.bb-b-money); o campo de dentro não ganha outro
  assert.match(fin, /\.bb-b-money:focus-within \{ border-color: var\(--bd-primary\); box-shadow: 0 0 0 3px var\(--bd-focus\); \}/);
  assert.match(fin, /\.bb-b-money input,\n\.bb-b-money input:focus \{[^}]*border: 0 !important;[^}]*box-shadow: none !important;[^}]*background: transparent !important;/);
});
