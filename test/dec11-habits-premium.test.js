// Hábitos premium (11/dez): quantidade por toque, metas grandes (ml, passos),
// pular dia sem quebrar a sequência, até 3 lembretes e o entendimento de
// quantidades ("bebi 500ml", "meio litro", "meia hora").
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../api/_lib/habits");
const { normalizeAction, applyActionToState } = require("../api/_lib/pulsinhoActions");
const { planHabitSkip, applyHabitOp } = require("../api/_lib/habitActions");

const TODAY = "2026-12-11"; // sexta-feira
const days = (n, from = TODAY) => Array.from({ length: n }, (_, i) => H.addDays(from, -(i + 1)));
const logOf = (list, value = 1) => Object.fromEntries(list.map((d) => [d, value]));
const habit = (extra) => H.normalizeHabit({ id: "h", name: "Academia", icon: "dumbbell", kind: "check", schedule: { type: "daily" }, createdAt: "2026-10-01", log: {}, ...extra });
const water = (extra) => habit({ id: "w", name: "Beber água", icon: "droplet", kind: "count", target: 2000, unit: "ml", step: 250, ...extra });

test("quantidade: passo por toque, meta até 100.000 e chips rápidos", () => {
  const w = water();
  assert.equal(w.step, 250);
  assert.deepEqual(H.applyHabitCheck(w, { date: TODAY }), { [TODAY]: 250 }, "um toque soma o passo");
  assert.deepEqual(H.applyHabitCheck(w, { date: TODAY, delta: 500 }), { [TODAY]: 500 });
  assert.equal(habit({ kind: "count", target: 3, unit: "vezes", step: 9 }).step, 3, "passo nunca passa da meta");
  assert.equal(habit({ kind: "count", target: 8, unit: "copos" }).step, 1);
  assert.equal(habit({ kind: "count", target: 20000, unit: "passos" }).target, 20000);
  assert.deepEqual(H.habitQuickAmounts(w), [150, 250, 350, 500]);
  assert.equal(H.formatHabitAmount(2000, "ml"), "2.000 ml");
  assert.equal(H.formatHabitAmount(1, "copos"), "1 copo");
  assert.equal(H.formatHabitAmount(1, "páginas"), "1 página");
  assert.equal(H.formatHabitAmount(8000, "passos"), "8.000 passos");
});

test("até 3 lembretes, ordenados e sem repetir", () => {
  const h = habit({ reminders: ["18:00", "10:00", "14:00", "10:00", "21:00", "xx"] });
  assert.deepEqual(h.reminders, ["10:00", "14:00", "18:00"]);
  assert.equal(h.reminder, "10:00", "o primeiro continua em reminder (compatível)");
  assert.deepEqual(habit({ reminder: "07:30" }).reminders, ["07:30"], "hábitos antigos com um horário");
  assert.deepEqual(habit({ reminder: "", reminders: [] }).reminders, []);
  assert.deepEqual(H.normalizeHabit({ id: "n", name: "Sem delivery", auto: "nospend", reminder: "10:00", createdAt: TODAY }).reminders, [], "automático não lembra");
});

test("pular dia: não é falta, não quebra a sequência e some do 'hoje'", () => {
  const h = habit({ log: logOf(days(4)), skips: { [TODAY]: true } });
  assert.equal(H.habitDayState(h, TODAY, null), "skip");
  assert.equal(H.habitStreak(h, TODAY, null).count, 4);
  const yesterdaySkipped = habit({ log: logOf(days(3, H.addDays(TODAY, -1))), skips: { [H.addDays(TODAY, -1)]: true } });
  assert.equal(H.habitStreak(yesterdaySkipped, TODAY, null).count, 3, "ontem pulado não zera");
  assert.equal(H.habitsToday([h], TODAY, null).due, 0);
  assert.deepEqual(H.applyHabitSkip(h, { date: TODAY, skip: false }), {});
  assert.equal(H.habitDayState(habit({ log: { [TODAY]: 1 }, skips: { [TODAY]: true } }), TODAY, null), "done", "feito ganha do pulado");
});

