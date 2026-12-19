// 19/12/2026: na nota aberta (celular), a "barra de cima" não toma mais a
// tela enquanto se escreve. Título, detalhes e abas rolam junto com o texto
// (normal ou lista numerada) e o topo vira uma barra fina com o título
// pequeno, como no Notas do iPhone. No computador nada muda.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const motion = fs.readFileSync(path.join(__dirname, "../src/web-motion.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "../src/web.css"), "utf8");

test("celular: título e abas entram na área que rola, computador volta ao lugar", () => {
  assert.match(motion, /ndScroll\.prepend\(ndHero, ndTabsEl\)/);
  assert.match(motion, /ndDetail\.insertBefore\(ndHero, ndToolbarEl\)/);
  assert.match(motion, /phone\.addEventListener\?\.\("change", placeHero\)/);
  // Nunca move um campo com foco (fecharia o teclado).
  assert.match(motion, /ndHero\.contains\(doc\.activeElement\)/);
});

test("topo fino: título pequeno aparece quando o grande passa por baixo", () => {
  assert.match(motion, /className = "bn-nd-mini"/);
  assert.match(motion, /"pn-nd-titled", titled/);
  assert.match(css, /\.bn-detail\.pn-nd-flow\.pn-nd-titled \.bn-nd-mini \{ opacity: 1; transform: none; \}/);
  assert.match(css, /\.bn-detail\.pn-nd-flow\.pn-nd-scrolled \.bn-detail-head \{/);
  assert.match(css, /\.bn-detail\.pn-nd-flow \.bn-detail-head \.bd-icon-btn \{ flex: none; \}/);
});

test("cursor nunca fica no degradê sob o topo", () => {
  assert.match(motion, /const ceiling = box\.top \+ 20;/);
});
