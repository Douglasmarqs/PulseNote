"use strict";

// Hábitos pelo Pulsinho (WhatsApp e chat do app). O modelo e as contas
// ficam em habits.js (espelho de src/habits.js), igual à tela.
//
//  • add_habit    cria um hábito ("quero criar o hábito de ler", "academia 3x por semana")
//  • check_habit  marca/soma/desmarca ("fiz academia", "bebi 2 copos", "desmarca a leitura")
//
// check_habit não leva o log inteiro como patch: leva só a operação
// (habitOp = { date, delta | value }). Quem aplica (servidor ou app) soma
// sobre o que está salvo naquela hora, para não apagar um toque recente.

const H = require("./habits");

const HABIT_TYPES = ["add_habit", "check_habit"];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_WORDS = [
  [0, ["dom", "domingo", "domingos"]],
  [1, ["seg", "segunda", "segundas", "2a"]],
  [2, ["ter", "terca", "tercas", "3a"]],
  [3, ["qua", "quarta", "quartas", "4a"]],
  [4, ["qui", "quinta", "quintas", "5a"]],
  [5, ["sex", "sexta", "sextas", "6a"]],
  [6, ["sab", "sabado", "sabados"]],
];
const NOSPEND_RE = /\b(sem|nao|zero)\b.*\b(delivery|ifood|restaurante|lanche|lanches|comer fora|fast food)\b/;

function arr(value) {
  return Array.isArray(value) ? value : [];
}

// "seg, qua e sex", ["segunda", "quarta"], "dias úteis", "fim de semana" → [1, 3, 5]
function parseDays(value) {
  const text = H.plainText(arr(value).length ? arr(value).join(" ") : value);
  if (!text) return [];
  if (/\bdias? ute(is|l)\b|\bsegunda a sexta\b/.test(text)) return [1, 2, 3, 4, 5];
  if (/\bfins? de semana\b/.test(text)) return [0, 6];
  const days = new Set();
  for (const token of text.split(" ")) {
    for (const [day, words] of DAY_WORDS) if (words.includes(token)) days.add(day);
    if (/^[0-6]$/.test(token) && arr(value).length) days.add(Number(token));
  }
  return [...days].sort((a, b) => a - b);
}

// Modelo pronto que combina com o nome ("academia" → ícone, cor e dias).
function guessPreset(name) {
  const text = H.plainText(name);
  const tokens = text.split(" ");
  let best = null;
  let bestScore = 0;
  for (const preset of H.HABIT_PRESETS) {
    let score = text === H.plainText(preset.name) ? 3 : 0;
    if (!score && arr(preset.words).some((w) => tokens.includes(w))) score = 2;
    if (!score && tokens.some((t) => t.length >= 5 && arr(preset.words).some((w) => w.length >= 5 && w.slice(0, 5) === t.slice(0, 5)))) score = 1;
    if (score > bestScore) { best = preset; bestScore = score; }
  }
  return best;
}

function streakText(streak) {
  if (!streak || streak.count < 2) return "";
  return streak.unit === "semana" ? `🔥 ${streak.count} semanas seguidas` : `🔥 ${streak.count} dias seguidos`;
}

