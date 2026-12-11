"use strict";

// Hábitos pelo WhatsApp de ponta a ponta (Firestore e Meta simulados):
// "hábitos" → lista, resposta ao lembrete, pular, check-in com botões,
// Desfazer, +250 ml e botões antigos/inválidos.
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../api/_lib/habitWhatsApp");
const H = require("../api/_lib/habits");
const { sendPush } = require("../api/_lib/pushSend");

const hook = require("../api/whatsapp-webhook")._test;

function pad(n) { return String(n).padStart(2, "0"); }

function setup(habits, extra = {}) {
  const clock = W.userClock("America/Sao_Paulo");
  const now = clock.hour * 60 + clock.minute;
  const at = Math.max(0, now - 5);
  const rem = `${pad(Math.floor(at / 60))}:${pad(at % 60)}`;
  const doc = { data: { timeZone: "America/Sao_Paulo", habits: habits(rem, clock.today), ...extra } };
  const ref = { get: async () => ({ exists: true, data: () => doc }) };
  const fb = {
    firestore: () => ({
      collection: () => ({ doc: () => ref }),
      runTransaction: async (fn) => fn({
        get: async (r) => (r === ref ? { exists: true, data: () => JSON.parse(JSON.stringify(doc)) } : { exists: false }),
        set: (_r, value) => { doc.data = value.data; },
        create: () => {},
      }),
    }),
  };
  const sent = [];
  global.fetch = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({}) };
  };
  return { fb, doc, sent, today: clock.today, rem };
}

const water = (rem) => ({ id: "w", name: "Beber água", kind: "count", target: 2000, unit: "ml", step: 250, icon: "water", reminders: [rem], log: {} });
const gym = (rem) => ({ id: "g", name: "Academia", icon: "gym", reminders: [rem], log: {} });

test("utilitários: relógio no fuso da pessoa e número solto só logo após o lembrete", () => {
  assert.deepEqual(W.userClock("America/Sao_Paulo", new Date("2026-12-11T02:30:00Z")), { today: "2026-12-10", hour: 23, minute: 30 });
  assert.equal(W.userClock("zona/errada", new Date("2026-12-11T15:00:00Z")).hour, 12);
  const w = H.normalizeHabits([water("10:00")])[0];
  const g = H.normalizeHabits([gym("18:00")])[0];
  assert.equal(W.parseReminderReply("500", [{ habit: w, time: "10:00" }], 10 * 60 + 30).amount, 500);
  assert.equal(W.parseReminderReply("500", [{ habit: w, time: "10:00" }], 13 * 60), null, "3 h depois: número solto não é do hábito");
  assert.equal(W.parseReminderReply("500 ml", [{ habit: w, time: "10:00" }], 13 * 60).amount, 500, "com unidade vale");
  assert.equal(W.parseReminderReply("500", [{ habit: g, time: "18:00" }, { habit: w, time: "10:00" }], 18 * 60 + 5), null, "último lembrete foi da academia");
  assert.equal(W.parseReminderReply("feito", [{ habit: g, time: "18:00" }]).kind, "done");
  assert.equal(W.parseReminderReply("hoje não", [{ habit: g, time: "18:00" }]).kind, "skip");
  assert.equal(W.parseReminderReply("ok", [{ habit: g, time: "18:00" }]), null);
});

test("botões: ids curtos, títulos até 20 e leitura segura", () => {
  const w = H.normalizeHabits([water("10:00")])[0];
  const buttons = W.resultButtons(w, "2026-12-11", { value: 750, skip: false });
  assert.deepEqual(buttons.map((b) => b.title), ["↩️ Desfazer", "+250 ml", "📋 Meus hábitos"]);
  assert.ok(buttons.every((b) => b.title.length <= 20 && b.id.length <= 256));
  assert.deepEqual(W.parseHabitButton(buttons[0].id), { action: "set", id: "w", date: "2026-12-11", value: 750, skip: false });
  assert.deepEqual(W.parseHabitButton("hb:add:w:2026-12-11"), { action: "add", id: "w", date: "2026-12-11" });
  assert.equal(W.parseHabitButton("hb:set:w:2026-13-40:1:0"), null);
  assert.equal(W.parseHabitButton("hb:set:w:2026-12-11:-5:0"), null);
  assert.equal(W.parseHabitButton("hb:do:../x"), null);
  assert.equal(W.parseHabitButton("fin:edit:1"), null);
});

test("\"hábitos\" manda o resumo com lista interativa", async () => {
  const { fb, sent } = setup((rem) => [water(rem), gym(rem)]);
  assert.equal(await hook.tryHabitWhatsApp(fb, "u1", "5511999999999", "Meus hábitos"), true);
  assert.equal(sent.length, 1);
  const msg = sent[0];
  assert.equal(msg.interactive.type, "list");
  assert.match(msg.interactive.body.text, /Hoje: 0 de 2 hábitos/);
  assert.equal(msg.interactive.action.button, "Marcar hábito");
  assert.deepEqual(msg.interactive.action.sections[0].rows.map((r) => r.id), ["hb:do:w", "hb:do:g"]);
  assert.ok(msg.interactive.action.sections[0].rows.every((r) => r.title.length <= 24 && (r.description || "").length <= 72));
  // ✅ só para o que está feito, mesmo com ícone sem emoji
  assert.doesNotMatch(msg.interactive.body.text, /✅/);
  assert.ok(msg.interactive.action.sections[0].rows.every((r) => !r.title.includes("✅")));
});

