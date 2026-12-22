// Tarefa que repete: concluir pelo WhatsApp, por uma sugestão ou na conversa
// do app cria a próxima, com a mesma regra da lista de tarefas.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createSimulator } = require("./helpers/whatsappSim");
const { nextRecurringDate, completeTaskInList } = require("../api/_lib/taskRecurrence");
const { addDays, applyActionToState, normalizeAction } = require("../api/_lib/pulsinhoActions");
const { buildSuggestions, applySuggestionAction } = require("../api/_lib/autopilot");

const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
const dayIn = (timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
const today = dayIn("America/Sao_Paulo");
const daily = (extra = {}) => ({
  id: "r1", title: "Tomar remédio", status: "Pendente", priority: "Alta", dueDate: today, dueTime: "08:00", reminder: 0,
  recurrence: "diaria", subtasks: [{ id: "s1", title: "Com água", done: true }], ...extra,
});
async function hush(fn) {
  const { info, warn } = console;
  console.info = () => {}; console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, { info, warn }); }
}
function checkPair(tasks, dueDate) {
  assert.equal(tasks.length, 2);
  const next = tasks.find((task) => task.id !== "r1");
  const done = tasks.find((task) => task.id === "r1");
  assert.equal(done.status, "Concluida");
  assert.deepEqual([next.title, next.status, next.priority, next.dueDate, next.dueTime, next.reminder, next.recurrence, next.repeatOf, next.completedAt],
    ["Tomar remédio", "Pendente", "Alta", dueDate, "08:00", 0, "diaria", "r1", ""]);
  assert.equal(next.subtasks[0].done, false);
}

test("servidor e app calculam a mesma próxima data", () => {
  const src = app.match(/function nextRecurringDate[\s\S]*?\n}/)[0];
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const client = new Function("todayIso", "toLocalIso", "task", `${src}; return nextRecurringDate(task);`);
  let checked = 0;
  for (const recurrence of ["diaria", "semanal", "mensal", null, "anual"]) {
    for (let i = 0; i < 420; i += 7) {
      for (const late of [-9, 0, 1, 40, 400]) {
        const now = addDays("2027-12-20", i);
        const task = { recurrence, dueDate: addDays(now, -late) };
        assert.equal(nextRecurringDate(task, now), client(now, iso, task), JSON.stringify({ now, ...task }));
        checked += 1;
      }
    }
  }
  assert.ok(checked > 1000);
  assert.equal(nextRecurringDate({ recurrence: "mensal", dueDate: "2028-01-31" }, "2028-01-31"), "2028-02-29");
});

test("WhatsApp, comando direto: conclui e deixa a próxima criada", () => hush(async () => {
  const sim = createSimulator({ state: { tasks: [daily()] }, model: async () => { throw new Error("sem IA"); } });
  const { replies } = await sim.say("concluir tarefa tomar remédio");
  checkPair(sim.state().tasks, addDays(today, 1));
  assert.match(replies.at(-1).text, /A próxima fica para amanhã às 08:00\./);
}));

test("WhatsApp, conversa com a IA: conclui e avisa a próxima", () => hush(async () => {
  const sim = createSimulator({ state: { tasks: [daily()] }, model: async () => ({ reply: "Boa!", actions: [{ type: "complete_task", targetId: "r1" }] }) });
  const { replies } = await sim.say("fechei com o cliente, marca como feita a de tomar remédio");
  checkPair(sim.state().tasks, addDays(today, 1));
  assert.match(replies.at(-1).text, /a próxima fica para amanhã às 08:00/);
}));

test("WhatsApp, com confirmação: só cria a próxima depois do sim, e uma vez só", () => hush(async () => {
  const sim = createSimulator({ state: { tasks: [daily()] }, model: async () => ({ reply: "Boa!", actions: [{ type: "complete_task", targetId: "r1" }] }) });
  await sim.say("já tomei aquele remédio de hoje, pode dar baixa pra mim por favor?");
  assert.equal(sim.state().tasks.length, 1);
  await sim.press("pa:yes");
  checkPair(sim.state().tasks, addDays(today, 1));
  await sim.press("pa:yes");
  checkPair(sim.state().tasks, addDays(today, 1));
}));

test("tarefa comum não ganha próxima, e a conclusão usa o dia de quem mora em outro fuso", () => hush(async () => {
  const timeZone = "Pacific/Kiritimati"; // UTC+14: quase sempre em outro dia que Brasília
  const sim = createSimulator({ state: { timeZone, tasks: [daily({ recurrence: null })] }, model: async () => { throw new Error("sem IA"); } });
  const { replies } = await sim.say("concluir tarefa tomar remédio");
  const { tasks } = sim.state();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].completedAt, dayIn(timeZone));
  assert.doesNotMatch(replies.at(-1).text, /próxima/);
}));

test("reabrir e concluir de novo não duplica; atrasada não nasce atrasada", () => {
  const tasks = [daily({ dueDate: addDays(today, -3) })];
  assert.equal(completeTaskInList(tasks, "r1", today).next.dueDate, today);
  const again = tasks.map((task) => (task.id === "r1" ? { ...task, status: "Pendente" } : task));
  assert.equal(completeTaskInList(again, "r1", today).next, null);
  assert.equal(again.length, 2);
  assert.equal(completeTaskInList(again, "sumiu", today), null);
  const state = { tasks: again };
  const { action } = normalizeAction({ type: "complete_task", targetId: again.find((task) => task.id !== "r1").id }, { state, categories: [], today });
  assert.equal(applyActionToState(state, action, { today }).record.status, "Concluida");
  assert.equal(state.tasks.length, 3);
});

test("sugestão aceita também cria a próxima", () => {
  const now = new Date(`${today}T15:00:00Z`);
  const state = { tasks: [daily({ dueDate: addDays(today, -1) })] };
  const suggestion = buildSuggestions(state, now).find((item) => item.actionOptions?.some((option) => option.action === "complete_task"));
  assert.ok(suggestion);
  const { patch } = applySuggestionAction(state, suggestion, "complete_task", now);
  checkPair(patch.tasks, today);
  assert.equal(state.tasks.length, 1, "não mexe no estado original");
});

test("conversa do app: cria a próxima e Desfazer a retira", () => {
  const src = ["applyPulsinhoAction", "nextRecurringDate", "spawnNextRecurringTask", "createTask"]
    .map((name) => app.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n}`))[0]).join("\n");
  const run = new Function("state", "todayIso", "action", `
    const PULSINHO_COLLECTIONS = { complete_task: "tasks" };
    const toLocalIso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    ${src}
    return applyPulsinhoAction(action);`);
  const state = { tasks: [daily()] };
  const result = run(state, today, { type: "complete_task", targetId: "r1", summary: "ok", patch: { status: "Concluida", completedAt: today } });
  checkPair(state.tasks, addDays(today, 1));
  result.undo();
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].status, "Pendente");
});
