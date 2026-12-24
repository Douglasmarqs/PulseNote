// Notas no teclado do Android: a palavra "em digitação" é confirmada antes de
// marca-texto/cor/lista, e o cursor não pula para o começo ao virar lista.
const test = require("node:test");
const assert = require("node:assert/strict");
const { appSource } = require("./helpers/app-source");

const app = appSource();

test("acompanha a palavra em digitação nos campos de nota", () => {
  assert.match(app, /addEventListener\("compositionstart"/);
  assert.match(app, /addEventListener\("compositionend"/);
});

test("as duas barras e o link confirmam a palavra antes de agir", () => {
  assert.equal(app.match(/noteCommitComposition\(body\);\s*noteRestoreEditorSelection\(body/g)?.length, 2);
  assert.match(app, /noteCommitComposition\(editor\);\s*noteRestoreEditorSelection\(editor/);
});

test("lista devolve o cursor ao ponto em que estava", () => {
  assert.match(app, /listCaret = head\.toString\(\)\.length/);
});
