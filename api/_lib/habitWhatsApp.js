"use strict";

// Hábitos no WhatsApp, sem IA (rápido e sem gastar mensagens do limite):
//   • "hábitos" / "meus hábitos"  → resumo de hoje + lista para marcar
//   • resposta a um lembrete       → "feito", "500", "pular"
//   • "pula a academia hoje"       → dia pulado (não quebra a sequência)
//   • botões depois de marcar      → Desfazer · +250 ml · Meus hábitos
// Aqui ficam só as partes puras (texto, botões, leitura das respostas);
// gravar no Firestore é com o webhook (withUserData).

const H = require("./habits");

const HABITS_COMMAND_RE = /^(?:meus |os meus |ver |ver meus |lista de |lista dos )?habitos(?: de hoje| do dia| hoje)?[!.?]*$/;
// Respostas curtas a um lembrete que acabou de tocar.
const DONE_REPLY_RE = /^(?:feito|feita|fiz|ja fiz|fiz sim|ja|pronto|pronta|concluido|concluida|terminei|done|ok feito|feito ja|ja feito|✅|✔️|☑️|👍|💪)[!.]*$/u;
const SKIP_REPLY_RE = /^(?:pular|pula|pulo|pule|pula hoje|pular hoje|hoje nao|hoje nao da|hoje nao vai dar|nao deu|nao vai dar|nao vou|folga|hoje e folga)[!.]*$/;
const AMOUNT_REPLY_RE = /^\+?\s*(\d{1,3}(?:\.\d{3})+|\d{1,6})\s*(ml|l|litro|litros|copo|copos|min|minuto|minutos|pagina|paginas|passo|passos|km|vez|vezes|serie|series)?[!.]*$/;

