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

test("Nota no celular: formatação no topo enquanto escreve e título com respiro", () => {
  const css = read("src/web.css");
  const motion = read("src/web-motion.js");
  assert.match(css, /\.bn-detail\.is-writing #noteDetailToolbar \{\s*position: fixed !important; left: 0; right: 0; top: calc\(var\(--pn-vv-top, 0px\) \+ env\(safe-area-inset-top, 0px\)\) !important; bottom: auto !important;/);
  assert.match(motion, /ndDetail\.style\.setProperty\("--pn-vv-top"/);
  assert.match(css, /\.bn-detail \.bn-nd-hero \{ padding-top: 16px !important; \}/);
});

test("Início: bolinhas do carrossel desenhadas num ::before (sem corte no iPhone)", () => {
  const css = read("src/boards.css");
  assert.match(css, /\.bd-dots button::before \{/);
  assert.match(css, /\.bd-dots button \{[^}]*background: none;/);
});
