// Desafios no Pulsinho (WhatsApp e avisos): linha depois de um gasto,
// fechamento da semana no domingo e resumo do mês nos dias 1–3.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const msg = require("../api/_lib/challengeMessages");
const serverPrefs = require("../api/_lib/notificationPrefs");

const spend = (date, amount, category = "alimentacao", extra = {}) => ({ type: "despesa", date, amount, category, ...extra });
const tasksOn = (dates) => dates.map((d, i) => ({ id: `t${i}`, status: "Concluida", completedAt: d }));

test("depois de um gasto: a frase da proposta, só no desafio daquela categoria e espaço", () => {
  const state = {
    challenges: [
      { id: "a", kind: "spend", categoryId: "alimentacao", target: 300, createdAt: "2026-10-01" },
      { id: "b", kind: "spend", categoryId: "mercado", target: 900, createdAt: "2026-10-01" },
      { id: "c", kind: "spend", categoryId: "alimentacao", target: 100, workspaceId: "couple", createdAt: "2026-10-01" },
    ],
    finances: [spend("2026-12-10", 268)],
  };
  assert.deepEqual(msg.challengeLinesAfterSpend(state, { categoryId: "alimentacao", today: "2026-12-11" }), [
    "⚠️ Desafio Restaurante/Delivery até R$ 300: você está em R$ 268 e ainda faltam 21 dias. Sobram R$ 32 para o mês.",
  ]);
  assert.deepEqual(msg.challengeLinesAfterSpend(state, { categoryId: "transporte", today: "2026-12-11" }), []);
  // folgado: linha curta de acompanhamento; passou: quanto passou
  const calm = msg.challengeLinesAfterSpend({ ...state, finances: [spend("2026-12-10", 50)] }, { categoryId: "alimentacao", today: "2026-12-11" });
  assert.match(calm[0], /^🎯 Desafio Restaurante\/Delivery até R\$ 300: R\$ 50 de R\$ 300 · sobram R\$ 250/);
  const over = msg.challengeLinesAfterSpend({ ...state, finances: [spend("2026-12-10", 330)] }, { categoryId: "alimentacao", today: "2026-12-11" });
  assert.equal(over[0], "⚠️ Desafio Restaurante/Delivery até R$ 300: passou R$ 30 do limite este mês.");
  // o Limite de Finanças da categoria é o alvo
  const linked = msg.challengeLinesAfterSpend({ ...state, finGoals: [{ categoryId: "alimentacao", limit: 1000 }] }, { categoryId: "alimentacao", today: "2026-12-11" });
  assert.match(linked[0], /até R\$ 1\.000/);
});

test("WhatsApp: a linha do desafio entra na confirmação e substitui o '% do limite'", () => {
  const webhook = read("api/whatsapp-webhook.js");
  assert.match(webhook, /const \{ challengeLinesAfterSpend \} = require\("\.\/_lib\/challengeMessages"\);/);
  assert.match(webhook, /return challengeLines\.length \? \{ \.\.\.record, challengeLines \} : record;/, "não grava a linha no lançamento");
  assert.match(webhook, /const budgetLine = challengeLines\.length\n\s*\? `\\n\\n\$\{challengeLines\.join\("\\n"\)\}`/);
  assert.match(webhook, /challenges: ownChallenges \|\| state\.challenges/, "espaço compartilhado usa os desafios da pessoa");
});

