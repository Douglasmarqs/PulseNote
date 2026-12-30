"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r\n/g, "\n");
const app = read("src/app.js");

test("buscar na nota ignora acento e maiúscula e devolve a posição original", async () => {
  const { findSpans } = await import("../src/note-find.mjs");
  assert.deepEqual(findSpans("Água e Luz: AGUA", "agua"), [[0, 4], [12, 16]]);
  assert.deepEqual(findSpans("💰 Salário: R$ 10", "salário"), [[3, 10]]);
  assert.deepEqual(findSpans("aaaa", "aa"), [[0, 2], [2, 4]]);
  assert.deepEqual(findSpans("Faculdade (FIAP)", "(fi"), [[10, 13]]);
  assert.deepEqual(findSpans("qualquer", "  "), []);
});

test("menu da nota tem fixar e buscar", () => {
  const menu = read("src/index.html").match(/id="ndMenu" hidden>[^]*?<\/div>/)[0];
  assert.match(menu, /id="ndPinBtn"[^]*id="ndFavBtn"[^]*id="ndFindBtn"[^]*id="ndMoreFieldsBtn"/);
  assert.match(read("src/index.html"), /<symbol id="i-pin"/);
});

test("fixadas vêm primeiro e a nota trancada não abre a busca", () => {
  assert.match(app, /notes = \[\.\.\.notes\.filter\(\(note\) => note\.pinned\), \.\.\.notes\.filter\(\(note\) => !note\.pinned\)\];/);
  assert.match(app, /pinned: existing\?\.pinned \|\| false/);
  assert.match(app, /if \(sealed\) closeNdFind\(\);/);
});

test("o destaque da busca não entra no HTML da nota", () => {
  const find = app.match(/function paintNdFind[^]*?\n\}/)[0];
  assert.match(find, /CSS\.highlights\.set/);
  assert.doesNotMatch(find, /innerHTML|<mark/);
});
