"use strict";
// Notas no celular: busca própria e botão de favoritas (a busca do topo some).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r\n/g, "\n");
const js = read("src/app.js");

const start = js.indexOf("const noteSearchKey");
const end = js.indexOf("function clearNoteFind");
const matches = new Function("noteChecklistItemText", `${js.slice(start, end)}; return (note, text) => noteMatchesSearch(note, noteSearchKey(text));`)(
  (item) => (typeof item === "string" ? item : String(item?.text || "")),
);

test("busca ignora acento e maiúscula e olha os itens do checklist", () => {
  const note = { title: "Reunião", description: "Pão e café", checklist: ["Leite", { text: "Maçã", done: true }] };
  for (const text of ["reuniao", "REUNIÃO", "cafe", "leite", "maca", ""]) assert.ok(matches(note, text), text);
  assert.equal(matches(note, "viagem"), false);
});

test("nota trancada só é achada pelo título ou pasta", () => {
  const note = { locked: true, title: "Senhas", folder: "Casa", description: "banco", checklist: ["cofre"] };
  assert.ok(matches(note, "senhas"));
  assert.ok(matches(note, "casa"));
  assert.equal(matches(note, "banco"), false);
  assert.equal(matches(note, "cofre"), false);
});

test("a linha de busca existe, aparece no celular e não dá zoom no iPhone", () => {
  const html = read("src/index.html");
  const css = read("src/boards.css");
  for (const id of ["noteFind", "noteSearch", "noteSearchClear", "noteFavOnly", "noteFindStatus"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(css, /\.bn-find, \.bn-find:not\(\.is-on\) \{ display: flex;/);
  assert.match(css, /\.bn-find #noteSearch \{[^}]*font-size: 16px/);
});

test("a barra de baixo sai enquanto o teclado está aberto", () => {
  const css = read("src/boards.css");
  assert.match(js, /\n\s*bindTypingChrome\(\);/);
  assert.match(js, /classList\.toggle\("pn-typing", on\)/);
  assert.match(css, /\.pn-typing\) \.bd-tabbar \{ transform: translateY\(105%\); opacity: 0;/);
  assert.match(css, /\.bn-find #noteSearch:focus \{[^}]*box-shadow: inset/, "contorno por dentro não é cortado na borda");
});

test("digitando, o topo rola com a página em vez de tapar metade da tela", () => {
  assert.match(read("src/boards.css"), /body\.pn-typing \.bd-topbar \{ position: relative; \}/);
});

test("animação da aba não prende as janelas abertas dentro dela", () => {
  // Com "both", a aba vira uma camada e o topo passa por cima da janela.
  const rule = read("src/web.css").match(/animation: pnPanelIn [^;]*;/)[0];
  assert.match(rule, / backwards /);
  assert.doesNotMatch(rule, /both|forwards/);
});
