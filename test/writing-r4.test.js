"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { appSource } = require("./helpers/app-source");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = appSource();
const html = read("src/index.html");

test("sem barra de busca dentro das telas: a busca é só a do topo", () => {
  assert.doesNotMatch(html, /id="notesSearch"|class="bn-search"/);
  assert.doesNotMatch(app, /notesSearchQuery|#notesSearch/);
  assert.doesNotMatch(read("src/boards.css"), /\.bn-search/);
  assert.match(html, /id="globalSearch"/);
});

test("percentuais legíveis: nada de 22295% ou +36.609,8% nos cartões", () => {
  const start = app.indexOf("function pctLabel(");
  const fn = app.slice(start, app.indexOf("\n}\n", start) + 2);
  const pctLabel = vm.runInNewContext(`(${fn.replace("function pctLabel", "function")})`);
  assert.equal(pctLabel(22295), "999%+");
  assert.equal(pctLabel(36609.8, { sign: true }), "+999%+");
  assert.equal(pctLabel(-30328, { sign: true }), "−999%+");
  assert.equal(pctLabel(42.4), "42%");
  assert.equal(pctLabel(4.25), "4,3%");
  assert.equal(pctLabel(Number.NaN), "—");
  assert.match(app, /const text = pctLabel\(Math\.abs\(pct\)\); \/\/ a seta já diz/);
  assert.match(app, /\$\{pctLabel\(pct\)\} dos limites/);
});
