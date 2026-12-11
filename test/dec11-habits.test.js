// Hábitos (11/dez): substituem a aba Desafios no Planner. O modelo fica em
// src/habits.js (app) com espelho CommonJS em api/_lib/habits.js (Pulsinho,
// WhatsApp e lembretes). Os dados antigos de state.challenges não são
// apagados — só deixam de ser usados.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = appSource();
// Corpo de uma função do app: do "function nome(" até a próxima função de topo.
function extractFunction(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `função ${name} existe`);
  const next = app.slice(start + 1).search(/\n(?:async )?function [\w$]+\(/);
  return next < 0 ? app.slice(start) : app.slice(start, start + 1 + next);
}
const css = read("src/planner-v2.css");
const html = read("src/index.html");
const H = require("../api/_lib/habits");
const { normalizeAction, applyActionToState, serializeAction, ACTION_TYPES } = require("../api/_lib/pulsinhoActions");
const { buildBrainContext, buildSystemPrompt, CAPABILITIES } = require("../api/_lib/pulsinhoBrain");
const { buildHabitNotifications, checkinPhrase } = require("../api/_lib/habitMessages");
const reminders = require("../api/send-reminders.js")._test;
const prefsServer = require("../api/_lib/notificationPrefs");

const TODAY = "2026-12-11"; // sexta-feira
const days = (n, from = TODAY) => Array.from({ length: n }, (_, i) => H.addDays(from, -(i + 1)));
const logOf = (list, value = 1) => Object.fromEntries(list.map((d) => [d, value]));

function habit(extra) {
  return H.normalizeHabit({ id: "h", name: "Academia", icon: "dumbbell", kind: "check", schedule: { type: "daily" }, createdAt: "2026-10-01", log: {}, ...extra });
}

test("módulo do app e espelho do servidor têm o mesmo corpo", () => {
  const body = (src) => src
    .replace(/^"use strict";\s*/, "")
    .replace(/^\/\/[^\n]*\n(?:\/\/[^\n]*\n)*/, "")
    .replace(/^export /gm, "")
    .replace(/\nmodule\.exports = [^\n]*\n?$/, "\n")
    .trim();
  assert.equal(body(read("api/_lib/habits.js")), body(read("src/habits.js")));
  for (const name of ["normalizeHabit", "habitsToday", "habitStreak", "applyHabitCheck", "matchHabitCheckin", "habitsWeekReport", "habitNoSpendWeek"]) {
    assert.equal(typeof H[name], "function", name);
  }
});

test("Desafios saíram: módulos apagados, dados antigos preservados", () => {
  for (const file of ["src/challenges.js", "api/_lib/challenges.js", "api/_lib/challengeMessages.js"]) {
    assert.equal(fs.existsSync(path.join(__dirname, "..", file)), false, file);
  }
  for (const file of ["src/app.js", "api/whatsapp-webhook.js", "api/send-reminders.js", "api/_lib/pulsinhoBrain.js", "src/notification-prefs.js", "api/_lib/notificationPrefs.js"]) {
    assert.doesNotMatch(read(file), /challenges\.js|challengeMessages|renderPlannerChallenges|challengeWeek|challengeMonth/, file);
  }
  // nada apaga state.challenges de quem já tinha
  assert.doesNotMatch(app, /delete (?:parsed|state)\.challenges|\.challenges = \[\]/);
  assert.match(app, /if \(!Array\.isArray\(parsed\.habits\)\) parsed\.habits = \[\];/);
});