test("texto: entende quantidade na unidade do hábito", () => {
  const ml = water();
  const cups = water({ unit: "copos", target: 8, step: 1 });
  const read = habit({ id: "r", name: "Ler", icon: "book", kind: "count", target: 20, unit: "minutos", step: 5 });
  const amt = (text, list) => H.matchHabitCheckin(text, list)?.amount;
  assert.equal(amt("bebi 500ml", [ml]), 500);
  assert.equal(amt("bebi 2 copos", [ml]), 500);
  assert.equal(amt("bebi 1,5 litro", [ml]), 1500);
  assert.equal(amt("bebi meio litro", [ml]), 500);
  assert.equal(amt("bebi agua", [ml]), 250);
  assert.equal(amt("bebi 500ml", [cups]), 2);
  assert.equal(amt("bebi 1 litro", [cups]), 4);
  assert.equal(amt("bebi um copo", [cups]), 1);
  assert.equal(amt("li meia hora", [read]), 30);
  assert.equal(amt("li 15 minutos", [read]), 15);
  assert.equal(amt("li", [read]), 5);
  const skip = H.matchHabitSkip("pula a academia hoje", [habit()]);
  assert.equal(skip.habit.id, "h");
  assert.equal(skip.offset, 0);
  assert.equal(H.matchHabitSkip("pulei academia ontem", [habit()]).offset, -1);
  assert.equal(H.matchHabitSkip("fiz academia", [habit()]), null);
});

test("Pulsinho: pular, lembretes e quantidade pelo passo", () => {
  const state = { habits: [habit({ id: "gym", log: logOf(days(5)) }), water({ id: "water" })], finances: [] };
  const ctx = { state, today: TODAY, makeId: () => "new", channel: "whatsapp", rawMessage: "x" };
  const skip = normalizeAction({ type: "check_habit", query: "academia", skip: true }, ctx);
  assert.equal(skip.ok, true);
  assert.equal(skip.action.summary, "⏭️ Academia: dia pulado hoje. Não conta como falta. A sequência de 5 dias continua 🔥");
  assert.deepEqual(skip.action.habitOp, { date: TODAY, skip: true });
  const saved = JSON.parse(JSON.stringify(state));
  assert.equal(applyActionToState(saved, skip.action).ok, true);
  assert.deepEqual(saved.habits[0].skips, { [TODAY]: 1 });
  assert.match(normalizeAction({ type: "check_habit", query: "academia", skip: false }, ctx).ask, /já valia/);
  const sip = normalizeAction({ type: "check_habit", query: "água" }, ctx);
  assert.deepEqual(sip.action.habitOp, { date: TODAY, delta: 250 }, "sem quantidade, soma o passo");
  assert.match(sip.action.summary, /250 de 2\.000 ml\. Faltam 1\.750 ml/);
  const rem = normalizeAction({ type: "edit_habit", query: "água", times: ["18:00", "10:00", "14:00"] }, ctx);
  assert.deepEqual(rem.action.patch.reminders, ["10:00", "14:00", "18:00"]);
  assert.equal(rem.action.patch.reminder, "10:00");
  assert.match(rem.action.summary, /lembretes às 10:00, 14:00 e 18:00/);
  const off = normalizeAction({ type: "edit_habit", query: "água", noReminder: true }, { ...ctx, state: { habits: [water({ id: "water", reminders: ["10:00"] })] } });
  assert.deepEqual(off.action.patch.reminders, []);
  assert.match(off.action.summary, /sem lembrete/);
  const add = normalizeAction({ type: "add_habit", title: "Beber água", target: 2000, unit: "ml", times: ["10:00", "15:00"] }, { ...ctx, state: { habits: [] } });
  assert.equal(add.action.record.step, 250);
  assert.deepEqual(add.action.record.reminders, ["10:00", "15:00"]);
  assert.match(add.action.summary, /Meta: 2\.000 ml por dia/);
  const done = habit({ log: { [TODAY]: 1 } });
  assert.equal(planHabitSkip(done, { habits: [done] }, { date: TODAY, today: TODAY }).changed, false);
  assert.deepEqual(applyHabitOp(habit(), { date: TODAY, skip: true }).skips, { [TODAY]: 1 });
});

