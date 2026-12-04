// api/_lib/budgetPace.js
// ============================================================
// Alertas de ritmo do orçamento por categoria (push e WhatsApp).
//
// Mesma conta do cartão "Orçamentos" do app (finBudgetStats em
// src/app.js): para cada limite do mês, três níveis em ordem crescente:
//   pace → no ritmo atual o mês fecha acima do limite (a partir do 7º dia,
//          com folga de 10% na projeção e 10 pontos à frente do mês)
//   near → 90% ou mais do limite já usado
//   over → passou do limite
// Cada nível sai no máximo uma vez por mês e por categoria (a chave
// budget_<categoria>_<nível> + o mês formam a "ocorrência" do aviso).
// Puro: sem Firestore, sem relógio; quem entrega é api/send-reminders.js.
// ============================================================

const { DEFAULT_EXPENSE_CATEGORIES } = require("./financeCategories");

const LEVELS = { pace: 1, near: 2, over: 3 };
const MAX_LISTED = 4;
const OPT_OUT_HINT = "Para pausar estes alertas: Configurações › Notificações.";

const money = (value) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
  .format(Math.round((Number(value) || 0) * 100) / 100)
  .replace(/ /g, " ");

function stripIcon(label) {
  return String(label || "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

function categoryName(state, categoryId) {
  const custom = (Array.isArray(state.customCategories) ? state.customCategories : [])
    .find((item) => item && item.id === categoryId);
  const known = DEFAULT_EXPENSE_CATEGORIES.find((item) => item.id === categoryId);
  const name = stripIcon(custom?.label || known?.label) || String(categoryId || "Outros").replace(/_/g, " ");
  return (name.charAt(0).toLocaleUpperCase("pt-BR") + name.slice(1)).slice(0, 40);
}

const wsOf = (item) => String(item?.workspaceId || "personal");

function budgetStats(state, goal, todayIso) {
  const monthKey = todayIso.slice(0, 7);
  const limit = Number(goal.limit) || 0;
  const ws = wsOf(goal);
  const expenses = (Array.isArray(state.finances) ? state.finances : []).filter((f) => f
    && f.type === "despesa" && f.category === goal.categoryId && wsOf(f) === ws
    && typeof f.date === "string" && f.date.startsWith(monthKey));
  const sum = (list) => list.reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const spent = sum(expenses);
  // Contas já lançadas para os próximos dias entram uma vez só na projeção.
  const ahead = sum(expenses.filter((f) => f.date > todayIso));
  const [y, m] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = Number(todayIso.slice(8, 10));
  const daysLeft = daysInMonth - day + 1;
  const pct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
  const expectedPct = (day / daysInMonth) * 100;
  const projected = day >= 5 ? ((spent - ahead) / day) * daysInMonth + ahead : spent;
  const perDay = Math.max(0, limit - spent) / daysLeft;
  let level = null;
  if (spent > limit) level = "over";
  else if (pct >= 90) level = "near";
  else if (day >= 7 && projected > limit * 1.1 && pct > expectedPct + 10) level = "pace";
  return { limit, spent, pct, projected, perDay, daysLeft, level };
}

function alertText(name, s) {
  const days = `${s.daysLeft} dia${s.daysLeft === 1 ? "" : "s"}`;
  if (s.level === "over") {
    return {
      title: `${name} passou do limite`,
      body: `${money(s.spent)} de ${money(s.limit)} neste mês — ${money(s.spent - s.limit)} acima.`,
      short: `${name} passou ${money(s.spent - s.limit)} do limite`,
      plain: `o orçamento de ${name} passou do limite: ${money(s.spent)} de ${money(s.limit)} (${money(s.spent - s.limit)} acima).`,
    };
  }
  if (s.level === "near") {
    return {
      title: `${name} quase no limite`,
      body: `Restam ${money(s.limit - s.spent)} de ${money(s.limit)} para ${days} — cerca de ${money(s.perDay)} por dia.`,
      short: `${name} está quase no limite (restam ${money(s.limit - s.spent)})`,
      plain: `o orçamento de ${name} está quase no limite: restam ${money(s.limit - s.spent)} de ${money(s.limit)} para ${days}.`,
    };
  }
  return {
    title: `${name} acima do ritmo`,
    body: `No ritmo atual, o mês fecha em ${money(s.projected)} (limite ${money(s.limit)}). Dá para gastar ${money(s.perDay)} por dia.`,
    short: `${name} está acima do ritmo (pode fechar em ${money(s.projected)})`,
    plain: `${name} está acima do ritmo: no passo atual o mês fecha em ${money(s.projected)}, e o limite é ${money(s.limit)}. Dá para gastar ${money(s.perDay)} por dia até o fim do mês.`,
  };
}

// Um aviso por categoria, só o nível mais alto atingido agora.
function buildBudgetAlerts(state, todayIso) {
  if (!state || !/^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || ""))) return [];
  const monthKey = todayIso.slice(0, 7);
  const seen = new Set();
  const alerts = [];
  for (const goal of Array.isArray(state.finGoals) ? state.finGoals : []) {
    if (!goal || !goal.categoryId || !(Number(goal.limit) > 0)) continue;
    const id = `${wsOf(goal)}|${goal.categoryId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const stats = budgetStats(state, goal, todayIso);
    if (!stats.level) continue;
    const name = categoryName(state, goal.categoryId);
    const text = alertText(name, stats);
    const wsSuffix = wsOf(goal) === "personal" ? "" : `_${wsOf(goal)}`;
    alerts.push({
      key: `budget_${goal.categoryId}${wsSuffix}_${stats.level}`.slice(0, 120),
      occurrence: monthKey,
      title: text.title,
      body: text.body,
      plain: `${text.plain} ${OPT_OUT_HINT}`,
      tag: `budget-${goal.categoryId}`,
      view: "finances",
      itemId: `budget:${goal.categoryId}`,
      budget: { categoryId: goal.categoryId, level: stats.level, rank: LEVELS[stats.level], short: text.short, overBy: stats.spent - stats.limit, pct: stats.pct },
    });
  }
  return alerts.sort((a, b) => b.budget.rank - a.budget.rank || b.budget.pct - a.budget.pct);
}

// Vários limites pedindo atenção ao mesmo tempo viram UMA mensagem — nada
// de três WhatsApps seguidos. A ocorrência lista as chaves agrupadas, então
// o mesmo grupo nunca é reenviado.
function mergeBudgetAlerts(alerts) {
  const list = [...alerts].sort((a, b) => b.budget.rank - a.budget.rank || b.budget.pct - a.budget.pct);
  if (list.length === 1) return list[0];
  const shown = list.slice(0, MAX_LISTED).map((a) => a.budget.short);
  const rest = list.length - shown.length;
  const joined = `${shown.join("; ")}${rest > 0 ? `; e mais ${rest}` : ""}.`;
  return {
    key: "budgetPace",
    occurrence: `${list[0].occurrence}:${list.map((a) => a.key).sort().join(",")}`,
    title: `${list.length} limites do orçamento pedem atenção`,
    body: joined.charAt(0).toUpperCase() + joined.slice(1),
    plain: `${list.length} limites do orçamento pedem atenção: ${joined} ${OPT_OUT_HINT}`,
    tag: "budget-pace",
    view: "finances",
  };
}

module.exports = { buildBudgetAlerts, mergeBudgetAlerts, budgetStats, categoryName, OPT_OUT_HINT };