test("modelo: normaliza, limita e mantém só o que importa", () => {
  const h = H.normalizeHabit({ id: "a", name: "  Beber água  ", kind: "count", target: 900, unit: "", icon: "xyz", schedule: { type: "days", days: [9, 1, 1, 3] }, reminder: "25:00", log: { "2026-12-10": 3, nope: 1, "2026-12-09": 0 } });
  assert.equal(h.name, "Beber água");
  assert.equal(h.target, 50, "contador vai até 50");
  assert.equal(h.unit, "vezes");
  assert.equal(h.icon, "check-circle");
  assert.deepEqual(h.schedule.days, [1, 3]);
  assert.equal(h.reminder, "");
  assert.deepEqual(h.log, { "2026-12-10": 3 });
  assert.equal(H.normalizeHabit({ id: "b", name: "Sem delivery", auto: "nospend", reminder: "20:00", log: { [TODAY]: 1 } }).reminder, "", "automático sem gasto não tem lembrete");
  assert.deepEqual(H.normalizeHabit({ id: "b", name: "Sem delivery", auto: "nospend", log: { [TODAY]: 1 } }).log, {}, "automático não guarda log");
  assert.equal(H.normalizeHabit({ name: "sem id" }), null);
  assert.equal(H.HABIT_LIMIT, 20);
});

test("sequência: folga não quebra, hoje em aberto não quebra, falta quebra", () => {
  const daily = habit({ log: logOf(days(6)) });
  assert.deepEqual(H.habitStreak(daily, TODAY), { count: 6, unit: "dia" });
  const marked = { ...daily, log: H.applyHabitCheck(daily, { date: TODAY }) };
  assert.equal(H.habitStreak(marked, TODAY).count, 7);
  const gap = habit({ log: logOf([H.addDays(TODAY, -1), H.addDays(TODAY, -3)]) });
  assert.equal(H.habitStreak(gap, TODAY).count, 1);
  // seg/qua/sex: terça e quinta são folga
  const mwf = habit({ schedule: { type: "days", days: [1, 3, 5] }, log: logOf(["2026-12-07", "2026-12-09", "2026-12-04", "2026-12-02"]) });
  assert.equal(H.habitDayState(mwf, "2026-12-08", TODAY), "off");
  assert.equal(H.habitStreak(mwf, TODAY).count, 4);
  assert.equal(H.habitDayState(mwf, TODAY, TODAY), "open");
  // 3x por semana conta semanas
  const weekly = habit({ schedule: { type: "weekly", times: 2 }, log: logOf(["2026-12-07", "2026-12-08", "2026-12-01", "2026-12-03"]) });
  assert.deepEqual(H.habitStreak(weekly, TODAY), { count: 2, unit: "semana" });
});

test("automáticos leem o que já existe no app", () => {
  const data = {
    finances: [
      { type: "despesa", amount: 32, category: "alimentacao", date: TODAY },
      { type: "despesa", amount: 50, category: "alimentacao", date: "2026-12-09" },
    ],
    savingsGoals: [{ id: "s", deposits: [{ d: TODAY, a: 10 }, { d: "2026-12-10", a: 5 }] }],
    notes: [{ createdAt: `${TODAY}T10:00:00` }],
    tasks: [{ status: "Concluida", completedAt: TODAY }, { status: "Concluida", completedAt: TODAY }],
  };
  const x = H.habitIndex(data);
  const nospend = H.normalizeHabit({ id: "n", name: "Sem delivery", auto: "nospend", categoryId: "alimentacao", createdAt: "2026-12-01" });
  assert.equal(H.habitDayState(nospend, TODAY, TODAY, x), "missed", "gastou hoje: não conta (nem fica 'em aberto')");
  assert.equal(H.habitDayState(nospend, "2026-12-10", TODAY, x), "done");
  const empty = H.habitIndex({});
  assert.equal(H.habitDayState(nospend, TODAY, TODAY, empty), "sofar", "sem gasto até agora");
  const save = H.normalizeHabit({ id: "s", name: "Guardar R$ 10", auto: "save", target: 10, createdAt: "2026-12-01" });
  assert.equal(H.habitDayValue(save, TODAY, x).done, true);
  assert.equal(H.habitDayValue(save, "2026-12-10", x).done, false, "5 < 10");
  const journal = H.normalizeHabit({ id: "j", name: "Diário", auto: "journal", createdAt: "2026-12-01" });
  assert.equal(H.habitDayValue(journal, TODAY, x).done, true);
  const tasks = H.normalizeHabit({ id: "t", name: "3 tarefas", auto: "tasks", target: 3, createdAt: "2026-12-01" });
  assert.deepEqual(H.habitDayValue(tasks, TODAY, x), { value: 2, done: false });
  // o depósito na caixinha guarda o dia (é o que o automático lê)
  assert.match(app, /goal\.deposits = \[\.\.\.\(Array\.isArray\(goal\.deposits\) \? goal\.deposits : \[\]\), \{ d: todayIso, a: amount \}\]\.slice\(-120\);/);
});

