const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("Notas: '+ Pasta' só cria a pasta (não abre nota nova)", () => {
  const app = read("src/app.js");
  assert.match(app, /function openNewFolderSheet\(\)/);
  const branch = app.slice(app.indexOf('event.target.closest("[data-new-folder]")'), app.indexOf('const chip = event.target.closest("[data-note-folder]")'));
  assert.match(branch, /openNewFolderSheet\(\);/);
  assert.doesNotMatch(branch, /startNewNote/);
  const sheet = app.slice(app.indexOf("function openNewFolderSheet()"), app.indexOf("// Folha \"Detalhes da nota\""));
  assert.match(sheet, /noteExtraFolders\.push\(name\)/);
  assert.match(sheet, /setNotesFolderFilter\(existing \|\| name\)/);
  assert.doesNotMatch(sheet, /startNewNote|openNoteDetail/);
  // pasta nova aparece já na barra de pastas, vazia
  assert.match(app, /noteExtraFolders\.forEach\(\(name\) => \{ if \(!\(name in counts\)\) counts\[name\] = 0; \}\);/);
  // nome da pasta escapado no estado vazio
  assert.match(app, /title: `A pasta \$\{escapeHtml\(notesFolderFilter\)\} está vazia`/);
});

test("Nota no celular: formatação em pílula acima do teclado (e da pílula do iOS 26) e título com respiro", () => {
  const css = read("src/web.css");
  const motion = read("src/web-motion.js");
  assert.match(css, /\.bn-detail\.is-writing #noteDetailToolbar \{\s*position: fixed !important; top: auto !important;/);
  assert.match(css, /bottom: calc\(var\(--pn-kb, 0px\) \+ var\(--pn-acc\)\) !important;/);
  assert.match(css, /\.bn-detail \{ --pn-acc: 10px; \}/);
  assert.match(css, /\.bn-detail\.is-writing\.pn-kb-moving #noteDetailToolbar \{ opacity: 0 !important;/);
  assert.match(motion, /requestAnimationFrame\(follow\)/);
  assert.match(motion, /ndDetail\.classList\.add\("pn-kb-moving"\)/);
  assert.match(css, /\.bn-detail\.pn-ios-floatbar \.bn-toolbar > \.pn-tool-done \{ display: none !important; \}/);
  assert.doesNotMatch(css, /--pn-vv-top/);
  assert.match(motion, /ndDetail\.classList\.toggle\("pn-ios-floatbar", ios26\)/);
  assert.match(css, /\.bn-detail \.bn-nd-hero \{ padding-top: 16px !important; \}/);
});

test("Início: bolinhas do carrossel desenhadas num ::before (sem corte no iPhone)", () => {
  const css = read("src/boards.css");
  assert.match(css, /\.bd-dots button::before \{/);
  assert.match(css, /\.bd-dots button \{[^}]*background: none;/);
});

test("Colunas estreitas: nada vaza do cartão (tablet e tela média)", () => {
  const css = read("src/web.css");
  assert.match(css, /\.bd-evo \.bd-card-head \{ flex-wrap: wrap; row-gap: 8px; \}/);
  assert.match(css, /\.bf-recent \{ container: bfrecent \/ inline-size; \}/);
  assert.match(css, /@container bfrecent \(max-width: 420px\)/);
  assert.match(css, /\.bf-auto-sec \{ container: bfauto \/ inline-size; \}/);
  assert.match(css, /@container \(max-width: 290px\) \{\s*\.bd-cats-top \{ grid-template-columns: minmax\(0, 1fr\);/);
});
