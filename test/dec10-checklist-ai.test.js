"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const actions = require("../api/_lib/pulsinhoActions");
const { parseItem, splitItems } = require("../api/_lib/checklistActions");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
let seq = 0;
const ctx = (state, extra = {}) => ({ state, today: "2026-12-10", channel: "whatsapp", rawMessage: "msg", makeId: () => `id${++seq}`, ...extra });
const run = (state, raw, extra) => actions.normalizeAction(raw, ctx(state, extra));

test("checklist: itens com quantidade, sem repetição, a partir de lista ou texto", () => {
  assert.deepEqual(parseItem("2 leite"), { qty: 2, text: "Leite" });
  assert.deepEqual(parseItem("leite x3"), { qty: 3, text: "Leite" });
  assert.deepEqual(parseItem("5 kg arroz"), { qty: 1, text: "5 kg arroz" }, "unidade fica no texto");
  assert.deepEqual(splitItems("leite, pão e café").map((i) => i.text), ["Leite", "Pão", "Café"]);
  assert.deepEqual(splitItems(["Leite", "leite", "- ovos"]).map((i) => i.text), ["Leite", "Ovos"]);
});

test("checklist: criar, adicionar, marcar e desmarcar pelo Pulsinho", () => {
  const state = { notes: [] };
  const created = run(state, { type: "add_checklist", title: "mercado", items: ["2 leite", "pão francês", "café"] });
  assert.equal(created.ok, true);
  assert.equal(created.action.risk, "auto");
  assert.match(created.action.summary, /Checklist “Mercado” com 3 itens: 2× Leite, Pão francês e Café/);
  actions.applyActionToState(state, created.action);
  const note = state.notes[0];
  assert.deepEqual(note.checklist.map((i) => [i.text, i.done, i.qty]), [["Leite", false, 2], ["Pão francês", false, undefined], ["Café", false, undefined]]);
  assert.equal(note.source, "whatsapp");

  const appended = run(state, { type: "append_checklist_items", query: "mercado", items: ["ovos", "café"] });
  assert.match(appended.action.summary, /\+1 \(Ovos\) · já tinha: Café/);
  actions.applyActionToState(state, appended.action);
  assert.equal(state.notes[0].checklist.length, 4);

  // Sem nome da lista: acha a única lista que existe.
  const checked = run(state, { type: "check_checklist_items", items: ["leite", "pao"] });
  assert.match(checked.action.summary, /marquei 2× Leite e Pão francês \(2\/4\)/);
  actions.applyActionToState(state, checked.action);

  const unchecked = run(state, { type: "check_checklist_items", query: "mercado", items: ["pão"], done: false });
  assert.match(unchecked.action.summary, /desmarquei Pão francês \(1\/4\)/);
  actions.applyActionToState(state, unchecked.action);

  const all = run(state, { type: "check_checklist_items", query: "mercado", all: true });
  assert.match(all.action.summary, /marquei tudo \(4\/4\) — tudo no carrinho/);
});

test("checklist: com duas listas, acha pela palavra do item; se não der, pergunta", () => {
  const state = { notes: [
    { id: "m", title: "Mercado", checklist: [{ id: "1", text: "Leite", done: false }] },
    { id: "f", title: "Farmácia", checklist: [{ id: "2", text: "Dipirona", done: false }] },
  ] };
  assert.equal(run(state, { type: "check_checklist_items", items: ["dipirona"] }).action.targetId, "f");
  assert.match(run(state, { type: "check_checklist_items", items: ["banana"] }).ask, /Em qual lista\? 1\) Mercado · 2\) Farmácia/);
  assert.match(run(state, { type: "check_checklist_items", query: "mercado", items: ["banana"] }).ask, /Não achei Banana na lista “Mercado”. Falta: Leite/);
});