test("check-in rápido do WhatsApp: entende o comum, recusa o resto", () => {
  const habits = [
    habit({ id: "gym", name: "Academia", preset: "gym" }),
    habit({ id: "water", name: "Beber água", kind: "count", target: 8, unit: "copos", preset: "water", icon: "droplet" }),
    habit({ id: "read", name: "Ler 10 minutos", preset: "read", icon: "book" }),
  ];
  const hit = (text) => { const m = H.matchHabitCheckin(text, habits); return m ? `${m.habit.id}:${m.amount}:${m.offset}` : null; };
  assert.equal(hit("fiz academia"), "gym:1:0");
  assert.equal(hit("treinei hoje 💪"), "gym:1:0");
  assert.equal(hit("fiz academia ontem"), "gym:1:-1");
  assert.equal(hit("bebi 2 copos"), "water:2:0");
  assert.equal(hit("bebi 500ml de água"), "water:2:0");
  assert.equal(hit("tomei 1 litro de agua"), "water:4:0");
  assert.equal(hit("bebi três copos"), "water:3:0");
  assert.equal(hit("li hoje"), "read:1:0");
  for (const text of ["gastei 30 no ifood", "bebi uma cerveja", "academia amanhã?", "não fui na academia", "desmarca a academia", "me lembra da academia às 18h", "paguei 120 da academia", "li um artigo muito bom sobre investimentos hoje cedo"]) {
    assert.equal(hit(text), null, text);
  }
  // pausado e automático não entram
  assert.equal(H.matchHabitCheckin("fiz academia", [habit({ paused: true })]), null);
});

test("Pulsinho: check_habit marca, soma e desfaz só com a operação", () => {
  assert.ok(ACTION_TYPES.includes("add_habit") && ACTION_TYPES.includes("check_habit"));
  const state = { habits: [
    habit({ id: "gym", log: logOf(days(6)) }),
    habit({ id: "water", name: "Beber água", kind: "count", target: 8, unit: "copos", icon: "droplet", log: { [TODAY]: 3 } }),
    { id: "nd", name: "Sem delivery", auto: "nospend", categoryId: "alimentacao", createdAt: "2026-12-01" },
  ], finances: [] };
  const ctx = { state, today: TODAY, makeId: () => "new", channel: "whatsapp", rawMessage: "x" };
  const gym = normalizeAction({ type: "check_habit", query: "academia" }, ctx);
  assert.equal(gym.ok, true);
  assert.equal(gym.action.summary, "✅ Academia: feito! 🔥 7 dias seguidos. Hoje: 2 de 3 hábitos.");
  assert.deepEqual(gym.action.habitOp, { date: TODAY, value: 1 });
  assert.deepEqual(serializeAction(gym.action).habitOp, { date: TODAY, value: 1 });
  const water = normalizeAction({ type: "check_habit", query: "água", amount: 2 }, ctx);
  assert.equal(water.action.summary, "💧 Beber água: 5 de 8 copos. Faltam 3. Hoje: 1 de 3 hábitos.");
  assert.deepEqual(water.action.habitOp, { date: TODAY, delta: 2 });
  const full = { ...state, habits: state.habits.map((h) => (h.id === "water" ? { ...h, log: { [TODAY]: 8 } } : h)) };
  assert.match(normalizeAction({ type: "check_habit", query: "água", amount: 2 }, { ...ctx, state: full }).action.summary, /^💧 Beber água: 10 copos — passou da meta de 8! 👏/, "não comemora de novo");
  assert.match(normalizeAction({ type: "check_habit", query: "delivery" }, ctx).ask, /marca sozinho/);
  assert.match(normalizeAction({ type: "check_habit", query: "yoga" }, ctx).ask, /Não achei o hábito “yoga”/);
  assert.match(normalizeAction({ type: "check_habit", query: "academia", date: H.addDays(TODAY, -1) }, ctx).ask, /já estava feito ontem/);
  assert.equal(normalizeAction({ type: "check_habit", query: "academia", done: false, date: H.addDays(TODAY, -1) }, ctx).action.summary, "↩️ Academia: desmarquei ontem.");
  // aplica sobre o que está salvo AGORA (um toque no app entre a leitura e a escrita não se perde)
  const saved = JSON.parse(JSON.stringify(state));
  saved.habits[1].log[TODAY] = 4;
  assert.equal(applyActionToState(saved, water.action).ok, true);
  assert.equal(saved.habits[1].log[TODAY], 6);
  // o app aplica do mesmo jeito
  const appApply = extractFunction("applyPulsinhoAction");
  assert.match(appApply, /action\.type === "check_habit"[^]*applyHabitCheck\(habit, action\.habitOp\)/);
  assert.match(app, /add_habit: "habits", check_habit: "habits"/);
});

