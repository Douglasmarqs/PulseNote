"use strict";

// Textos dos Desafios para o Pulsinho (WhatsApp e avisos agendados).
// O cálculo é o mesmo do app (./challenges, espelho de src/challenges.js).
//   • challengeLinesAfterSpend → 1–2 linhas logo depois de um gasto
//   • buildChallengeWeekNotification → domingo à noite, semana das tarefas
//   • buildChallengeMonthNotification → dias 1–3, resumo do mês anterior

const { challengeProgress, normalizeChallenge, monthInfo, weekDays } = require("./challenges");
const { categoryName } = require("./budgetPace");

const PRIVATE_SPACES = ["personal", "couple", "family", "business"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const asArray = (value) => (Array.isArray(value) ? value : []);

function money(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  const whole = Number.isInteger(n);
  return `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function shortDate(iso) {
  return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "";
}

function data(state) {
  return {
    finances: asArray(state?.finances),
    tasks: asArray(state?.tasks),
    savingsGoals: asArray(state?.savingsGoals),
    scheduledFinances: asArray(state?.scheduledFinances),
  };
}

// Desafios válidos, com o alvo de "gastar até" vindo do Limite de Finanças
// da mesma categoria/espaço (é o mesmo número no app).
function activeChallenges(state, { challenges, finGoals } = {}) {
  const limits = asArray(finGoals || state?.finGoals);
  return asArray(challenges || state?.challenges).map(normalizeChallenge).filter(Boolean).map((ch) => {
    if (ch.kind !== "spend" || !ch.categoryId) return ch;
    const linked = limits.find((g) => g && g.categoryId === ch.categoryId && String(g.workspaceId || "personal") === ch.workspaceId && Number(g.limit) > 0);
    return linked ? { ...ch, target: Number(linked.limit) } : ch;
  });
}

function challengeTitle(state, ch) {
  const cat = ch.categoryId ? categoryName(state || {}, ch.categoryId) : "";
  if (ch.kind === "spend") return cat ? `${cat} até ${money(ch.target)}` : `Gastos do mês até ${money(ch.target)}`;
  if (ch.kind === "save") return `Guardar ${money(ch.target)}`;
  if (ch.kind === "nospend") return `${ch.target} dias sem ${cat ? cat.toLowerCase() : "gastar"}`;
  if (ch.kind === "bills") return "Contas em dia";
  return `${ch.target} tarefas por semana`;
}

function daysText(daysLeft) {
  return daysLeft <= 1 ? "hoje é o último dia do mês" : `ainda faltam ${daysLeft} dias`;
}

// Logo depois de um gasto: o desafio daquela categoria (ou de "todas as
// despesas") no mesmo espaço. `state` traz os lançamentos já com o novo.
function challengeLinesAfterSpend(state, { workspaceId = "personal", categoryId = "", today, challenges, finGoals } = {}) {
  const ws = workspaceId || "personal";
  const lines = [];
  for (const ch of activeChallenges(state, { challenges, finGoals })) {
    if (ch.workspaceId !== ws || (ch.kind !== "spend" && ch.kind !== "nospend")) continue;
    if (ch.categoryId && ch.categoryId !== categoryId) continue;
    const p = challengeProgress(ch, data(state), today);
    const title = challengeTitle(state, ch);
    if (ch.kind === "spend") {
      if (p.status === "over") lines.push(`⚠️ Desafio ${title}: passou ${money(p.value - p.target)} do limite este mês.`);
      else if (p.status === "warn" || p.remaining <= p.target * 0.2) lines.push(`⚠️ Desafio ${title}: você está em ${money(p.value)} e ${daysText(p.daysLeft)}. Sobram ${money(p.remaining)} para o mês.`);
      else lines.push(`🎯 Desafio ${title}: ${money(p.value)} de ${money(p.target)} · sobram ${money(p.remaining)} (até ${money(p.perDay)} por dia).`);
    } else if (p.status === "over") {
      lines.push(`🚫 Desafio ${title}: este mês não dá mais — no mês que vem começa de novo.`);
    } else if (p.status !== "done") {
      lines.push(`🚫 Desafio ${title}: hoje contou como dia com gasto. Ainda dá para ter gasto em ${p.slack === 1 ? "1 dia" : `${p.slack} dias`} até o fim do mês.`);
    }
    if (lines.length >= 2) break;
  }
  return lines;
}

// Domingo, a partir das 18h: como fechou a semana das tarefas.
function buildChallengeWeekNotification(state, todayIso, hour) {
  const days = weekDays(todayIso);
  if (todayIso !== days[6] || hour < 18) return null;
  const ch = activeChallenges(state).find((item) => item.kind === "tasks");
  if (!ch) return null;
  const p = challengeProgress(ch, data(state), todayIso);
  const met = p.value >= p.target;
  const streak = met ? p.streak + 1 : 0;
  // "plain" entra no modelo do WhatsApp: uma linha só, continuando a frase.
  const plain = met
    ? `semana fechada: ${p.value} de ${p.target} tarefas concluídas${streak > 1 ? `, ${streak}ª semana seguida` : ""} 🔥 Bora manter na próxima?`
    : `a semana fechou com ${p.value} de ${p.target} tarefas concluídas. Segunda começa uma nova — dá para tirar a diferença!`;
  return {
    key: "challengeWeek",
    occurrence: days[0],
    title: met ? "Semana fechada! 🔥" : "Fechamento da semana",
    body: met ? `${p.value} de ${p.target} tarefas concluídas${streak > 1 ? ` · ${streak}ª semana seguida` : ""}.` : `${p.value} de ${p.target} tarefas concluídas nesta semana.`,
    plain,
    tag: "challenge-week",
    view: "planner",
    itemId: `challenge-week:${days[0]}`,
  };
}

// Dias 1–3: resultado de cada desafio no mês que passou. Só os espaços do
// próprio documento (os compartilhados têm os lançamentos em outro lugar).
function buildChallengeMonthNotification(state, todayIso) {
  if (Number(todayIso.slice(8, 10)) > 3) return null;
  const [y, m] = todayIso.slice(0, 7).split("-").map(Number);
  const prevKey = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const lastDay = `${prevKey}-${String(monthInfo(`${prevKey}-01`).daysInMonth).padStart(2, "0")}`;
  const lines = [];
  for (const ch of activeChallenges(state)) {
    if (ch.kind === "tasks" || !PRIVATE_SPACES.includes(ch.workspaceId)) continue;
    if (String(ch.createdAt || "").slice(0, 10) > lastDay) continue;
    if (ch.kind === "save" && ch.savingsId && !String(ch.deadline || "").startsWith(prevKey)) continue;
    const p = challengeProgress(ch, data(state), ch.kind === "save" && ch.savingsId ? ch.deadline : lastDay);
    const cat = ch.categoryId ? categoryName(state, ch.categoryId) : "";
    if (ch.kind === "spend") lines.push(`${cat || "Gastos do mês"}: ${money(p.value)} de ${money(p.target)} ${p.value <= p.target ? "✅" : `(passou ${money(p.value - p.target)})`}`);
    else if (ch.kind === "save" && ch.savingsId) lines.push(`Guardar ${money(p.target)}: ${money(p.value)} ${p.value >= p.target ? "✅" : `(faltaram ${money(p.target - p.value)})`}`);
    else if (ch.kind === "save") lines.push(`Sobrar ${money(p.target)}: ${money(p.value)} ${p.value >= p.target ? "✅" : ""}`.trim());
    else if (ch.kind === "nospend") lines.push(`${ch.target} dias sem ${cat ? cat.toLowerCase() : "gastar"}: ${p.value} dias ${p.value >= p.target ? "✅" : ""}`.trim());
    else if (ch.kind === "bills" && p.total) lines.push(`Contas em dia: ${p.value} de ${p.total} ${p.late ? `(${p.late} com atraso)` : "✅"}`);
  }
  if (!lines.length) return null;
  const month = MONTHS[Number(prevKey.slice(5, 7)) - 1];
  const next = MONTHS[m - 1];
  const plain = `resumo dos desafios de ${month} 🏆 ${lines.join("; ")}. Os desafios continuam valendo em ${next} — para ajustar: Planner › Desafios.`;
  return {
    key: "challengeMonth",
    occurrence: prevKey,
    title: `Desafios de ${month}`,
    body: lines.join(" · "),
    plain,
    tag: "challenge-month",
    view: "planner",
    itemId: `challenge-month:${prevKey}`,
  };
}

module.exports = { activeChallenges, challengeLinesAfterSpend, buildChallengeWeekNotification, buildChallengeMonthNotification, challengeTitle, money };
