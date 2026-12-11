// Preferências de notificação (onboarding e Configurações).
// Espelha api/_lib/notificationPrefs.js — manter as duas em sincronia.
export const NOTIFICATION_PREF_KEYS = ["tasks", "agenda", "spending", "budgetPace", "monthlyReport", "dailySummary"];

// "budgetPace" (ritmo do orçamento por categoria) é uma sub-opção de
// "spending": desligar os alertas de gastos desliga os dois.
export const NOTIFICATION_PREF_PARENT = { budgetPace: "spending" };

export function defaultNotificationPrefs() {
  return { tasks: true, agenda: true, spending: true, budgetPace: true, monthlyReport: true, dailySummary: true };
}

// Aceita qualquer coisa vinda do Firestore/cache e devolve sempre todas as
// chaves booleanas. Ausente = ligado (contas antigas continuam recebendo tudo).
export function normalizeNotificationPrefs(value) {
  const base = defaultNotificationPrefs();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  for (const key of NOTIFICATION_PREF_KEYS) {
    if (typeof value[key] === "boolean") base[key] = value[key];
  }
  return base;
}

export function notificationCategory(key) {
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

export function isNotificationEnabled(prefs, key) {
  const category = notificationCategory(key);
  if (!category) return true;
  if (!prefs || typeof prefs !== "object") return true;
  const parent = NOTIFICATION_PREF_PARENT[category];
  return prefs[category] !== false && !(parent && prefs[parent] === false);
}
