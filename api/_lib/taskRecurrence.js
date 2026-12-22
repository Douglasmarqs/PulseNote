// Tarefa que se repete (recurrence): concluir cria a próxima. É a mesma regra
// do app (nextRecurringDate/spawnNextRecurringTask em src/app.js), para que
// concluir pelo WhatsApp ou por uma sugestão não encerre a repetição.
const crypto = require("node:crypto");

const FREQS = ["diaria", "semanal", "mensal"];
const isIso = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));

// n-ésima repetição a partir de uma data. Dia 31 em mês curto cai no último dia.
function stepDate(iso, freq, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = freq === "mensal"
    ? new Date(Date.UTC(y, m - 1 + n, Math.min(d, new Date(Date.UTC(y, m + n, 0)).getUTCDate())))
    : new Date(Date.UTC(y, m - 1, d + (freq === "semanal" ? 7 : 1) * n));
  return date.toISOString().slice(0, 10);
}

// Dias atrasados não voltam um por um: a próxima é de hoje em diante.
function nextRecurringDate(task, today) {
  if (!FREQS.includes(task?.recurrence)) return "";
  const base = isIso(task.dueDate) ? task.dueDate : today;
  let n = 1;
  while (n < 4000 && stepDate(base, task.recurrence, n) < today) n += 1;
  return stepDate(base, task.recurrence, n);
}

function nextOccurrence(tasks, task, today) {
  const dueDate = nextRecurringDate(task, today);
  // Reaberta e concluída de novo: a próxima já existe, não cria outra.
  if (!dueDate || tasks.some((item) => item?.repeatOf === task.id)) return null;
  return {
    id: crypto.randomUUID(), title: task.title, status: "Pendente", priority: task.priority || "Media", dueDate,
    createdAt: today, completedAt: "", dueTime: task.dueTime || "", reminder: task.reminder ?? 15, sourceNoteId: "",
    subtasks: (Array.isArray(task.subtasks) ? task.subtasks : []).map((step) => ({ ...step, id: crypto.randomUUID(), done: false })),
    recurrence: task.recurrence, repeatOf: task.id,
  };
}

// Conclui na própria lista e devolve a tarefa e a próxima (ou null).
function completeTaskInList(tasks, id, today) {
  const index = tasks.findIndex((item) => item?.id === id);
  if (index < 0) return null;
  const before = tasks[index];
  const task = { ...before, status: "Concluida", completedAt: today };
  tasks[index] = task;
  const next = before.status === "Concluida" ? null : nextOccurrence(tasks, before, today);
  if (next) tasks.unshift(next);
  return { task, next };
}

module.exports = { stepDate, nextRecurringDate, nextOccurrence, completeTaskInList };