test("Pulsinho: add_habit monta o hábito pelo jeito de falar", () => {
  const state = { habits: [habit({ id: "gym" })] };
  let n = 0;
  const ctx = { state, today: TODAY, makeId: () => `id${++n}`, channel: "app" };
  const add = (raw) => normalizeAction({ type: "add_habit", ...raw }, ctx);
  assert.match(add({ title: "academia" }).ask, /Você já tem o hábito “Academia”/);
  const med = add({ title: "Meditar", days: ["seg", "qua", "sex"], time: "07:00" }).action;
  assert.deepEqual(med.record.schedule, { type: "days", days: [1, 3, 5], times: 0 });
  assert.equal(med.record.reminder, "07:00");
  assert.equal(med.record.icon, "lotus");
  assert.equal(med.summary, "🌱 Hábito “Meditar” criado · seg · qua · sex · lembrete às 07:00");
  assert.deepEqual(add({ title: "Correr", timesPerWeek: 3 }).action.record.schedule, { type: "weekly", days: [], times: 3 });
  const pages = add({ title: "Ler páginas", target: 20, unit: "páginas" }).action.record;
  assert.equal(pages.kind, "count");
  assert.equal(pages.target, 20);
  assert.equal(pages.unit, "páginas");
  assert.deepEqual(add({ title: "tomar vitamina", days: "dias úteis" }).action.record.schedule.days, [1, 2, 3, 4, 5]);
  const nd = add({ title: "ficar sem delivery" }).action.record;
  assert.equal(nd.auto, "nospend");
  assert.equal(nd.categoryId, "alimentacao");
  const full = { habits: Array.from({ length: 20 }, (_, i) => habit({ id: `h${i}`, name: `Hábito ${i}` })) };
  assert.match(normalizeAction({ type: "add_habit", title: "Mais um" }, { ...ctx, state: full }).ask, /máximo/);
});