function dayLabel(date, today) {
  if (date === today) return "";
  if (date === H.addDays(today, -1)) return " ontem";
  return ` em ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

function scheduleText(habit) {
  const label = H.habitScheduleLabel(habit);
  return habit.reminder ? `${label} · lembrete às ${habit.reminder}` : label;
}

// Resumo de hoje com o hábito já atualizado ("Hoje: 3 de 5 hábitos").
function todayLine(habits, today, index) {
  const t = H.habitsToday(habits.filter((h) => !h.paused), today, index);
  if (!t.due) return "";
  if (t.done === t.due) return "Tudo feito hoje! 🎉";
  return `Hoje: ${t.done} de ${t.due} ${t.due === 1 ? "hábito" : "hábitos"}.`;
}

// Acha o hábito pelo id ou pelo nome: igual > começa com > contém >
// palavras do modelo ("fiz academia" → Academia).
function findHabit(habits, raw) {
  const id = String(raw?.targetId || "").trim();
  if (id) {
    const byId = habits.find((h) => h.id === id);
    if (byId) return { status: "unique", item: byId };
  }
  const query = String(raw?.query || raw?.title || "").trim();
  const manual = habits.filter((h) => !h.paused);
  if (!query) {
    const own = manual.filter((h) => !h.auto);
    return own.length === 1 ? { status: "unique", item: own[0] } : { status: own.length ? "ambiguous" : "none", items: own.slice(0, 6) };
  }
  const key = H.plainText(query);
  const scored = manual.map((habit) => {
    const name = H.plainText(habit.name);
    let score = 0;
    if (name === key) score = 4;
    else if (name.startsWith(key) || key.startsWith(name)) score = 3;
    else if (name.includes(key) || (key.length >= 4 && key.includes(name))) score = 2;
    return { habit, score };
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  if (scored.length && (!scored[1] || scored[1].score < scored[0].score)) return { status: "unique", item: scored[0].habit };
  if (scored.length > 1) return { status: "ambiguous", items: scored.filter((s) => s.score === scored[0].score).map((s) => s.habit).slice(0, 6) };
  const match = H.matchHabitCheckin(query, manual);
  if (match) return { status: "unique", item: match.habit };
  return { status: "none", items: manual.slice(0, 8) };
}

function names(list) {
  const items = list.map((h) => h.name);
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

// Monta a operação e o texto de resposta de uma marcação. Usado pela ação
// da IA e pelo atalho do WhatsApp sem IA ("fiz academia").
// want: { done: true|false, amount?, absolute? }
function planHabitCheck(habit, state, { date, today, done = true, amount, absolute = false } = {}) {
  const before = H.habitDayValue(habit, date, null);
  let op;
  if (habit.kind === "count") {
    const n = Math.round(Number(amount) || 0);
    if (!done) op = n > 0 ? { date, delta: -n } : { date, value: 0 };
    else if (absolute && n >= 0) op = { date, value: n };
    else op = { date, delta: n > 0 ? n : 1 };
  } else op = { date, value: done ? 1 : 0 };
  const log = H.applyHabitCheck(habit, op);
  const after = { ...habit, log };
  const value = H.habitDayValue(after, date, null);
  const when = dayLabel(date, today);
  if (value.value === before.value) {
    const already = habit.kind === "count"
      ? `${habit.name}: ${value.value} de ${habit.target} ${habit.unit}${when || " hoje"}.`
      : `${habit.name}: ${done ? "já estava feito" : "não estava marcado"}${when || " hoje"} 👍`;
    return { changed: false, op, log, text: already };
  }
  const index = H.habitIndex(state || {});
  const habits = H.normalizeHabits(arr(state?.habits)).map((h) => (h.id === habit.id ? after : h));
  const streak = streakText(H.habitStreak(after, today, index));
  const tail = date === today ? todayLine(habits, today, index) : "";
  const emoji = H.habitEmoji(habit);
  let head;
  if (habit.kind === "count") {
    const left = Math.max(0, habit.target - value.value);
    if (!done || value.value < before.value) head = `↩️ ${habit.name}${when}: ${value.value} de ${habit.target} ${habit.unit}.`;
    // Já tinha batido a meta: não comemora de novo a cada copo.
    else if (before.done) head = `${emoji} ${habit.name}${when}: ${value.value} ${habit.unit} — passou da meta de ${habit.target}! 👏`;
    else if (value.done) head = `${emoji} ${habit.name}${when}: ${value.value} de ${habit.target} ${habit.unit} — meta do dia batida!${streak ? ` ${streak}.` : ""}`;
    else head = `${emoji} ${habit.name}${when}: ${value.value} de ${habit.target} ${habit.unit}. Faltam ${left}.`;
  } else {
    head = done
      ? `✅ ${habit.name}: feito${when}!${streak ? ` ${streak}.` : ""}`
      : `↩️ ${habit.name}: desmarquei${when || " hoje"}.`;
  }
  return { changed: true, op, log, text: [head, done ? tail : ""].filter(Boolean).join(" ") };
}

// ctx: { state, today, makeId, cleanText, fromAudio }
function normalizeHabitAction(type, raw, ctx) {
  const { state, today, makeId, cleanText } = ctx;
  const habits = H.normalizeHabits(arr(state?.habits));

  if (type === "add_habit") {
    const name = cleanText(raw.title || raw.name, 40);
    if (!name || name.length < 2) return { ok: false, ask: "Qual hábito você quer criar? Ex.: “academia seg, qua e sex”, “beber 8 copos de água por dia”." };
    if (habits.length >= H.HABIT_LIMIT) return { ok: false, ask: `Você já tem ${H.HABIT_LIMIT} hábitos — o máximo. Pause ou exclua algum em Planner → Hábitos.` };
    const twin = H.habitTwin(habits, name);
    if (twin) return { ok: false, ask: `Você já tem o hábito “${twin.name}” 👍 Pra marcar, é só me mandar “fiz ${H.plainText(twin.name)}”.` };
    const plainName = H.plainText(name);
    const preset = guessPreset(name);
    const nospend = NOSPEND_RE.test(plainName);
    const target = Math.round(Number(raw.target ?? raw.amount) || 0);
    const unit = cleanText(raw.unit, 16);
    const count = !nospend && (target >= 2 || (preset?.kind === "count" && !(target === 1)));
    const days = parseDays(raw.days);
    const times = Math.round(Number(raw.timesPerWeek) || 0);
    let schedule;
    if (days.length && days.length < 7) schedule = { type: "days", days };
    else if (times >= 1 && times <= 6) schedule = { type: "weekly", times };
    else if (days.length === 7 || times >= 7) schedule = { type: "daily" };
    else schedule = preset?.schedule ? { ...preset.schedule } : { type: "daily" };
    const reminder = !nospend && TIME_RE.test(String(raw.time || "")) ? raw.time : "";
    const order = habits.reduce((max, h) => Math.max(max, h.order || 0), 0) + 1;
    const record = H.normalizeHabit({
      id: makeId(),
      name: name.charAt(0).toLocaleUpperCase("pt-BR") + name.slice(1),
      icon: nospend ? "fork" : preset?.icon || "check-circle",
      tone: nospend ? "amber" : preset?.tone || H.HABIT_TONES[order % H.HABIT_TONES.length],
      kind: count ? "count" : "check",
      target: count ? (target >= 2 ? target : preset?.target || 8) : 1,
      unit: count ? unit || preset?.unit || "vezes" : "",
      auto: nospend ? "nospend" : "",
      categoryId: nospend ? "alimentacao" : "",
      schedule,
      reminder,
      log: {},
      createdAt: today,
      order,
      preset: nospend ? "nodelivery" : preset?.key || "",
      updatedAt: new Date().toISOString(),
    });
    if (!record) return { ok: false, ask: "Não consegui criar esse hábito. Tenta de novo com um nome curto?" };
    const how = record.auto
      ? "Marca sozinho: o dia conta se não tiver gasto com restaurante/delivery."
      : record.kind === "count" ? `Meta: ${record.target} ${record.unit} por dia.` : "";
    return {
      ok: true,
      action: {
        type, risk: "auto", record,
        summary: `🌱 Hábito “${record.name}” criado · ${scheduleText(record)}${how ? ` · ${how}` : ""}`,
      },
    };
  }

  if (type === "check_habit") {
    if (!habits.length) return { ok: false, ask: "Você ainda não tem hábitos. Quer criar um? Ex.: “cria o hábito academia seg, qua e sex”." };
    const found = findHabit(habits, raw);
    if (found.status === "ambiguous") return { ok: false, ask: `Qual hábito? ${found.items.map((h, i) => `${i + 1}) ${h.name}`).join(" · ")}` };
    if (found.status !== "unique") {
      const label = cleanText(raw.query || raw.title, 40);
      return { ok: false, ask: `Não achei o hábito${label ? ` “${label}”` : ""}. Seus hábitos: ${names(habits.filter((h) => !h.paused).slice(0, 8))}.` };
    }
    const habit = found.item;
    if (habit.auto) return { ok: false, ask: `“${habit.name}” marca sozinho pelo que você já lança no app — não precisa marcar 😉` };
    let date = H.isIsoDay(raw.date) ? raw.date : today;
    if (date > today || date < H.addDays(today, -7)) date = today;
    const plan = planHabitCheck(habit, state, {
      date, today, done: raw.done !== false, amount: raw.amount ?? raw.value, absolute: raw.mode === "absolute",
    });
    if (!plan.changed) return { ok: false, ask: plan.text };
    return {
      ok: true,
      action: {
        type, risk: "auto", targetId: habit.id, targetTitle: habit.name,
        habitOp: plan.op, patch: { log: plan.log }, previous: { log: habit.log },
        summary: plan.text,
      },
    };
  }
  return { ok: false };
}

// Aplica uma marcação no registro salvo (servidor). Devolve o registro novo
// ou null se não der (hábito automático, sem data).
function applyHabitOp(record, op) {
  const habit = H.normalizeHabit(record);
  if (!habit || habit.auto || !op || !H.isIsoDay(op.date)) return null;
  return { ...record, log: H.applyHabitCheck(habit, op), updatedAt: new Date().toISOString() };
}

module.exports = { HABIT_TYPES, normalizeHabitAction, planHabitCheck, applyHabitOp, parseDays, guessPreset, findHabit };
