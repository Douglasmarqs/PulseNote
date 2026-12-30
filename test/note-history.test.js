// Desfazer/refazer da nota aberta: apagou sem querer, volta com um toque.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const load = () => import("../src/note-history.mjs");
const step = (text, extra = {}) => ({ title: "", html: text, text, checklist: "[]", caret: null, ...extra });

test("letras seguidas voltam juntas, e escrever e apagar são passos separados", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step(""));
  "ola".split("").forEach((_, i) => h.record(step("ola".slice(0, i + 1)), 1000 + i * 100));
  ["ol", "o", ""].forEach((text, i) => h.record(step(text), 1400 + i * 50));
  assert.equal(h.undo().text, "ola"); // tudo o que foi apagado, de uma vez
  assert.equal(h.undo().text, "");
  assert.equal(h.undo(), null);
  assert.equal(h.redo().text, "ola");
});

test("uma pausa começa outro passo", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step(""));
  h.record(step("um"), 1000);
  h.record(step("um dois"), 5000);
  assert.equal(h.undo().text, "um");
});

test("escrever depois de desfazer descarta o refazer", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step(""));
  h.record(step("a"), 1000);
  h.undo();
  h.record(step("b"), 1100);
  assert.equal(h.canRedo, false);
  assert.equal(h.undo().text, "");
});

test("mudança invisível (marca de cursor) não vira passo", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step("a"));
  assert.equal(h.record(step("a\u200B"), 1000), false);
  assert.equal(h.canUndo, false);
});

test("título e checklist também voltam", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step("a", { title: "Compras" }));
  h.record(step("a", { title: "" }), 1000);
  h.record(step("a", { title: "", checklist: '[{"text":"pão"}]' }), 1100);
  assert.equal(h.undo().checklist, "[]");
  assert.equal(h.undo().title, "Compras");
});

test("cada item do checklist é um passo, mesmo em sequência rápida", async () => {
  const { createNoteHistory } = await load();
  const list = (...texts) => JSON.stringify(texts.map((text) => ({ text, done: false })));
  const h = createNoteHistory(step("a"));
  h.record(step("a", { checklist: list("pão") }), 1000);
  h.record(step("a", { checklist: list("pão", "leite") }), 1050);
  h.record(step("a", { checklist: list("leite") }), 1100);
  assert.equal(h.undo().checklist, list("pão", "leite"));
  assert.equal(h.undo().checklist, list("pão"));
});

test("colar é um passo só, separado do que foi digitado antes e depois", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step(""));
  h.record(step("oi "), 1000);
  h.record(step("oi colado"), 1100, { own: true });
  h.record(step("oi colado!"), 1200);
  assert.equal(h.undo().text, "oi colado");
  assert.equal(h.undo().text, "oi ");
});

test("esvaziar um item do checklist letra por letra é um passo só", async () => {
  const { createNoteHistory } = await load();
  const list = (...texts) => JSON.stringify(texts.map((text) => ({ id: text[0], text })));
  const h = createNoteHistory(step("a", { checklist: list("Leite", "Pao") }));
  h.record(step("a", { checklist: list("Lei", "Pao") }), 1000);
  h.record(step("a", { checklist: list("L", "Pao") }), 1100);
  h.record(step("a", { checklist: list("Pao") }), 1200);
  assert.equal(h.undo().checklist, list("Leite", "Pao"));
  assert.equal(h.canUndo, false);
});

test("corrigir o passo atual não cria outro nem apaga o refazer", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step("a"));
  h.record(step("ab"), 1000);
  h.record(step("abc"), 5000);
  h.undo();
  h.rebase({ html: "<i>ab</i>" });
  assert.equal(h.record(step("ab", { html: "<i>ab</i>" }), 6000), false);
  assert.equal(h.canRedo, true);
  assert.equal(h.undo().text, "a");
});

test("checklist que chegou de outro aparelho não some ao desfazer", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step("a"));
  h.record(step("a", { checklist: '["pão"]' }), 1000);
  h.record(step("ab", { checklist: '["pão"]' }), 5000);
  h.adoptChecklist('["pão","leite"]');
  const back = h.undo();
  assert.equal(back.text, "a");
  assert.equal(back.checklist, '["pão","leite"]');
  assert.equal(h.canUndo, false);
});

test("a pilha tem limite", async () => {
  const { createNoteHistory } = await load();
  const h = createNoteHistory(step(""));
  for (let i = 1; i <= 500; i++) h.record(step("x".repeat(i)), i * 10000);
  let count = 0;
  while (h.undo()) count++;
  assert.ok(count < 200);
});

test("app: botões, teclado, nota trancada e colar", () => {
  const app = appSource();
  const html = fs.readFileSync(path.join(__dirname, "..", "src", "index.html"), "utf8");
  assert.match(html, /id="ndUndoBtn"[^>]*aria-label="Desfazer"/);
  assert.match(html, /id="ndRedoBtn"[^>]*aria-label="Refazer"/);
  assert.match(app, /if \(noteIsSealed\(note\)\) \{\s*ndHistories\.delete\(note\.id\);/);
  assert.equal(app.match(/ndForgetLockedHistory\((savedId|ndCurrentNoteId)\);/g)?.length, 2);
  assert.match(app, /body\.addEventListener\("paste"/);
});

test("aviso de instalação não cobre a nota nem o campo em uso", () => {
  const pwa = fs.readFileSync(path.join(__dirname, "..", "src", "pwa-install.js"), "utf8");
  assert.match(pwa, /dataset\.activeView === "notes"/);
  assert.match(pwa, /body\[data-active-view="notes"\] \.pwa-banner/);
});

test("Desfazer dos avisos do checklist: não abre nota trancada nem apaga item novo", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.equal(app.match(/if \(!current \|\| noteIsSealed\(current\)\) return;/g)?.length, 2);
  assert.ok(!app.includes("current.checklist = before;"), "Limpar devolve só o que tirou");
});

test("contagem dos cartões: interrompida no meio, segue para o valor de verdade", () => {
  const motion = fs.readFileSync(path.join(__dirname, "..", "src", "web-motion.js"), "utf8");
  assert.ok(motion.includes("shown === countLast.get(el) ? run.to : shown"));
});