function plain(text) {
  return String(text || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
}

function isHabitsCommand(text) {
  return HABITS_COMMAND_RE.test(plain(text));
}

function minutesOf(time) {
  const [h, m] = String(time || "").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

// Hora e dia no fuso da pessoa (o webhook roda em UTC).
function userClock(timeZone, date = new Date()) {
  let zone = typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : "America/Sao_Paulo";
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(date); } catch { zone = "America/Sao_Paulo"; }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const v = (type) => parts.find((p) => p.type === type)?.value || "00";
  return { today: `${v("year")}-${v("month")}-${v("day")}`, hour: Number(v("hour")), minute: Number(v("minute")) };
}

// Lê uma resposta curta a um lembrete. pending vem de
// pendingHabitReminders (o mais recente primeiro).
// Um número sozinho ("500") só vale logo depois do lembrete (2 h) e se o
// último lembrete foi de um hábito de quantidade — "50" solto pode ser
// outra coisa (um gasto, uma opção de lista).
// → { kind: "done" | "amount" | "skip", habit, amount? } ou null
function parseReminderReply(text, pending, nowMinutes) {
  if (!Array.isArray(pending) || !pending.length) return null;
  const t = plain(text);
  if (!t || t.length > 40) return null;
  // "feito ✅", "✅" e "👍" valem como feito.
  const core = t.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").trim();
  if (DONE_REPLY_RE.test(core) || (!core && /[✅✔☑👍💪]/u.test(t))) return { kind: "done", habit: pending[0].habit };
  if (SKIP_REPLY_RE.test(t)) return { kind: "skip", habit: pending[0].habit };
  const m = t.match(AMOUNT_REPLY_RE);
  if (m) {
    const target = m[2] ? pending.find((p) => p.habit.kind === "count") : pending[0];
    if (!target || target.habit.kind !== "count") return null;
    if (!m[2] && Number.isFinite(nowMinutes) && nowMinutes - minutesOf(target.time) > 120) return null;
    // Com unidade, usa a conversão do check-in ("1 litro" num hábito de copos).
    const amount = m[2] ? H.matchHabitCheckin(`bebi ${t}`, [target.habit])?.amount ?? H.matchHabitCheckin(t, [target.habit])?.amount : Number(m[1].replace(/\./g, ""));
    if (!(amount >= 1 && amount <= H.HABIT_COUNT_MAX)) return null;
    return { kind: "amount", habit: target.habit, amount };
  }
  return null;
}

function stepLabel(habit) {
  return `+${H.formatHabitAmount(habit.step, habit.unit)}`.slice(0, 20);
}

// Botões depois de uma mudança. prev = { value, skip } do dia antes dela.
function resultButtons(habit, date, prev) {
  const buttons = [{ id: `hb:set:${habit.id}:${date}:${Math.max(0, Math.round(prev?.value || 0))}:${prev?.skip ? 1 : 0}`, title: "↩️ Desfazer" }];
  if (habit.kind === "count") buttons.push({ id: `hb:add:${habit.id}:${date}`, title: stepLabel(habit) });
  buttons.push({ id: "hb:list", title: "📋 Meus hábitos" });
  return buttons;
}

// Dia que existe no calendário (2026-02-30 não).
function realDay(date) {
  if (!H.isIsoDay(date)) return false;
  const d = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

// hb:list · hb:do:<id> · hb:add:<id>:<data> · hb:set:<id>:<data>:<valor>:<pulado>
function parseHabitButton(replyId) {
  const parts = String(replyId || "").split(":");
  if (parts[0] !== "hb") return null;
  if (parts[1] === "list") return { action: "list" };
  const id = parts[2] || "";
  if (!/^[\w-]{1,80}$/.test(id)) return null;
  if (parts[1] === "do") return { action: "do", id };
  const date = parts[3] || "";
  if (!realDay(date)) return null;
  if (parts[1] === "add") return { action: "add", id, date };
  if (parts[1] === "set") {
    const value = Number(parts[4]);
    if (!(Number.isInteger(value) && value >= 0 && value <= H.HABIT_COUNT_MAX)) return null;
    return { action: "set", id, date, value, skip: parts[5] === "1" };
  }
  return null;
}

// Resumo de hoje + linhas da lista (até 10, os que ainda faltam).
function habitsSummary(state, today) {
  const habits = H.normalizeHabits(state?.habits);
  if (!habits.length) {
    return { text: "Você ainda não tem hábitos 🌱\nMande, por exemplo: *cria o hábito beber 2 litros de água por dia* ou *academia seg, qua e sex às 18h*.", rows: [] };
  }
  const index = H.habitIndex(state || {});
  const sum = H.habitsToday(habits, today, index);
  const lines = [];
  const rows = [];
  for (const item of sum.items) {
    const habit = item.habit;
    if (!item.due && item.state !== "skip") continue;
    // ✅ é só para o que está feito; sem emoji próprio, um marcador neutro.
    const emoji = H.habitEmoji(habit) === "✅" ? "🔹" : H.habitEmoji(habit);
    const streak = H.habitStreak(habit, today, index);
    const fire = streak.count >= 2 ? ` · 🔥 ${streak.count}` : "";
    let line;
    if (item.state === "skip") line = `⏭️ ${habit.name} · pulado hoje`;
    else if (habit.auto) line = `${item.done ? "✅" : "⏳"} ${habit.name} · marca sozinho${item.done ? fire : ""}`;
    else if (habit.kind === "count") {
      line = `${item.done ? "✅" : emoji} ${habit.name} · ${item.value.toLocaleString("pt-BR")} de ${H.formatHabitAmount(habit.target, habit.unit)}${item.done ? fire : ""}`;
    } else line = `${item.done ? "✅" : "⬜"} ${habit.name}${item.done ? fire : ""}`;
    lines.push(line);
    if (!habit.auto && !item.done && item.state !== "skip" && rows.length < 10) {
      rows.push({
        id: `hb:do:${habit.id}`,
        title: `${emoji} ${habit.name}`.slice(0, 24),
        description: (habit.kind === "count"
          ? `${stepLabel(habit)} · agora ${item.value.toLocaleString("pt-BR")} de ${H.formatHabitAmount(habit.target, habit.unit)}`
          : "Marcar como feito").slice(0, 72),
      });
    }
  }
  const head = sum.due
    ? sum.done === sum.due ? `🎉 *Hoje: ${sum.done} de ${sum.due} hábitos — tudo feito!*` : `🌱 *Hoje: ${sum.done} de ${sum.due} hábitos*`
    : "🌱 *Nenhum hábito combinado para hoje* — dia de folga 😌";
  const others = habits.filter((h) => !h.paused && !sum.items.find((i) => i.habit.id === h.id && (i.due || i.state === "skip")));
  const tail = rows.length ? "Toque em *Marcar hábito* 👇 ou me conte do seu jeito (“bebi 500 ml”, “pula a academia hoje”)." : "";
  const off = others.length ? `Outros dias: ${others.slice(0, 4).map((h) => h.name).join(", ")}${others.length > 4 ? "…" : ""}.` : "";
  return { text: [head, lines.join("\n"), off, tail].filter(Boolean).join("\n\n"), rows };
}

module.exports = { userClock, isHabitsCommand, parseReminderReply, parseHabitButton, resultButtons, habitsSummary, stepLabel };
