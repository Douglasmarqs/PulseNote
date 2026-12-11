// Recarregar a página já em Finanças/Início: os valores contam uma vez só
// (antes a contagem recomeçava do zero no meio e os valores "desciam").
// E cortes em celulares de 320px (Automação, topo de Finanças, Membros).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const motion = read("src/web-motion.js");
const css = read("src/refine.css");
const html = read("src/index.html");

test("contagem dos valores: não começa com a abertura na frente e não recomeça", () => {
  assert.match(motion, /function loadingUp\(\) \{[\s\S]*?appLoadingOverlay[\s\S]*?is-leaving[\s\S]*?\}/);
  assert.match(motion, /const firstVisit = !!section && !enteredSections\.has\(section\) && !loadingUp\(\);/);
  assert.match(motion, /if \(!enteredSections\.has\(section\)\) valuesEnter\(section\);/);
  assert.match(html, /\/src\/web-motion\.js\?v=33/);
});

test("320px: Automação, topo de Finanças e Membros sem cortes", () => {
  const block = css.slice(css.indexOf("@media (max-width: 359px) {\n  /* Finanças > Automação"));
  assert.ok(block.length > 0);
  assert.match(block, /\.bf-auto, \.bf-auto-nav \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(block, /#finWorkspaceSelect \{ padding: 0 24px 0 10px;/);
  assert.match(block, /\.bf-members \.bf-head-btn span \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\);/);
  assert.match(html, /\/src\/refine\.css\?v=14/);
});
