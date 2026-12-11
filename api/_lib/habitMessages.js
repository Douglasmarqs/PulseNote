"use strict";

// Avisos dos Hábitos (push e WhatsApp), montados em send-reminders.js.
// O cálculo é o mesmo da tela (./habits, espelho de src/habits.js).
//   • buildHabitReminders     → em cada horário escolhido (até 3), se ainda não marcou
//   • pendingHabitReminders   → lembretes que já tocaram e aceitam "feito"/"500"/"pular"
//   • buildHabitsEvening      → 21h: o que ainda falta hoje (um aviso só)
//   • buildHabitsWeek         → domingo a partir das 18h: como foi a semana
// "plain" entra no modelo do WhatsApp: uma linha só, continuando a frase.

const H = require("./habits");

const EVENING_HOUR = 21;
const WEEK_HOUR = 18;
// Lembrete marcado a partir desta hora já cobre a noite: não repete às 21h.
const LATE_REMINDER = "20:00";

function money(value) {
  const n = Math.round(Number(value) || 0);
  return `R$ ${n.toLocaleString("pt-BR")}`;
}

function joinNames(items) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

// Como marcar pelo WhatsApp, numa frase que o check-in rápido entende
// (testado em test/habits-server.test.js).
const PRESET_PHRASE = {
  gym: "fiz academia", read: "li hoje", meds: "tomei o remédio", meditate: "meditei", walk: "caminhei",
  study: "estudei", sleep: "dormi cedo", floss: "passei fio dental",
};
function checkinPhrase(habit) {
  if (habit.kind === "count") {
    if (habit.preset === "water" || /copo|ml|litro/.test(H.plainText(habit.unit))) return `bebi ${H.formatHabitAmount(H.habitQuickAmounts(habit)[1] || habit.step, habit.unit)}`;
    return `${H.plainText(habit.name)} ${habit.step}`;
  }
  return PRESET_PHRASE[habit.preset] || `fiz ${H.plainText(habit.name)}`;
}
function checkinHint(habit) {
  return `me mande “${checkinPhrase(habit)}” que eu ${habit.kind === "count" ? "somo" : "marco"}`;
}

function minutesOf(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return h * 60 + m;
}

// Lembretes de hoje que já tocaram e ainda valem para uma resposta curta
// ("feito", "500", "pular"): até 8 h depois do horário, hábito ainda em
// aberto. O mais recente primeiro.
const REPLY_WINDOW_MIN = 8 * 60;
function pendingHabitReminders(state, todayIso, local) {
  const habits = H.normalizeHabits(state?.habits);
  if (!habits.length) return [];
  const index = H.habitIndex(state || {});
  const today = H.habitsToday(habits, todayIso, index);
  const now = local.hour * 60 + local.minute;
  const list = [];
  for (const item of today.items) {
    const habit = item.habit;
    if (habit.auto || !item.due || item.done || item.state !== "open") continue;
    const rang = habit.reminders.filter((t) => minutesOf(t) <= now && now - minutesOf(t) < REPLY_WINDOW_MIN);
    if (rang.length) list.push({ habit, value: item.value, time: rang[rang.length - 1] });
  }
  return list.sort((a, b) => b.time.localeCompare(a.time));
}

// local: { hour, minute } no fuso da pessoa. Cada horário (até 3) é um
// aviso próprio, que só sai se o hábito ainda não foi feito.
function buildHabitReminders(state, todayIso, local) {
  const habits = H.normalizeHabits(state?.habits);
  if (!habits.length) return [];
  const index = H.habitIndex(state || {});
  const today = H.habitsToday(habits, todayIso, index);
  const now = local.hour * 60 + local.minute;
  const results = [];
  for (const item of today.items) {
    const habit = item.habit;
    if (!habit.reminders.length || habit.auto || !item.due || item.done || item.state !== "open") continue;
    const time = habit.reminders.find((t) => { const diff = now - minutesOf(t); return diff >= 0 && diff < 60; });
    if (!time) continue;
    const text = H.habitReminderText(habit, item.value);
    results.push({
      key: `habit_${habit.id}`,
      occurrence: habit.reminders.length > 1 ? `${todayIso}T${time}` : todayIso,
      title: text.title,
      body: text.body,
      plain: text.plain,
      tag: `habit-${habit.id}`,
      view: "planner",
      itemId: `habit:${habit.id}`,
      habit: { id: habit.id, kind: habit.kind, step: habit.step, unit: habit.unit, date: todayIso },
    });
  }
  return results;
}

