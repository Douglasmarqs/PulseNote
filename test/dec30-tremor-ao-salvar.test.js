"use strict";
// Depois de salvar, nada se mexe sozinho: sem redesenho repetindo entradas,
// sem empurrão na página e sem cartão encolhendo.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r\n/g, "\n");
const app = read("src/app.js");

test("lista igual à que está na tela não é refeita", () => {
  const code = app.match(/const lastHtml = new WeakMap\(\);\nfunction setHtmlIfChanged[^]*?\n\}/)[0];
  const setHtml = new Function(`${code}; return setHtmlIfChanged;`)();
  let writes = 0;
  const el = { set innerHTML(v) { writes += 1; } };
  setHtml(el, "a"); setHtml(el, "a");
  assert.equal(writes, 1);
  setHtml(el, "b"); setHtml(el, "a");
  assert.equal(writes, 3);
  assert.match(app, /function renderList\([^]*?setHtmlIfChanged\(element,/);
});

test("redesenho não repete as entradas, mas mantém o que mostra uma mudança", () => {
  assert.match(app, /function renderAll\(\) \{\n  const settle = settleRedraw\([^]*?refreshProfileAvatar\(\);\n  settle\(\);\n\}/);
  const re = new Function(`return ${app.match(/const PN_CHANGE_ANIMS = (.*);/)[1]}`)();
  for (const name of ["barGrow", "bdBarIn", "bdResGrow", "cardRise", "pfxCell", "pdItemIn"]) assert.ok(!re.test(name), name);
  for (const name of ["hb-new", "bnFlash", "bfAiFilled", "bsConfirm", "pnStarPop"]) assert.ok(re.test(name), name);
});

test("reparo da tela: só empurra de novo se ela estiver deslocada", () => {
  const code = app.match(/function viewportIsShifted\(\) \{[^]*?\n\}/)[0];
  const shifted = (win, scrollHeight = 700) => new Function("window", "document", `${code}; return viewportIsShifted();`)(win, { documentElement: { scrollHeight } });
  const vv = { scale: 1, offsetTop: 0, height: 700 };
  assert.equal(shifted({ scrollY: 0, innerHeight: 700, visualViewport: vv }), false);
  assert.equal(shifted({ scrollY: 0, innerHeight: 700, visualViewport: { ...vv, offsetTop: 24 } }), true);
  assert.equal(shifted({ scrollY: 0, innerHeight: 700, visualViewport: { ...vv, height: 400 } }), true);
  assert.equal(shifted({ scrollY: 60, innerHeight: 700, visualViewport: vv }), true);
  assert.match(app, /setTimeout\(\(\) => fix\(false\), 360\);/);
});

test("destaque do cartão salvo não muda o tamanho dele", () => {
  assert.doesNotMatch(read("src/refine.css").match(/@keyframes bnFlash \{[^]*?\n\}/)[0], /transform|scale/);
  assert.doesNotMatch(read("src/boards.css"), /\.bn-card:hover \{ transform/);
});
