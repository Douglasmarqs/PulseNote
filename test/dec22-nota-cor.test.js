"use strict";
// Nota: cor do texto legível (sem fundo vermelho/escuro do Safari nem
// azul-marinho do tema) e tocar de novo na cor marcada tira a cor.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const APP = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
const pick = (name) => {
  const i = APP.indexOf(`function ${name}(`);
  assert.ok(i >= 0, name);
  let depth = 0, j = APP.indexOf("{", i);
  for (; j < APP.length; j++) {
    if (APP[j] === "{") depth++;
    else if (APP[j] === "}" && --depth === 0) break;
  }
  return APP.slice(i, j + 1);
};
const ctx = vm.createContext({});
vm.runInContext(["noteCssRgb", "noteColorIsVivid", "noteTextColorKept", "noteHighlightBgKept", "noteStyleValueKept"].map(pick).join("\n"), ctx);
const kept = (prop, value) => vm.runInContext(`noteStyleValueKept(${JSON.stringify(prop)}, ${JSON.stringify(value)})`, ctx);

test("cores da paleta continuam; azul-marinho/vinho do tema e cinzas saem", () => {
  for (const c of ["#8b5cf6", "#ff375f", "#30d158", "#0a84ff", "#bf5af2", "rgb(255, 55, 95)"]) assert.equal(kept("color", c), true, c);
  for (const c of ["rgb(15, 42, 74)", "rgb(30, 41, 80)", "#5a1020", "rgb(238, 240, 251)", "#1f2937", "rgba(255, 55, 95, 0.3)"]) assert.equal(kept("color", c), false, c);
});

test("fundo só fica quando é o marca-texto amarelo", () => {
  assert.equal(kept("backgroundColor", "rgb(253, 224, 71)"), true);
  assert.equal(kept("backgroundColor", "rgba(255, 55, 95, 0.25)"), false);
  assert.equal(kept("backgroundColor", "rgb(255, 55, 95)"), false);
  assert.equal(kept("backgroundColor", "rgba(120, 140, 255, 0.12)"), false);
  assert.equal(kept("backgroundColor", "rgba(253, 224, 71, 0.1)"), false);
});

test("tocar na cor marcada tira a cor (seleção, trecho parcial e cursor)", () => {
  assert.match(APP, /function noteRemoveColor\(editor\)/);
  assert.match(APP, /const current = noteFormatState\(body\)\.color;\s*if \(current && current === String\(swatch\.dataset\.ndColor\)\.toLowerCase\(\)\) noteRemoveColor\(body\);\s*else noteApplyCommand\(body, "color", swatch\.dataset\.ndColor\);/);
  const fn = pick("noteRemoveColor");
  assert.match(fn, /notePending = \{ editor, offset: noteCaretOffset\(editor, caret\), values: \{ color: "" \} \};/);
  assert.match(fn, /selected\.has\(text\) \? plain\?\.cloneNode\(false\) : colored\.cloneNode\(false\)/);
});

test("versões novas do app e do cache", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "src", "index.html"), "utf8");
  assert.match(html, /\/src\/app\.js\?v=128/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "src", "sw.js"), "utf8"), /pulsenote-v155/);
});