test("app aplica o pular do Pulsinho", () => {
  const { appSource } = require("./helpers/app-source");
  const app = appSource();
  assert.match(app, /typeof action\.habitOp\.skip === "boolean"[^]{0,120}applyHabitSkip\(habit, action\.habitOp\)/);
});

test("lembretes: até 3 horários, texto com o progresso e respostas pendentes", () => {
  const { buildHabitReminders, pendingHabitReminders, checkinPhrase } = require("../api/_lib/habitMessages");
  const state = { habits: [water({ id: "water", reminders: ["10:00", "14:00", "18:00"], log: { [TODAY]: 750 } }), habit({ id: "gym", reminders: ["18:30"] })] };
  const at = (hour, minute) => buildHabitReminders(state, TODAY, { hour, minute });
  assert.deepEqual(at(9, 59), []);
  const ten = at(10, 5);
  assert.equal(ten.length, 1);
  assert.equal(ten[0].occurrence, `${TODAY}T10:00`, "cada horário tem a sua entrega");
  assert.equal(ten[0].title, "💧 Beber água");
  assert.equal(ten[0].body, "750 de 2.000 ml até agora, faltam 1.250 ml. Toque para somar 250 ml.");
  assert.equal(ten[0].plain, 'hora de "Beber água": 750 de 2.000 ml até agora, faltam 1.250 ml. Responda "feito" para somar 250 ml ou mande a quantidade (ex.: 350 ml).');
  assert.doesNotMatch(ten[0].plain, /\n|💧/);
  assert.deepEqual(ten[0].habit, { id: "water", kind: "count", step: 250, unit: "ml", date: TODAY });
  assert.equal(at(14, 30)[0].occurrence, `${TODAY}T14:00`);
  assert.deepEqual(at(18, 40).map((n) => n.key), ["habit_water", "habit_gym"]);
  assert.equal(at(18, 40)[1].occurrence, TODAY, "um horário só: mesma chave de antes");
  // já bateu a meta: os próximos horários não tocam
  const full = { habits: [water({ id: "water", reminders: ["10:00", "14:00"], log: { [TODAY]: 2000 } })] };
  assert.deepEqual(buildHabitReminders(full, TODAY, { hour: 14, minute: 1 }), []);
  // pulado: não lembra
  const skipped = { habits: [habit({ id: "gym", reminders: ["18:30"], skips: { [TODAY]: 1 } })] };
  assert.deepEqual(buildHabitReminders(skipped, TODAY, { hour: 18, minute: 31 }), []);
  // respostas: o lembrete mais recente que ainda vale
  assert.deepEqual(pendingHabitReminders(state, TODAY, { hour: 9, minute: 0 }), []);
  assert.deepEqual(pendingHabitReminders(state, TODAY, { hour: 15, minute: 0 }).map((p) => [p.habit.id, p.time]), [["water", "14:00"]]);
  assert.deepEqual(pendingHabitReminders(state, TODAY, { hour: 19, minute: 0 }).map((p) => p.habit.id), ["gym", "water"]);
  assert.deepEqual(pendingHabitReminders(state, TODAY, { hour: 23, minute: 59 }).map((p) => p.habit.id), ["gym", "water"], "18:30 ainda vale até 02:30");
  // frase sugerida para um hábito em ml é entendida
  const w = water();
  assert.equal(checkinPhrase(w), "bebi 250 ml");
  assert.equal(H.matchHabitCheckin(checkinPhrase(w), [w]).amount, 250);
});
