// 19/12/2026: lembretes que se repetem por um período viram UMA série
// (prioridade perguntada uma vez e aplicada a todos) e "muda a
// prioridade" edita o que existe em vez de criar lembretes novos.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const { parseTaskRepeat } = require("../api/_lib/taskRepeat");
const { parseDeterministicIntent } = require("../api/_lib/parseCommandIntent");
const { normalizeAction, applyActionToState, serializeAction, seriesDates } = require("../api/_lib/pulsinhoActions");
const { findTaskTwins, taskSeriesMembers } = require("../api/_lib/taskPriority");
const { buildBrainPrompt, GEMINI_SCHEMA } = (() => {
  const brain = require("../api/_lib/pulsinhoBrain");
  return { buildBrainPrompt: brain.buildBrainPrompt || brain.buildSystemPrompt, GEMINI_SCHEMA: brain.GEMINI_SCHEMA };
})();

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const TODAY = "2026-12-19"; // sábado

function ids() {
  let n = 0;
  return () => `t${++n}`;
}

test("seriesDates: diário, semanal, mensal (fim do mês) e limites", () => {
  assert.deepEqual(seriesDates("2026-12-30", "diaria", { count: 4 }), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(seriesDates("2026-12-21", "semanal", { until: "2026-12-31" }), ["2026-12-21", "2026-12-28"]);
  assert.deepEqual(seriesDates("2027-01-31", "mensal", { count: 3 }), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.equal(seriesDates(TODAY, "diaria", { count: 500 }).length, 60, "no máximo 60 lembretes");
  assert.deepEqual(seriesDates(TODAY, "diaria", {}), [], "sem fim não vira série");
  assert.deepEqual(seriesDates(TODAY, "anual", { count: 3 }), []);
});

test("parseTaskRepeat: frequência, fim e título limpo", () => {
  const a = parseTaskRepeat("me lembra de tomar remédio todo dia às 8h por 7 dias", TODAY);
  assert.equal(a.repeat, "diaria");
  assert.equal(a.repeatCount, 7);
  assert.equal(a.start, TODAY);
  assert.equal(a.text, "me lembra de tomar remédio às 8h");

  const b = parseTaskRepeat("me lembra de pagar a luz toda segunda até o fim do mês", TODAY);
  assert.deepEqual([b.repeat, b.start, b.repeatUntil, b.text], ["semanal", "2026-12-21", "2026-12-31", "me lembra de pagar a luz"]);

  const c = parseTaskRepeat("me lembra do aluguel todo dia 10 por 3 meses", TODAY);
  assert.deepEqual([c.repeat, c.start, c.repeatCount], ["mensal", "2027-01-10", 3]);

  const d = parseTaskRepeat("me lembra do antibiótico por uma semana", TODAY);
  assert.deepEqual([d.repeat, d.repeatCount], ["diaria", 7], "\"por N\" sem frequência = todo dia");

  const e = parseTaskRepeat("me lembra de alongar todo dia a partir de amanhã até 24/12", TODAY, { startFrom: () => "2026-12-20" });
  assert.deepEqual([e.start, e.repeatUntil, e.text], ["2026-12-20", "2026-12-24", "me lembra de alongar"]);

  assert.equal(parseTaskRepeat("me lembra de pagar o boleto até sexta", TODAY), null, "\"até sexta\" sozinho é prazo");
  assert.equal(parseTaskRepeat("todo dia 8h", TODAY).repeat, "diaria", "\"todo dia 8h\" é horário, não dia 8 do mês");
});

test("parser sem IA: lembrete repetido não estraga o título e muda prioridade", () => {
  const create = parseDeterministicIntent("me lembra de tomar remédio todo dia às 8h por 7 dias", TODAY, []);
  assert.equal(create.task.title, "tomar remédio");
  assert.equal(create.task.dueTime, "08:00");
  assert.deepEqual([create.task.repeat, create.task.repeatCount], ["diaria", 7]);

  assert.equal(parseDeterministicIntent("me lembra de pagar o boleto até sexta", TODAY, []).task.title, "pagar o boleto");
  assert.equal(parseDeterministicIntent("me lembra de ligar pro dentista amanhã às 10", TODAY, []).task.dueTime, "10:00");

  for (const [phrase, query, priority] of [
    ["muda a prioridade do remédio para alta", "remédio", "Alta"],
    ["deixa os lembretes do remédio como urgente", "remédio", "Urgente"],
    ["muda a prioridade dos lembretes de tomar remédio pra baixa", "tomar remédio", "Baixa"],
    ["troca o remédio pra prioridade alta", "remédio", "Alta"],
  ]) {
    const intent = parseDeterministicIntent(phrase, TODAY, []);
    assert.deepEqual(intent.task, { action: "priority", query, priority }, phrase);
  }
});

test("add_task com repetição cria UMA ação com a série e pergunta a prioridade", () => {
  const state = { tasks: [] };
  const ctx = { state, today: TODAY, nowTime: "07:00", channel: "app", makeId: ids(), rawMessage: "me lembra de tomar remédio todo dia às 8h por 7 dias" };
  const { ok, action } = normalizeAction({ type: "add_task", title: "Tomar remédio", date: TODAY, time: "08:00", reminderMinutes: 0, repeat: "diaria", repeatCount: 7, priority: "Alta" }, ctx);
  assert.equal(ok, true);
  assert.equal(action.askPriority, true);
  assert.equal(action.record.priority, "Media", "palpite da IA não vale sem a pessoa dizer");
  assert.equal(action.series.length, 7);
  assert.equal(action.series[0].id, action.record.id);
  assert.equal(new Set(action.series.map((t) => t.seriesId)).size, 1);
  assert.deepEqual(action.series.map((t) => t.seriesIndex), [1, 2, 3, 4, 5, 6, 7]);
  assert.match(action.summary, /^🔁 Lembrete “Tomar remédio” — todo dia às 08:00, de hoje a 25\/12 · 7 vezes/);
  assert.deepEqual(serializeAction(action).series.length, 7);

  applyActionToState(state, action);
  assert.equal(state.tasks.length, 7);
  assert.deepEqual(findTaskTwins(state.tasks, state.tasks[0]), [], "dias da mesma série não são repetidas");
  assert.equal(taskSeriesMembers(state.tasks, state.tasks[3]).length, 7);
});

test("série pedida depois do horário começa amanhã; sem fim vira recorrente", () => {
  const ctx = { state: { tasks: [] }, today: TODAY, nowTime: "09:30", channel: "app", makeId: ids(), rawMessage: "x" };
  const late = normalizeAction({ type: "add_task", title: "Tomar remédio", date: TODAY, time: "08:00", repeat: "diaria", repeatCount: 3 }, ctx);
  assert.deepEqual(late.action.series.map((t) => t.dueDate), ["2026-12-20", "2026-12-21", "2026-12-22"]);
  const forever = normalizeAction({ type: "add_task", title: "Regar as plantas", repeat: "semanal" }, ctx);
  assert.equal(forever.action.record.recurrence, "semanal");
  assert.equal(forever.action.series, undefined);
});

test("edit_task muda a série inteira (nunca cria outra) e avisa quando já está assim", () => {
  const state = { tasks: [] };
  const ctx = { state, today: TODAY, nowTime: "07:00", channel: "app", makeId: ids(), rawMessage: "muda a prioridade do remédio para urgente" };
  const created = normalizeAction({ type: "add_task", title: "Tomar remédio", date: TODAY, time: "08:00", repeat: "diaria", repeatCount: 5 }, { ...ctx, rawMessage: "todo dia" });
  applyActionToState(state, created.action);
  state.tasks.push({ id: "other", title: "Pagar a luz", status: "Pendente", priority: "Media" });

  const edit = normalizeAction({ type: "edit_task", query: "remédio", priority: "Urgente" }, ctx);
  assert.equal(edit.ok, true);
  assert.equal(edit.action.targetIds.length, 5);
  assert.match(edit.action.summary, /\(5 lembretes\): prioridade Urgente/);
  const before = state.tasks.length;
  applyActionToState(state, edit.action);
  assert.equal(state.tasks.length, before, "não cria tarefas novas");
  assert.deepEqual(state.tasks.filter((t) => t.seriesId).map((t) => t.priority), Array(5).fill("Urgente"));
  assert.equal(state.tasks.find((t) => t.id === "other").priority, "Media");
  assert.ok(serializeAction(edit.action).patches);

  const again = normalizeAction({ type: "edit_task", query: "remédio", priority: "Urgente" }, ctx);
  assert.equal(again.ok, false);
  assert.match(again.ask, /já está assim/);
});

test("edit_task com tarefas soltas de mesmo nome trata como uma só", () => {
  const state = { tasks: [
    { id: "a", title: "Tomar remédio", status: "Pendente", priority: "Media", dueDate: "2026-12-19" },
    { id: "b", title: "tomar remédio", status: "Pendente", priority: "Baixa", dueDate: "2026-12-20" },
    { id: "c", title: "Tomar remédio", status: "Concluida", priority: "Media", dueDate: "2026-12-18" },
  ] };
  const edit = normalizeAction({ type: "edit_task", query: "tomar remédio", priority: "Alta" }, { state, today: TODAY, channel: "app", rawMessage: "x" });
  assert.equal(edit.ok, true);
  assert.deepEqual(edit.action.targetIds.sort(), ["a", "b"], "concluída fica de fora");
});

test("IA: prompt e schema conhecem repetição, edit_task e Urgente", () => {
  const brain = read("api/_lib/pulsinhoBrain.js");
  assert.match(brain, /edit_task: mudar uma tarefa\/lembrete que JÁ EXISTE/);
  assert.match(brain, /NUNCA use add_task para mudar algo que já existe/);
  assert.match(brain, /repeat: "diaria" \| "semanal" \| "mensal"/);
  if (GEMINI_SCHEMA) {
    const props = JSON.stringify(GEMINI_SCHEMA);
    assert.match(props, /"repeat"/);
    assert.match(props, /"repeatCount"/);
    assert.match(props, /Urgente/);
  }
  void buildBrainPrompt;
});

test("WhatsApp: série sem IA, prioridade na série toda e pergunta com outras ações", () => {
  const webhook = read("api/whatsapp-webhook.js");
  assert.match(webhook, /async function applyTaskActionFromWhatsApp\(/);
  assert.match(webhook, /action === "create" && result\.task\.repeat/);
  assert.match(webhook, /action === "priority"/);
  assert.match(webhook, /taskSeriesMembers\(tasks, tasks\[index\]\)/);
  assert.match(webhook, /const createdTasks = applied\.filter\(\(item\) => item\.type === "add_task"\)/);
});

test("app: aplica série/edição com desfazer e responde 'alta' digitado", () => {
  const app = appSource();
  assert.match(app, /edit_task: "tasks"/);
  assert.match(app, /Array\.isArray\(action\.series\) && action\.series\.length > 1/);
  assert.match(app, /action\.patches && typeof action\.patches === "object"/);
  assert.match(app, /function pnSeriesMembers\(task\)/);
  assert.match(app, /!\(task\.seriesId && item\.seriesId === task\.seriesId\)/);
  assert.match(app, /if \(answerPendingPriorityAsk\(question\)\)/);
  assert.match(app, /Vale para os \$\{Number\(task\.seriesTotal\)\} lembretes/);
});

test("Planner: série vira uma linha com faixa de dias, painel e folha que muda todos", () => {
  const app = appSource();
  const css = read("src/planner-v2.css");
  assert.match(app, /function plannerSeriesMap\(\)/);
  assert.match(app, /const shown = members\.find\(\(t\) => t\.dueDate === todayIso\) \|\| rep;/, "o dia de hoje fica em Hoje, mesmo feito");
  assert.match(app, /open\.find\(\(t\) => !t\.dueDate \|\| t\.dueDate >= todayIso\)/, "dias perdidos não viram a linha da série");
  assert.match(app, /new Set\(list\.map\(\(t\) => t\.dueDate\)\)\.size < 2/, "lembretes antigos de mesmo nome e datas diferentes também se juntam");
  assert.match(app, /const isOpen = \(t\) => t\.status !== "Concluida" && t\.status !== "Cancelada" && !plannerHiddenBySeries\(t\);/);
  assert.match(app, /renderPlannerTaskRow\(task, \{ list: true \}\)/);
  assert.match(app, /class="pt-series-toggle" onclick="togglePlannerSeries\(/);
  assert.match(app, /window\.togglePlannerSeries = togglePlannerSeries;/);
  assert.match(app, /const flipKey = \(el\) => el\.dataset\.flip \|\| el\.dataset\.taskId;/);
  assert.match(app, /function taskSheetSeriesTargets\(task, \{ all = false \} = \{\}\)/);
  assert.match(app, /data-ts-delete-series/);
  assert.match(app, /vale para os \$\{seriesOpen\} lembretes/);
  assert.match(css, /\.pt-card\.is-expanded \.pt-series-panel \{ grid-template-rows: 1fr;/);
  assert.match(css, /\.pt-strip-dots i\.is-missed/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.pt-series-panel/);
});

test("Início: lembrete repetido mostra o ritmo e não multiplica atrasadas", () => {
  const app = appSource();
  assert.match(app, /sub: done \? \(series \? `Feito · \$\{seriesText\}` : "Tarefa concluída"\) : series \? `Lembrete · \$\{seriesText\}`/);
  assert.match(app, /t\.status !== "Cancelada" && !plannerHiddenBySeries\(t\)\);\n  for \(const task of overdueTasks\)/);
  assert.match(app, /`Atrasada · \$\{missed\} dias sem marcar`/);
});
