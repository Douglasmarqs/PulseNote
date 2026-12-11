"use strict";

// Desafios (substituem o "Foco da semana" das Metas no Planner).
// O progresso é calculado com o que a pessoa já registra no app —
// lançamentos e tarefas concluídas. Ninguém aperta + ou −.
// Espelha src/challenges.js (o navegador usa módulos ES) — manter as duas
// em sincronia; o teste dec11-challenges confere que o corpo é o mesmo.
//
// Tipos:
//   spend   → gastar até R$ X no mês (numa categoria ou em tudo)
//   save    → fechar o mês com sobra de R$ X (receitas − despesas)
//   nospend → N dias do mês sem gastar com uma categoria
//   tasks   → concluir N tarefas por semana

const CHALLENGE_KINDS = ["spend", "save", "nospend", "tasks"];

function isoParts(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  return { y, m, d };
}

function pad(n) { return String(n).padStart(2, "0"); }

function isoFromDate(date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function addDays(iso, days) {
  const { y, m, d } = isoParts(iso);
  return isoFromDate(new Date(Date.UTC(y, m - 1, d + days)));
}

function monthInfo(today) {
  const { y, m, d } = isoParts(today);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { monthKey: `${y}-${pad(m)}`, day: d, daysInMonth, daysLeft: daysInMonth - d + 1 };
}

function previousMonthKey(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
}

function daysInMonthKey(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// Semana de segunda a domingo que contém o dia.
function weekDays(today) {
  const { y, m, d } = isoParts(today);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 0 = segunda
  const monday = addDays(today, -weekday);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

function inWorkspace(item, workspaceId) {
  return (item?.workspaceId || "personal") === (workspaceId || "personal");
}

function categoryOf(item) {
  return item?.category || item?.categoryId || "";
}

function monthEntries(finances, monthKey, workspaceId) {
  return (Array.isArray(finances) ? finances : []).filter((f) => String(f?.date || "").startsWith(monthKey) && inWorkspace(f, workspaceId));
}

function spentIn(entries, categoryId) {
  return entries
    .filter((f) => f.type === "despesa" && (!categoryId || categoryOf(f) === categoryId))
    .reduce((sum, f) => sum + (Number(f.amount) || 0), 0);
}

function balanceOf(entries) {
  return entries.reduce((sum, f) => sum + (f.type === "receita" ? 1 : f.type === "despesa" ? -1 : 0) * (Number(f.amount) || 0), 0);
}

function daysWithSpend(entries, categoryId) {
  return new Set(entries.filter((f) => f.type === "despesa" && (!categoryId || categoryOf(f) === categoryId)).map((f) => String(f.date).slice(0, 10)));
}

function tasksDoneOn(tasks, isoDays) {
  const wanted = new Set(isoDays);
  return (Array.isArray(tasks) ? tasks : []).filter((t) => t && wanted.has(String(t.completedAt || "").slice(0, 10)));
}

function round2(value) { return Math.round(value * 100) / 100; }

// Resultado de um mês fechado (para a sequência "3 meses seguidos").
function monthMet(ch, finances, monthKey) {
  const entries = monthEntries(finances, monthKey, ch.workspaceId);
  const target = Number(ch.target) || 0;
  if (ch.kind === "spend") return spentIn(entries, ch.categoryId) <= target;
  if (ch.kind === "save") return balanceOf(entries) >= target;
  if (ch.kind === "nospend") return daysInMonthKey(monthKey) - daysWithSpend(entries, ch.categoryId).size >= target;
  return false;
}

// Quantos períodos seguidos (antes do atual) o desafio foi cumprido,
// contando só a partir de quando ele foi criado.
function streakFor(ch, data, today) {
  const created = String(ch.createdAt || "").slice(0, 10) || today;
  let streak = 0;
  if (ch.kind === "tasks") {
    let monday = weekDays(today)[0];
    for (let i = 0; i < 52; i += 1) {
      monday = addDays(monday, -7);
      const sunday = addDays(monday, 6);
      if (sunday < created) break;
      const days = Array.from({ length: 7 }, (_, k) => addDays(monday, k));
      if (tasksDoneOn(data.tasks, days).length >= (Number(ch.target) || 0)) streak += 1;
      else break;
    }
    return streak;
  }
  let monthKey = monthInfo(today).monthKey;
  for (let i = 0; i < 24; i += 1) {
    monthKey = previousMonthKey(monthKey);
    if (`${monthKey}-${pad(daysInMonthKey(monthKey))}` < created) break;
    if (monthMet(ch, data.finances, monthKey)) streak += 1;
    else break;
  }
  return streak;
}

// Progresso do desafio hoje.
// status: "ok" (no ritmo) | "warn" (atenção) | "over" (estourou / não dá
// mais) | "done" (cumprido). pace: onde deveria estar hoje (0–1).
function challengeProgress(ch, data = {}, today) {
  const kind = CHALLENGE_KINDS.includes(ch?.kind) ? ch.kind : "spend";
  const target = Math.max(0, Number(ch?.target) || 0);
  const month = monthInfo(today);
  const pace = month.day / month.daysInMonth;
  const base = { kind, target, today, monthKey: month.monthKey, daysLeft: month.daysLeft, pace, streak: streakFor({ ...ch, kind }, data, today) };

  if (kind === "spend") {
    const entries = monthEntries(data.finances, month.monthKey, ch.workspaceId);
    const spentSoFar = spentIn(entries.filter((f) => String(f.date) <= today), ch.categoryId);
    const value = round2(spentIn(entries, ch.categoryId));
    const projected = month.day >= 5 ? round2((spentSoFar / month.day) * month.daysInMonth + (value - spentSoFar)) : value;
    const perDay = round2(Math.max(0, target - value) / month.daysLeft);
    const status = value > target ? "over" : month.day >= 7 && projected > target * 1.1 && value / (target || 1) > pace + 0.1 ? "warn" : "ok";
    return { ...base, value, pct: target ? value / target : 0, projected, perDay, remaining: round2(Math.max(0, target - value)), status };
  }

  if (kind === "save") {
    const value = round2(balanceOf(monthEntries(data.finances, month.monthKey, ch.workspaceId)));
    const status = value >= target ? "done" : value >= target * pace ? "ok" : "warn";
    return { ...base, value, pct: target ? Math.max(0, value) / target : 0, remaining: round2(Math.max(0, target - value)), perDay: round2(Math.max(0, target - value) / month.daysLeft), status };
  }

  if (kind === "nospend") {
    const spentDays = daysWithSpend(monthEntries(data.finances, month.monthKey, ch.workspaceId).filter((f) => String(f.date) <= today), ch.categoryId);
    const value = month.day - spentDays.size; // dias até hoje sem gastar
    const best = value + (month.daysInMonth - month.day); // se não gastar mais
    const spentToday = spentDays.has(today);
    // Dias que já passaram sem gasto não se perdem: bateu o número, cumpriu.
    const status = value >= target ? "done"
      : best < target ? "over"
      : value >= target * pace ? "ok" : "warn";
    return { ...base, value, pct: target ? value / target : 0, best, slack: Math.max(0, best - target), spentToday, remaining: Math.max(0, target - value), status };
  }

  // tasks
  const days = weekDays(today);
  const done = tasksDoneOn(data.tasks, days);
  const byDay = days.map((iso) => ({ iso, done: done.some((t) => String(t.completedAt).slice(0, 10) === iso), future: iso > today }));
  const weekday = days.indexOf(today) + 1;
  const value = done.length;
  const status = value >= target ? "done" : value >= target * (weekday / 7) ? "ok" : "warn";
  return { ...base, pace: weekday / 7, value, pct: target ? value / target : 0, remaining: Math.max(0, target - value), week: byDay, daysLeftInWeek: 7 - weekday + 1, status };
}

// Média dos últimos 3 meses fechados (ajuda a escolher um limite/alvo).
function challengeHistoryAverage(ch, data = {}, today) {
  let monthKey = monthInfo(today).monthKey;
  const values = [];
  for (let i = 0; i < 3; i += 1) {
    monthKey = previousMonthKey(monthKey);
    const entries = monthEntries(data.finances, monthKey, ch.workspaceId);
    if (!entries.length) continue;
    if (ch.kind === "spend") values.push(spentIn(entries, ch.categoryId));
    else if (ch.kind === "save") values.push(balanceOf(entries));
    else if (ch.kind === "nospend") values.push(daysInMonthKey(monthKey) - daysWithSpend(entries, ch.categoryId).size);
  }
  if (ch.kind === "tasks") {
    let monday = weekDays(today)[0];
    for (let i = 0; i < 4; i += 1) {
      monday = addDays(monday, -7);
      values.push(tasksDoneOn(data.tasks, Array.from({ length: 7 }, (_, k) => addDays(monday, k))).length);
    }
  }
  return values.length ? round2(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

function normalizeChallenge(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = CHALLENGE_KINDS.includes(raw.kind) ? raw.kind : "";
  const target = Number(raw.target);
  if (!kind || !Number.isFinite(target) || target <= 0) return null;
  return {
    id: String(raw.id || ""),
    kind,
    target: kind === "tasks" || kind === "nospend" ? Math.round(target) : round2(target),
    categoryId: kind === "spend" || kind === "nospend" ? String(raw.categoryId || "") : "",
    workspaceId: String(raw.workspaceId || "personal"),
    createdAt: String(raw.createdAt || ""),
  };
}

module.exports = { CHALLENGE_KINDS, monthInfo, weekDays, challengeProgress, challengeHistoryAverage, normalizeChallenge };
