"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("estilo Vidro: folha própria, carregada antes do web.css e no cache offline", () => {
  const html = read("src/index.html");
  const sw = read("src/sw.js");
  const links = [...html.matchAll(/<link rel="stylesheet" href="\/src\/([^"?]+)/g)].map((m) => m[1]);
  assert.equal(links.at(-3), "glass.css");
  assert.equal(links.at(-2), "web.css");
  assert.equal(links.at(-1), "themes.css", "temas por último, só cores");
  assert.match(sw, /"\/src\/glass\.css"/);
});

test("estilo Vidro: superfícies de destaque com tom próprio", () => {
  const css = read("src/glass.css");
  for (const sel of [".bd-kpi", ".bf-kpi", ".bf-plan-hero", ".bb-hero", ".bf-rep-sum"]) assert.ok(css.includes(sel), sel);
  assert.match(css, /--pn-tone: var\(--bd-green\)/);
  assert.match(css, /--pn-tone: var\(--bd-red\)/);
  assert.match(css, /--pn-tone: var\(--bh-c\)/);
  // Pílulas nas variações e valores longos que encolhem.
  assert.match(css, /:is\(\.bd-trend, \.bf-trend\) > b \{[^}]*border-radius: 999px/);
  assert.match(css, /\.pn-m-long/);
});

test("valores em reais em partes sem mudar o texto lido", () => {
  const motion = read("src/web-motion.js");
  assert.match(motion, /const MONEY_ANY = /);
  assert.match(motion, /\["dashboardView", "financesView", "plannerView"\]/);
  // Fora: campos, gráficos, Pulsinho e o Resultado do mês (já escreve as partes).
  for (const skip of ["svg", "input", "[data-money]", ".bd-chat", ".bd-res-trend"]) assert.ok(motion.includes(skip), skip);
  // Montado com elementos e textContent, nunca HTML em texto.
  const block = motion.slice(motion.indexOf("const MONEY_ANY"), motion.indexOf("moneyObserver.observe"));
  assert.doesNotMatch(block, /innerHTML/);
  // As partes juntas reproduzem o texto original (mesmos espaços).
  const re = new RegExp(motion.match(/const MONEY_ANY = \/(.+)\/g;/)[1], "g");
  for (const sample of ["R$ 1.234,56", "- R$ 149,90", "+R$ 8.500,00", "R$ 123.456,78"]) {
    const m = re.exec(sample); re.lastIndex = 0;
    assert.ok(m, sample);
    assert.equal((m[1] || "") + m[2] + m[3] + m[4], sample);
  }
});
