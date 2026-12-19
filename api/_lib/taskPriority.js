// api/_lib/taskPriority.js
// ============================================================
// Prioridade de tarefas/lembretes criados pelo Pulsinho (app e WhatsApp):
//  • Se a pessoa não disse a prioridade ("me lembra de pagar a luz"), a
//    tarefa é criada como Média e o Pulsinho pergunta qual é.
//  • Se já existe uma tarefa pendente com o mesmo nome e outra
//    prioridade, ele pergunta se mantém as duas ou exclui a outra —
//    nada é apagado sem essa escolha explícita.
// ============================================================

const PRIORITIES = ["Baixa", "Media", "Alta", "Urgente"];
const PRIORITY_LABELS = { Baixa: "Baixa", Media: "Média", Alta: "Alta", Urgente: "Urgente" };

function plain(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// A frase já diz a prioridade? ("urgente", "prioridade alta", "importante",
// "sem pressa"…) Então não pergunta de novo.
const PRIORITY_WORDS = /\b(?:urgente|urgencia|prioridade|prioritari[oa]|importante|sem pressa|baixa prioridade|alta prioridade|nao e urgente|quando der)\b/;
function mentionsPriority(text) {
  return PRIORITY_WORDS.test(plain(text));
}

// Resposta curta à pergunta "qual a prioridade?".
function parsePriorityReply(text) {
  const t = plain(text).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.split(" ").length > 3) return "";
  if (/\burgente\b|\burgentissim/.test(t)) return "Urgente";
  if (/\balta\b|\bimportante\b/.test(t)) return "Alta";
  if (/\bmedia\b|\bnormal\b|\bmeio termo\b/.test(t)) return "Media";
  if (/\bbaixa\b|\bsem pressa\b|\bquando der\b/.test(t)) return "Baixa";
  return "";
}

// "Pagar a luz!" e "pagar a Luz" contam como a mesma tarefa.
function taskTitleKey(title) {
  return plain(title).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

function isOpenTask(task) {
  return task && task.status !== "Concluida" && task.status !== "Cancelada";
}

// Outras tarefas pendentes com o mesmo nome (a mais recente primeiro).
// Os outros dias da MESMA série de lembretes não contam como repetidas.
function findTaskTwins(tasks, task) {
  const key = taskTitleKey(task?.title);
  if (!key) return [];
  return (Array.isArray(tasks) ? tasks : []).filter((item) => item && item.id !== task.id && isOpenTask(item)
    && !(task.seriesId && item.seriesId === task.seriesId) && taskTitleKey(item.title) === key);
}

// A tarefa e os outros dias da mesma série (para mudar a prioridade de
// todos de uma vez). Sem série, só ela.
function taskSeriesMembers(tasks, task) {
  if (!task) return [];
  if (!task.seriesId) return [task];
  return (Array.isArray(tasks) ? tasks : []).filter((item) => item && (item.id === task.id || (item.seriesId === task.seriesId && isOpenTask(item))));
}

// A gêmea que importa: mesma tarefa com OUTRA prioridade.
function twinWithOtherPriority(tasks, task) {
  return findTaskTwins(tasks, task).find((item) => (item.priority || "Media") !== (task.priority || "Media")) || null;
}

function priorityLabel(priority) {
  return PRIORITY_LABELS[priority] || "Média";
}

module.exports = { PRIORITIES, PRIORITY_LABELS, mentionsPriority, parsePriorityReply, taskTitleKey, findTaskTwins, taskSeriesMembers, twinWithOtherPriority, priorityLabel };