test("resposta \"feito\" ao lembrete marca, com Desfazer; Desfazer volta", async () => {
  const { fb, doc, sent, today } = setup((rem) => [gym(rem)]);
  assert.equal(await hook.tryHabitWhatsApp(fb, "u1", "5511999999999", "feito ✅"), true);
  assert.equal(doc.data.habits[0].log[today], 1);
  const msg = sent.at(-1);
  assert.equal(msg.interactive.type, "button");
  const undo = msg.interactive.action.buttons[0].reply;
  assert.equal(undo.title, "↩️ Desfazer");
  assert.equal(await hook.handleHabitButton(fb, "u1", "5511999999999", undo.id), true);
  assert.ok(!(Number(doc.data.habits[0].log[today]) > 0));
  assert.match(sent.at(-1).interactive.body.text, /Desfeito\. Academia hoje: não marcado/);
  assert.ok(!sent.at(-1).interactive.action.buttons.some((b) => b.reply.id.startsWith("hb:set:")), "sem desfazer o desfazer");
});

test("quantidade: \"500\" soma, +250 soma, pular e check-in", async () => {
  const { fb, doc, sent, today } = setup((rem) => [water(rem), gym("06:00")]);
  await hook.tryHabitWhatsApp(fb, "u1", "p", "500");
  assert.equal(doc.data.habits[0].log[today], 500);
  assert.match(sent.at(-1).interactive.body.text, /500 de 2\.000 ml/);
  const plus = sent.at(-1).interactive.action.buttons.find((b) => b.reply.title === "+250 ml").reply;
  await hook.handleHabitButton(fb, "u1", "p", plus.id);
  assert.equal(doc.data.habits[0].log[today], 750);
  await hook.handleHabitButton(fb, "u1", "p", "hb:do:w");
  assert.equal(doc.data.habits[0].log[today], 1000);

  assert.equal(await hook.tryHabitWhatsApp(fb, "u1", "p", "pula a academia hoje"), true);
  assert.equal(doc.data.habits[1].skips[today], 1);
  assert.match(sent.at(-1).interactive.body.text, /dia pulado hoje/);
  assert.equal(await hook.tryHabitWhatsApp(fb, "u1", "p", "fiz academia"), true);
  assert.equal(doc.data.habits[1].log[today], 1);
  assert.equal(doc.data.habits[1].skips?.[today], undefined, "feito tira o pulado");

  // botão de dia futuro ou muito antigo não mexe
  await hook.handleHabitButton(fb, "u1", "p", `hb:add:w:${H.addDays(today, 1)}`);
  await hook.handleHabitButton(fb, "u1", "p", `hb:add:w:${H.addDays(today, -30)}`);
  assert.equal(doc.data.habits[0].log[today], 1000);
  assert.match(sent.at(-1).text.body, /últimos 7 dias/);
  // hábito apagado
  await hook.handleHabitButton(fb, "u1", "p", "hb:do:sumiu");
  assert.match(sent.at(-1).text.body, /não existe mais/);
  // frase que não é de hábito segue para a IA
  assert.equal(await hook.tryHabitWhatsApp(fb, "u1", "p", "gastei 30 no almoço"), false);
  assert.equal(await hook.tryHabitWhatsApp(fb, "u1", "p", "como estão meus hábitos?"), false);
});

test("lista cai para texto se a Meta recusar", async () => {
  const { fb, sent } = setup((rem) => [gym(rem)]);
  let first = true;
  global.fetch = async (_u, init) => {
    sent.push(JSON.parse(init.body));
    if (first) { first = false; return { ok: false, status: 400, json: async () => ({}) }; }
    return { ok: true, json: async () => ({}) };
  };
  await hook.tryHabitWhatsApp(fb, "u1", "p", "hábitos");
  assert.equal(sent.at(-1).type, "text");
  assert.match(sent.at(-1).text.body, /Hoje: 0 de 1/);
  assert.match(sent.at(-1).text.body, /Me conte do seu jeito/);
  assert.doesNotMatch(sent.at(-1).text.body, /Toque em/);
});

test("ajuda e boas-vindas ensinam o novo jeito", () => {
  assert.match(hook.HELP_MESSAGE, /"hábitos" — mostro o dia e você marca pela lista/);
  assert.match(hook.HELP_MESSAGE, /Lembrete tocou\? Responda "feito", a quantidade \("350 ml"\) ou "pular"/);
  assert.match(hook.HELP_MESSAGE, /"me lembra de beber água às 10, 14 e 18"/);
});

test("push do lembrete leva o hábito e o texto do botão", async () => {
  const calls = [];
  const fb = { messaging: () => ({ sendEachForMulticast: async (m) => { calls.push(m); return { responses: [{ success: true }], successCount: 1, failureCount: 0 }; } }) };
  await sendPush(fb, ["t"], { title: "Beber água", body: "x", tag: "habit-w", habit: { id: "w", kind: "count", step: 250, unit: "ml", date: "2026-12-11" } });
  await sendPush(fb, ["t"], { title: "Água", body: "x", tag: "habit-c", habit: { id: "c", kind: "count", step: 1, unit: "copos", date: "2026-12-11" } });
  await sendPush(fb, ["t"], { title: "Academia", body: "x", tag: "habit-g", habit: { id: "g", kind: "check", date: "2026-12-11" } });
  await sendPush(fb, ["t"], { title: "Tarefa", body: "x", tag: "task-1" });
  assert.deepEqual([calls[0].data.habitId, calls[0].data.habitDate, calls[0].data.actionTitle], ["w", "2026-12-11", "+250 ml"]);
  assert.equal(calls[1].data.actionTitle, "+1 copo");
  assert.equal(calls[2].data.actionTitle, "Feito ✓");
  assert.equal(calls[3].data.habitId, undefined);
  assert.ok(Object.values(calls[0].data).every((v) => typeof v === "string"), "FCM só aceita texto");
});