test("checklist: pôr item numa lista que não existe cria a lista; nome repetido junta na mesma", () => {
  const state = { notes: [{ id: "m", title: "Mercado", checklist: [{ id: "1", text: "Leite", done: false }] }] };
  const created = run(state, { type: "append_checklist_items", query: "viagem", items: "protetor, chinelo" });
  assert.equal(created.action.type, "add_checklist");
  assert.equal(created.action.record.title, "Viagem");
  const merged = run(state, { type: "add_checklist", title: "mercado", items: ["café"] });
  assert.equal(merged.action.type, "append_checklist_items");
  assert.equal(merged.action.targetId, "m");
});

test("checklist: tirar itens sempre pede confirmação e nunca pelo áudio", () => {
  const state = { notes: [{ id: "m", title: "Mercado", checklist: [{ id: "1", text: "Leite", done: true }, { id: "2", text: "Café", done: false }] }] };
  const clear = run(state, { type: "remove_checklist_items", query: "mercado", all: true });
  assert.equal(clear.action.risk, "confirm");
  assert.match(clear.action.summary, /Tirar da lista “Mercado”: Leite/);
  assert.deepEqual(clear.action.patch.checklist.map((i) => i.text), ["Café"]);
  assert.match(run(state, { type: "remove_checklist_items", query: "mercado", items: ["café"] }, { fromAudio: true }).ask, /precisa ser digitado/);
  // Aplicar é um patch na nota: a nota continua existindo.
  actions.applyActionToState(state, clear.action);
  assert.equal(state.notes.length, 1);
  assert.equal(state.notes[0].checklist.length, 1);
});

test("checklist: tipos novos não usam os prefixos add_/delete_ de outras regras (só a criação insere)", () => {
  for (const type of ["append_checklist_items", "check_checklist_items", "remove_checklist_items"]) {
    assert.ok(actions.ACTION_TYPES.includes(type), type);
    assert.ok(!/^(?:add|delete)_/.test(type), type);
  }
  assert.ok(actions.ACTION_TYPES.includes("add_checklist"));
  const app = read("src/app.js");
  assert.match(app, /add_checklist: "notes", append_checklist_items: "notes", check_checklist_items: "notes", remove_checklist_items: "notes",/);
});

test("checklist: IA sabe quando usar, o contexto mostra a lista inteira e os avisos foram atualizados", () => {
  const brain = read("api/_lib/pulsinhoBrain.js");
  assert.match(brain, /– add_checklist: "faz uma lista de mercado/);
  assert.match(brain, /– check_checklist_items: "peguei o leite e o pão"/);
  assert.match(brain, /items: \{ type: "array", items: \{ type: "string" \} \}, done: \{ type: "boolean" \}, all: \{ type: "boolean" \}/);
  assert.match(brain, /monto e marco checklists/);
  const { buildBrainContext } = require("../api/_lib/pulsinhoBrain");
  const { brazilNow } = require("../api/_lib/pulsinhoBrain");
  const many = Array.from({ length: 30 }, (_, i) => ({ id: String(i), text: `Item ${i}`, done: i < 2, qty: i === 3 ? 4 : 1 }));
  const context = buildBrainContext({ notes: [{ id: "m", title: "Mercado", checklist: many }] }, { now: brazilNow(), message: "o que falta na lista do mercado?" });
  const list = JSON.stringify(context);
  assert.match(list, /\[x\] Item 0/);
  assert.match(list, /4× Item 3/);
  assert.match(list, /Item 29/, "lista inteira das notas mais relevantes");
  const { HELP_MESSAGE, buildWelcomeMessages } = require("../api/whatsapp-webhook")._test;
  assert.match(HELP_MESSAGE, /☑️ \*Checklists\*/);
  assert.match(HELP_MESSAGE, /peguei o leite e o pão/);
  assert.match(buildWelcomeMessages("Ana").messages[0], /lista de mercado: 2 leite, pão e café/);
  const app = read("src/app.js");
  assert.match(app, /monto checklists/);
  assert.match(app, /\{ label: "Nova lista", prefill: "Lista de mercado: " \}/);
});