test("Pulsinho: contexto, regras e capacidades falam de hábitos", () => {
  const state = { habits: [
    habit({ id: "gym", reminder: "18:30", log: logOf(days(3)) }),
    { id: "nd", name: "Sem delivery", auto: "nospend", categoryId: "alimentacao", createdAt: "2026-12-01" },
  ] };
  const ctx = buildBrainContext(state, { now: { today: TODAY, weekday: "sexta-feira", time: "10:00" }, workspaceId: "personal" });
  assert.equal(ctx.desafiosDoMes, undefined);
  assert.deepEqual(ctx.habitos.lista[0], { id: "gym", nome: "Academia", tipo: "marcar feito", quando: "todo dia", lembrete: "18:30", hoje: "falta", sequencia: "3 dias", semana: "3 de 7 dias" });
  assert.match(ctx.habitos.lista[1].tipo, /^automático/);
  assert.equal(ctx.habitos.hoje, "1 de 2 feitos");
  const prompt = buildSystemPrompt({ name: "Ana", now: { today: TODAY, weekday: "sexta-feira", time: "10:00" }, channel: "whatsapp", context: ctx, categories: [] });
  assert.match(prompt, /HÁBITOS \(Planner → Hábitos/);
  assert.match(prompt, /check_habit: a pessoa conta que fez um hábito que EXISTE/);
  assert.match(prompt, /add_habit: "quero criar o hábito de ler"/);
  assert.doesNotMatch(prompt, /DESAFIOS|desafiosDoMes/);
  assert.match(read("api/_lib/pulsinhoBrain.js"), /days: \{ type: "array", items: \{ type: "string" \} \}, timesPerWeek: \{ type: "integer" \}, unit: \{ type: "string" \}/);
  assert.match(CAPABILITIES, /acompanho seus hábitos \(“fiz academia”, “bebi 2 copos”\)/);
});

test("WhatsApp: check-in sem IA antes do Pulsinho, ajuda com hábitos", () => {
  const webhook = read("api/whatsapp-webhook.js");
  const fast = webhook.indexOf("const habitReply = await tryHabitCheckin(fb, uid, rawText, today);");
  assert.ok(fast > 0 && fast < webhook.indexOf("const quickIntent = parseDeterministicIntent(rawText, today, categories);"), "antes da IA");
  assert.match(webhook, /async function tryHabitCheckin\(fb, uid, rawText, today\) \{[^]*?matchHabitCheckin\(text, habits\)[^]*?withUserData\(fb, uid, \(data\) => \{[^]*?applyHabitOp\(list\[index\], plan\.op\)[^]*?"habit_checkin"\);/);
  assert.match(webhook, /🌱 \*Hábitos\*\n"fiz academia" · "bebi 2 copos" · "li ontem" — marco na hora/);
  // quem lança num espaço compartilhado fica registrado (app e WhatsApp)
  assert.match(webhook, /workspaceId: workspace\.id, addedBy: uid \}/);
  assert.match(app, /function addedByStamp\(workspaceId\) \{\n  return workspaceId && workspaceId !== "personal" && currentUser\?\.uid \? \{ addedBy: currentUser\.uid \} : \{\};/);
  assert.equal((app.match(/\.\.\.addedByStamp\(activeWorkspaceId\)/g) || []).length, 2);
});

test("lembretes: na hora escolhida, o que falta às 21h e o domingo", () => {
  const sunday = "2026-12-13";
  const state = { habits: [
    habit({ id: "gym", reminder: "18:30", preset: "gym", log: logOf(days(6, sunday)) }),
    habit({ id: "water", name: "Beber água", kind: "count", target: 8, unit: "copos", preset: "water", log: { [sunday]: 3 } }),
    habit({ id: "read", name: "Ler 10 minutos", preset: "read", reminder: "21:00" }),
  ] };
  const at = (hour, minute) => buildHabitNotifications(state, sunday, { hour, minute }).map((n) => n.key);
  assert.deepEqual(at(18, 29), ["habitsWeek"]);
  assert.deepEqual(at(18, 35), ["habit_gym", "habitsWeek"]);
  assert.deepEqual(at(19, 31), ["habitsWeek"], "lembrete vale por 1 hora");
  assert.deepEqual(at(21, 5), ["habit_read", "habitsEvening", "habitsWeek"]);
  const evening = buildHabitNotifications(state, sunday, { hour: 21, minute: 5 }).find((n) => n.key === "habitsEvening");
  assert.equal(evening.plain, "ainda dá tempo hoje: Academia e Beber água (3 de 8). Pra marcar, me mande “fiz academia” que eu marco.", "Ler tem lembrete às 21h: não repete");
  assert.doesNotMatch(evening.plain, /\n/);
  // já marcado: sem lembrete
  const done = { habits: [habit({ id: "gym", reminder: "18:30", log: { [sunday]: 1 } })] };
  assert.deepEqual(buildHabitNotifications(done, sunday, { hour: 18, minute: 40 }).map((n) => n.key), ["habitsWeek"]);
  // frases sugeridas são entendidas pelo check-in rápido
  for (const preset of H.HABIT_PRESETS) {
    const h = H.normalizeHabit({ id: preset.key, name: preset.name, kind: preset.kind, target: preset.target, unit: preset.unit, preset: preset.key });
    assert.equal(H.matchHabitCheckin(checkinPhrase(h), [h])?.habit.id, preset.key, checkinPhrase(h));
  }
  // integração com o envio: hora marcada fura a janela do resumo; preferência desliga
  assert.equal(reminders.isTimedReminder("habit_gym"), true);
  assert.equal(reminders.isTimedReminder("habitsEvening"), false);
  assert.equal(reminders.cooldownHoursFor("habit_gym"), 0);
  assert.equal(prefsServer.notificationCategory("habitsWeek"), "habits");
  assert.equal(prefsServer.isNotificationEnabled({ habits: false }, "habit_gym"), false);
  const sent = reminders.buildNotifications({ ...state, notificationPrefs: { habits: false } }, sunday, new Date("2026-12-13T21:40:00Z"), "America/Sao_Paulo");
  assert.equal(sent.filter((n) => n.key.startsWith("habit")).length, 0);
  assert.match(app, /\{ key: "habits", icon: "check-circle", label: "Hábitos", hint: "Lembrete na hora de cada hábito, o que faltou às 21h e o resumo de domingo\." \}/);
  assert.match(extractFunction("highlightItem"), /startsWith\("habit:"\)[^]*setPlannerTab\("habits"\)/);
});

test("app: aba Hábitos, tela, detalhe e janela de criar", () => {
  assert.match(html, /<button type="button" role="tab" data-planner-tab="habits"><svg class="i"><use href="#i-check-circle"\/><\/svg><span>Hábitos<\/span><\/button>/);
  assert.match(html, /<section id="plannerHabits" class="hb-shell" aria-label="Hábitos">/);
  assert.doesNotMatch(html, /data-planner-tab="challenges"/);
  const render = extractFunction("renderPlannerHabits");
  assert.match(render, /Pequenos hábitos/);
  assert.match(render, /Para hoje <span>esta semana<\/span>/);
  assert.match(render, /Outros dias/);
  assert.match(extractFunction("hbTapCheck"), /actionLabel: "Desfazer"/);
  assert.match(extractFunction("hbTapCheck"), /celebrate\("Tudo feito hoje! 🎉"\)/);
  assert.match(extractFunction("hbDetailBodyHtml"), /Últimas 5 semanas/);
  assert.match(extractFunction("hbDetailBodyHtml"), /Toque num dia para corrigir\./);
  const sheet = extractFunction("openHabitSheet");
  assert.match(sheet, /Escolha um nome com pelo menos 2 letras|pelo menos 2/);
  assert.match(sheet, /HABIT_LIMIT/);
  // no computador o botão do topo vira "Novo hábito" (sem "+" repetido no cartão)
  assert.match(extractFunction("setPlannerTab"), /tab === "habits" \? "Novo hábito" : "Nova tarefa"/);
  assert.match(css, /@media \(min-width: 761px\) \{ \.hb-top \.hb-new \{ display: none; \} \}/);
  // remédio e sono já vêm com lembrete
  assert.equal(H.habitPreset("meds").reminder, "08:00");
  assert.equal(H.habitPreset("sleep").reminder, "22:30");
  assert.match(app, /reminder: p\.reminder \|\| "",/);
});

test("CSS dos hábitos: fora do orçamento, acessível e sem resto dos desafios", () => {
  assert.doesNotMatch(css, /\.dz[-\s.{]|has-alert/);
  for (const rule of [/\.hb-ring/, /\.hb-check\.is-on/, /\.hb-check--count/, /\.hb-cal-grid/, /\.hb-cal-title/, /\.hb-rem input\[type="time"\] \{ grid-column: 2 \/ -1;/]) assert.match(css, rule);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /\.hb-label \{ display: flex; align-items: center; justify-content: flex-start;/);
});

test("Plano de gastos: 'Quanto entra por mês' com uma borda só no foco", () => {
  const fin = read("src/finance-v2.css");
  assert.match(fin, /\.bb-b-money:focus-within \{ border-color: var\(--bd-primary\); box-shadow: 0 0 0 3px var\(--bd-focus\); \}/);
  assert.match(fin, /\.bb-b-money input,\n\.bb-b-money input:focus \{[^}]*border: 0 !important;[^}]*box-shadow: none !important;[^}]*background: transparent !important;/);
});

test("ícones: o '+' abre todos os ícones em grupos, com cor e nome falado", () => {
  const { HABIT_ICON_GROUPS, HABIT_ICONS, HABIT_EMOJI, normalizeHabit } = require("../api/_lib/habits.js");
  const html = read("src/index.html");
  assert.equal(HABIT_ICON_GROUPS.length, 5);
  for (const group of HABIT_ICON_GROUPS) assert.equal(group.icons.length, 12, `${group.label}: duas linhas cheias de 6`);
  assert.equal(new Set(HABIT_ICONS).size, HABIT_ICONS.length, "sem ícone repetido");
  const tones = app.match(/const HB_ICON_TONE = \{[\s\S]*?\n\};/)[0];
  const labels = app.match(/const HB_ICON_LABEL = \{[\s\S]*?\n\};/)[0];
  for (const icon of HABIT_ICONS) {
    assert.ok(html.includes(`<symbol id="i-${icon}" `), `desenho i-${icon} no sprite`);
    assert.ok(HABIT_EMOJI[icon], `emoji de ${icon} (WhatsApp)`);
    const key = new RegExp(`(^|[\\s{,])"?${icon.replace("-", "\\-")}"?:`);
    assert.match(tones, key, `cor sugerida de ${icon}`);
    assert.match(labels, key, `nome falado de ${icon}`);
  }
  // Ícones antigos seguem válidos (hábitos já salvos não mudam).
  for (const icon of ["leaf", "sun", "clock", "dumbbell"]) assert.equal(normalizeHabit({ id: "a", name: "Teste", icon }).icon, icon);
  assert.equal(normalizeHabit({ id: "a", name: "Teste", icon: "nao-existe" }).icon, "check-circle");
});

test("janela do hábito: 6 ícones rápidos + botão '+'; o seletor troca ícone e cor sem perder o formulário", () => {
  const form = extractFunction("hbFormHtml");
  assert.match(form, /\.slice\(0, HB_QUICK_COUNT\)/);
  assert.match(form, /data-hb-more aria-haspopup="dialog" aria-label="Mais ícones e cores"/);
  const picker = extractFunction("hbPickerHtml");
  assert.match(picker, /HABIT_TONES\.map/);
  assert.match(picker, /HABIT_ICON_GROUPS\.map/);
  assert.match(picker, /role="radiogroup"/);
  const sheet = extractFunction("openHabitSheet");
  // A cor acompanha o ícone até a pessoa escolher uma cor.
  assert.match(sheet, /draft\.toneSet = Boolean\(existing\) && existing\.tone !== /);
  assert.match(sheet, /if \(!draft\.toneSet\) draft\.tone = HB_ICON_TONE\[draft\.icon\]/);
  // Esc fecha só o seletor; ao voltar, o formulário é remontado com o que já foi digitado.
  assert.match(sheet, /if \(picker\) \{ event\.stopPropagation\(\); closePicker\(\); return; \}/);
  assert.match(sheet, /const openPicker = \(\) => \{\n    sync\(\);/);
  assert.match(css, /\.hb-sheet\.is-picking > \.modal-header, \.hb-sheet\.is-picking > \.modal-body \{ display: none; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.hb-picker \{ animation: none; \} \}/);
});