function buildHabitsEvening(state, todayIso, local) {
  if (local.hour !== EVENING_HOUR) return null;
  const habits = H.normalizeHabits(state?.habits);
  if (!habits.length) return null;
  const index = H.habitIndex(state || {});
  const today = H.habitsToday(habits, todayIso, index);
  const open = today.items.filter((item) => item.due && !item.done && item.state === "open"
    && !item.habit.reminders.some((t) => t >= LATE_REMINDER));
  if (!open.length) return null;
  const label = (item) => (item.habit.kind === "count" ? `${item.habit.name} (${item.value.toLocaleString("pt-BR")} de ${H.formatHabitAmount(item.habit.target, item.habit.unit)})` : item.habit.name);
  const names = joinNames(open.slice(0, 4).map(label)) + (open.length > 4 ? ` e mais ${open.length - 4}` : "");
  const done = today.done;
  return {
    key: "habitsEvening",
    occurrence: todayIso,
    title: open.length === 1 ? "Falta 1 hábito hoje" : `Faltam ${open.length} hábitos hoje`,
    body: `${names}.${done ? ` Você já fez ${done} de ${today.due}.` : ""}`,
    plain: `ainda dá tempo hoje: ${names}.${done ? ` Você já fez ${done} de ${today.due}.` : ""} Pra marcar, ${checkinHint(open[0].habit)}.`,
    tag: "habits-evening",
    view: "planner",
    itemId: "habit:",
  };
}

function buildHabitsWeek(state, todayIso, local) {
  if (H.weekdayOf(todayIso) !== 0 || local.hour < WEEK_HOUR) return null;
  const habits = H.normalizeHabits(state?.habits);
  if (!habits.length) return null;
  const weekStart = H.weekStartOf(todayIso);
  const index = H.habitIndex(state || {});
  const rows = H.habitsWeekReport(habits, weekStart, index);
  if (!rows.length) return null;
  const planned = rows.reduce((sum, row) => sum + row.planned, 0);
  const done = rows.reduce((sum, row) => sum + row.done, 0);
  const pct = planned ? Math.round((done / planned) * 100) : 0;
  const full = rows.filter((row) => row.done >= row.planned).map((row) => row.habit.name);
  const best = rows.slice().sort((a, b) => b.done / b.planned - a.done / a.planned)[0];
  const savings = habits.filter((h) => h.auto === "nospend" && !h.paused)
    .map((h) => H.habitNoSpendWeek(h, todayIso, index)).filter((w) => w && w.saved >= 20);
  const saved = savings.reduce((sum, w) => sum + w.saved, 0);
  const parts = [`${done} de ${planned} combinados feitos (${pct}%)`];
  if (full.length) parts.push(`${joinNames(full.slice(0, 3))}${full.length > 3 ? ` e mais ${full.length - 3}` : ""} ${full.length === 1 ? "fechou" : "fecharam"} a semana`);
  else if (best && best.done) parts.push(`o melhor foi ${best.habit.name} (${best.done} de ${best.planned})`);
  if (saved >= 20) parts.push(`uns ${money(saved)} a menos com restaurante/delivery`);
  const cheer = pct >= 80 ? "Semana incrível! 🔥" : pct >= 50 ? "Boa semana! 💪" : "Segunda começa outra — um passo de cada vez. 🌱";
  return {
    key: "habitsWeek",
    occurrence: weekStart,
    title: "Sua semana de hábitos",
    body: `${parts.join(" · ")}. ${cheer}`,
    plain: `sua semana de hábitos: ${parts.join("; ")}. ${cheer}`,
    tag: "habits-week",
    view: "planner",
    itemId: "habit:",
  };
}

function buildHabitNotifications(state, todayIso, local) {
  const results = buildHabitReminders(state, todayIso, local);
  const evening = buildHabitsEvening(state, todayIso, local);
  if (evening) results.push(evening);
  const week = buildHabitsWeek(state, todayIso, local);
  if (week) results.push(week);
  return results;
}

module.exports = { buildHabitNotifications, buildHabitReminders, buildHabitsEvening, buildHabitsWeek, checkinPhrase, pendingHabitReminders };
