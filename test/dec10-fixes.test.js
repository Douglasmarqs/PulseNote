// Ajustes de 10/12/2026: atalhos de integração/notificação, prioridade de
// tarefas pelo Pulsinho, "Testar uma compra" sem botão, notas (barra de
// formatação, retomar posição, tremida ao concluir) e conquistas do perfil.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const {
  mentionsPriority, parsePriorityReply, taskTitleKey, findTaskTwins, twinWithOtherPriority, priorityLabel,
} = require("../api/_lib/taskPriority");
const { normalizeAction, serializeAction } = require("../api/_lib/pulsinhoActions");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = appSource();
const html = read("src/index.html");
const webCss = read("src/web.css");
const motion = read("src/web-motion.js");
const profileCss = read("src/profile-v3.css");
const webhook = read("api/whatsapp-webhook.js");

function fn(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} não encontrada`);
  const end = app.indexOf("\n}\n", start);
  assert.ok(end > start, `fim de ${name} não encontrado`);
  return app.slice(start, end + 2);
}

const ctx = (state = {}, extra = {}) => ({ state, today: "2026-12-10", nowTime: "09:00", categories: [], ...extra });

// ---------- D1 · atalhos em Configurações ----------
test("D1: cartão 'Ative o essencial' vem antes da navegação com os 4 atalhos", () => {
  const card = html.indexOf('id="stQuick"');
  assert.ok(card > 0, "cartão stQuick ausente");
  for (const id of ["stQuickWaBtn", "stQuickPush", "stQuickWaRemind", "stQuickNotes", "stQuickCount"]) {
    assert.ok(html.includes(`id="${id}"`), `${id} ausente`);
  }
  assert.match(html, /id="stQuickPush" role="switch"/);
});

test("D1: atalhos são o único controle (sem interruptores repetidos)", () => {
  const bind = fn("bindSettingsQuick");
  assert.match(bind, /appReminderOptIn/);
  assert.match(bind, /state\.aiReadNotes = state\.aiReadNotes === false/);
  assert.match(bind, /state\.whatsappReminderOptIn = !state\.whatsappReminderOptIn/);
  for (const id of ["stAiNotesSwitch", "stPushSwitch", "stWaSwitch", "whatsappReminderOptIn"]) {
    assert.ok(!html.includes(`id="${id}"`), `${id} voltou a aparecer duplicado`);
  }
  assert.match(bind, /startWhatsappLink|openSettingsSection\("integracoes"\)/);
  assert.match(fn("renderSettingsQuick"), /de 4/);
});

test("D1: IA lê as notas ligada por padrão, mas respeita quem desligou", () => {
  assert.match(app, /aiReadNotes\s*!==\s*false/);
});

// ---------- D3 · prioridade e tarefa repetida ----------
test("D3: detecta quando a frase já diz a prioridade", () => {
  assert.equal(mentionsPriority("me lembra de pagar a luz"), false);
  assert.equal(mentionsPriority("pagar a luz, é urgente"), true);
  assert.equal(mentionsPriority("tarefa importante: enviar relatório"), true);
  assert.equal(mentionsPriority("lavar o carro sem pressa"), true);
});

test("D3: entende respostas curtas de prioridade", () => {
  assert.equal(parsePriorityReply("Urgente"), "Urgente");
  assert.equal(parsePriorityReply("alta"), "Alta");
  assert.equal(parsePriorityReply("média"), "Media");
  assert.equal(parsePriorityReply("normal"), "Media");
  assert.equal(parsePriorityReply("sem pressa"), "Baixa");
  assert.equal(parsePriorityReply("compra pão amanhã cedo por favor"), "");
  assert.equal(priorityLabel("Media"), "Média");
  assert.equal(priorityLabel("???"), "Média");
});

test("D3: mesma tarefa = mesmo nome ignorando acento, caixa e pontuação", () => {
  assert.equal(taskTitleKey("Pagar a Luz!"), taskTitleKey("pagar a luz"));
  const tasks = [
    { id: "a", title: "Pagar a luz", priority: "Alta", status: "Pendente" },
    { id: "b", title: "pagar a LUZ", priority: "Urgente", status: "Concluida" },
    { id: "c", title: "Pagar a água", priority: "Alta", status: "Pendente" },
  ];
  const fresh = { id: "n", title: "Pagar a luz", priority: "Urgente" };
  assert.deepEqual(findTaskTwins(tasks, fresh).map((t) => t.id), ["a"], "concluídas e outros nomes ficam fora");
  assert.equal(twinWithOtherPriority(tasks, fresh)?.id, "a");
  assert.equal(twinWithOtherPriority(tasks, { ...fresh, priority: "Alta" }), null, "mesma prioridade não pergunta");
});

test("D3: Pulsinho pergunta a prioridade quando a pessoa não disse", () => {
  const result = normalizeAction({ type: "add_task", title: "Pagar a luz" }, ctx({}, { rawMessage: "me lembra de pagar a luz" }));
  assert.equal(result.ok, true);
  assert.equal(result.action.askPriority, true);
  assert.equal(result.action.record.priority, "Media");
  assert.equal(serializeAction(result.action).askPriority, true);
});

test("D3: prioridade dita + gêmea com outra prioridade → pergunta manter/excluir", () => {
  const state = { tasks: [{ id: "old", title: "Pagar a luz", priority: "Alta", status: "Pendente" }] };
  const result = normalizeAction(
    { type: "add_task", title: "Pagar a luz", priority: "Urgente" },
    ctx(state, { rawMessage: "pagar a luz urgente" }),
  );
  assert.equal(result.action.askPriority, false);
  assert.deepEqual(result.action.twin, { id: "old", title: "Pagar a luz", priority: "Alta", priorityLabel: "Alta" });
  assert.deepEqual(serializeAction(result.action).twin, result.action.twin);
});

test("D3: app mostra as escolhas e exclui a outra só com desfazer", () => {
  assert.match(app, /data-pulsinho-prio/);
  assert.match(app, /data-pulsinho-twin/);
  assert.match(fn("resolvePulsinhoTaskTwin"), /desfazer|Desfazer|undo/i);
});

test("D3: WhatsApp pergunta prioridade/gêmea e nunca exclui por áudio", () => {
  assert.match(webhook, /async function askTaskPriorityOnWhatsApp\(/);
  assert.match(webhook, /async function askTaskTwinOnWhatsApp\(/);
  assert.match(webhook, /tt:del:\$\{task\.id\}:\$\{twin\.id\}/);
  assert.match(webhook, /if \(drop && message\.wasAudio\)/);
});

// ---------- D4 · Testar uma compra ----------
test("D4: resposta aparece ao digitar; sem botão 'Ver se cabe'", () => {
  assert.ok(!html.includes("Ver se cabe"), "botão redundante voltou");
  assert.match(html, /id="finPlanTestAmount"[^>]*enterkeyhint="done"/);
});

// ---------- D6 · notas: barra não cobre o texto, retoma onde parou ----------
test("D6: cursor fica acima da barra de formatação enquanto digita", () => {
  assert.match(motion, /const keepCaretVisible = \(\) =>/);
  assert.match(motion, /selectionchange/);
  assert.match(webCss, /\.bn-detail \.bn-detail-scroll \{[^}]*padding-bottom: 28vh/);
});

test("D6: nota reabre na posição onde a pessoa parou", () => {
  assert.match(fn("ndRememberPosition"), /localStorage/);
  assert.match(fn("ndRestorePosition"), /scrollTop/);
  assert.match(fn("closeNoteDetailUI"), /ndRememberPosition\(ndCurrentNoteId\)/);
  assert.match(fn("openNoteDetail"), /ndRestorePosition\(id\)/);
});

// ---------- D7 · sem tremida ao concluir ----------
test("D7: Concluir não passa do tamanho original nem reajusta a tela várias vezes", () => {
  const keyframes = webCss.slice(webCss.indexOf("@keyframes pnDonePop"), webCss.indexOf("}\n}", webCss.indexOf("@keyframes pnDonePop")));
  const scales = [...keyframes.matchAll(/scale\(([\d.]+)\)/g)].map((m) => Number(m[1]));
  assert.ok(scales.length >= 3);
  assert.ok(Math.max(...scales) <= 1, `escala passou de 1: ${scales}`);
  assert.ok(Math.min(...scales) >= 0.97, `afunda demais: ${scales}`);
  assert.match(app, /if \(viewportRepairBusy\) return;/);
});

// ---------- D8 · conquistas ----------
test("D8: filtro de conquistas não herda a barra de progresso .pf-seg", () => {
  assert.match(html, /<div class="pfx-seg" role="tablist" aria-label="Filtrar conquistas">/);
  assert.match(profileCss, /\.pfx-seg button \{[^}]*height: 32px/);
  assert.doesNotMatch(profileCss, /\.pfx-ach-list \{[^}]*max-height/);
});
