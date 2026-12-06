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

test("Nota no celular: moldura segue a área visível; pílula no fim dela; sem dvh", () => {
  const css = read("src/web.css");
  const motion = read("src/web-motion.js");
  // altura real da moldura fixa (o dvh do iPhone fica velho e sobrava faixa embaixo)
  assert.match(css, /\.bn-detail-wrap > \.bn-detail \{ height: 100% !important; min-height: 0 !important; max-height: none !important; \}/);
  // enquanto digita, a moldura acompanha topo e altura da área visível
  assert.match(css, /\.bn-detail-wrap\.pn-vv-follow \{ inset: auto 0 auto 0 !important; top: var\(--pn-vv-top, 0px\) !important; height: var\(--pn-vvh, 100%\) !important; \}/);
  assert.match(css, /\.bn-detail-wrap\.pn-vv-follow::after \{ content: "";/);
  assert.match(css, /\.bn-detail\.is-writing #noteDetailToolbar \{\s*position: absolute !important; top: auto !important;/);
  assert.match(css, /bottom: 10px !important;/);
  assert.match(css, /\.bn-detail-wrap\.pn-kb-open \.bn-detail-foot/);
  assert.doesNotMatch(css, /--pn-vv-top, 0px\) \+ env|pn-kb-moving|--pn-acc/);
  assert.match(motion, /ndWrap\.style\.setProperty\("--pn-vvh"/);
  assert.match(motion, /ndWrap\.classList\.add\("pn-vv-follow"\)/);
  assert.match(motion, /ndWrap\.addEventListener\("focusin"/);
  assert.match(motion, /requestAnimationFrame\(follow\)/);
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