test("domingo à noite: semana das tarefas fechada (ou não), uma vez por semana", () => {
  const state = { challenges: [{ id: "t", kind: "tasks", target: 5, createdAt: "2026-10-01" }], tasks: tasksOn(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-12"]) };
  assert.equal(msg.buildChallengeWeekNotification(state, "2026-12-12", 20), null, "só no domingo");
  assert.equal(msg.buildChallengeWeekNotification(state, "2026-12-13", 17), null, "a partir das 18h");
  const done = msg.buildChallengeWeekNotification(state, "2026-12-13", 19);
  assert.equal(done.key, "challengeWeek");
  assert.equal(done.occurrence, "2026-12-07");
  assert.equal(done.plain, "semana fechada: 5 de 5 tarefas concluídas 🔥 Bora manter na próxima?");
  const short = msg.buildChallengeWeekNotification({ ...state, tasks: tasksOn(["2026-12-08"]) }, "2026-12-13", 19);
  assert.match(short.plain, /^a semana fechou com 1 de 5 tarefas concluídas/);
  assert.equal(msg.buildChallengeWeekNotification({ challenges: [] }, "2026-12-13", 19), null);
  assert.doesNotMatch(done.plain + short.plain, /\n/, "modelo do WhatsApp não aceita quebra de linha");
});

test("dia 1 a 3: resumo do mês anterior; desafios continuam no mês seguinte", () => {
  const state = {
    challenges: [
      { id: "a", kind: "spend", categoryId: "alimentacao", target: 300, createdAt: "2026-10-01" },
      { id: "m", kind: "spend", categoryId: "mercado", target: 1200, createdAt: "2026-10-01" },
      { id: "s", kind: "save", target: 500, savingsId: "cx", baseline: 100, deadline: "2026-11-30", createdAt: "2026-11-01" },
      { id: "b", kind: "bills", createdAt: "2026-10-01" },
      { id: "t", kind: "tasks", target: 5, createdAt: "2026-10-01" },
      { id: "shared", kind: "spend", target: 100, workspaceId: "space-xyz", createdAt: "2026-10-01" },
      { id: "new", kind: "spend", categoryId: "lazer", target: 100, createdAt: "2026-12-01" },
    ],
    savingsGoals: [{ id: "cx", name: "Reserva", saved: 620 }],
    finances: [spend("2026-11-10", 286), spend("2026-11-12", 1260, "mercado"), spend("2026-11-04", 50, "contas", { scheduledId: "l" })],
    scheduledFinances: [{ id: "l", description: "Luz", type: "despesa", date: "2026-11-05", status: "paid" }],
  };
  assert.equal(msg.buildChallengeMonthNotification(state, "2026-12-04"), null);
  const n = msg.buildChallengeMonthNotification(state, "2026-12-01");
  assert.equal(n.key, "challengeMonth");
  assert.equal(n.occurrence, "2026-11");
  assert.equal(n.plain, "resumo dos desafios de novembro 🏆 Restaurante/Delivery: R$ 286 de R$ 300 ✅; Mercado: R$ 1.260 de R$ 1.200 (passou R$ 60); Guardar R$ 500: R$ 520 ✅; Contas em dia: 1 de 1 ✅. Os desafios continuam valendo em dezembro — para ajustar: Planner › Desafios.");
  assert.doesNotMatch(n.plain, /\n/);
  // janeiro fecha dezembro do ano anterior
  assert.equal(msg.buildChallengeMonthNotification({ ...state, finances: [spend("2026-12-03", 10)] }, "2027-01-02").occurrence, "2026-12");
});

test("avisos de desafio: entram na rotina, sem espera extra e respeitam as preferências", () => {
  const reminders = read("api/send-reminders.js");
  assert.match(reminders, /buildChallengeWeekNotification\(state, todayIso, partsInTimeZone\(now, timeZone\)\.hour\)/);
  assert.match(reminders, /buildChallengeMonthNotification\(state, todayIso\)/);
  assert.match(reminders, /key === "monthlyReport" \|\| key\.startsWith\("challenge"\)\) return 0;/);
  assert.equal(serverPrefs.notificationCategory("challengeWeek"), "tasks");
  assert.equal(serverPrefs.notificationCategory("challengeMonth"), "monthlyReport");
  assert.equal(serverPrefs.isNotificationEnabled({ monthlyReport: false }, "challengeMonth"), false);
  assert.equal(serverPrefs.isNotificationEnabled({ tasks: false }, "challengeWeek"), false);
});

test("Pulsinho: contexto com caixinha, contas e o que falta", () => {
  const { buildBrainContext } = require("../api/_lib/pulsinhoBrain");
  const ctx = buildBrainContext({
    challenges: [
      { id: "s", kind: "save", target: 500, savingsId: "cx", baseline: 100, deadline: "2026-12-31", createdAt: "2026-12-01" },
      { id: "b", kind: "bills", createdAt: "2026-12-01" },
    ],
    savingsGoals: [{ id: "cx", name: "Reserva", saved: 450 }],
    scheduledFinances: [{ id: "x", description: "Aluguel", type: "despesa", date: "2026-12-20", status: "scheduled" }],
  }, { now: { today: "2026-12-11", weekday: "sexta-feira", time: "10:00" }, workspaceId: "personal" });
  const [save, bills] = ctx.desafiosDoMes;
  assert.equal(save.titulo, "Guardar R$ 500");
  assert.equal(save.atual, 350);
  assert.equal(save.falta, 150);
  assert.equal(save.caixinha, "Reserva");
  assert.equal(bills.tipo, "contas pagas até o vencimento");
  assert.equal(bills.proximaConta, "Aluguel em 2026-12-20");
});
