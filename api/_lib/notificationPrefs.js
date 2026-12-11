// Preferências de notificação escolhidas no onboarding / Configurações.
// Espelha src/notification-prefs.js (o navegador usa módulos ES; as functions
// da Vercel usam CommonJS). Um teste garante que as duas versões concordam.
//
// Categorias (as chaves que a pessoa liga/desliga):
//   tasks        → lembretes de tarefas (com hora, atrasadas) e de metas
//   agenda       → compromissos da agenda
//   spending     → alertas de gastos (% das receitas do mês)
//   budgetPace   → ritmo do orçamento por categoria; sub-opção de spending
//   monthlyReport → relatório do mês (3 aprendizados), no começo do mês
//   dailySummary → resumo diário da rotina ("Tarefas para hoje")
const NOTIFICATION_PREF_KEYS = ["tasks", "agenda", "spending", "budgetPace", "monthlyReport", "dailySummary"];
const NOTIFICATION_PREF_PARENT = { budgetPace: "spending" };

function notificationCategory(key) {
  const value = String(key || "");
  if (value === "tasksToday") return "dailySummary";
  if (value.startsWith("task")) return "tasks";
  if (value.startsWith("event")) return "agenda";
  if (value.startsWith("goal")) return "tasks";
  if (value.startsWith("finance")) return "spending";
  if (value.startsWith("budget")) return "budgetPace";
  if (value.startsWith("monthlyReport")) return "monthlyReport";
  // Desafios: fechamento da semana (tarefas) e resumo do mês (relatório).
  if (value === "challengeWeek") return "tasks";
  if (value === "challengeMonth") return "monthlyReport";
  return null;
}

// Sem preferência salva (contas antigas) = tudo ligado, como sempre foi.
function isNotificationEnabled(prefs, key) {
  const category = notificationCategory(key);
  if (!category) return true;
  if (!prefs || typeof prefs !== "object") return true;
  const parent = NOTIFICATION_PREF_PARENT[category];
  return prefs[category] !== false && !(parent && prefs[parent] === false);
}

module.exports = { NOTIFICATION_PREF_KEYS, NOTIFICATION_PREF_PARENT, notificationCategory, isNotificationEnabled };
