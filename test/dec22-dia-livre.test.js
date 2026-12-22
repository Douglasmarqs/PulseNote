"use strict";
// Início sem compromissos: a paisagem do dia (src/day-sky.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const load = () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-sky-")), "day-sky.mjs");
  fs.writeFileSync(file, read("src/day-sky.js"));
  return import(pathToFileURL(file).href);
};
const at = (h, m = 0) => new Date(2026, 11, 22, h, m);

test("céu segue a hora: amanhecer, dia, fim de tarde e noite", async () => {
  const { skyAt, skyTitle } = await load();
  const phases = { "4:59": "night", "5:00": "dawn", "6:59": "dawn", "7:00": "day", "16:29": "day", "16:30": "dusk", "18:59": "dusk", "19:00": "night", "0:00": "night" };
  for (const [hm, phase] of Object.entries(phases)) assert.equal(skyAt(at(...hm.split(":").map(Number))).phase, phase, hm);
  assert.equal(skyTitle(skyAt(at(10))), "Dia livre por aqui");
  assert.equal(skyTitle(skyAt(at(22))), "Noite livre por aqui");
});

test("sol e lua andam da esquerda para a direita, altos no meio, sempre dentro da cena", async () => {
  const { skyAt } = await load();
  assert.ok(skyAt(at(8)).x < skyAt(at(12)).x && skyAt(at(12)).x < skyAt(at(17)).x);
  assert.ok(skyAt(at(12)).y < skyAt(at(6)).y && skyAt(at(12)).y < skyAt(at(18)).y);
  assert.ok(skyAt(at(20)).x < skyAt(at(0)).x && skyAt(at(0)).x < skyAt(at(4)).x, "a lua atravessa a meia-noite sem voltar");
  for (let minute = 0; minute < 1440; minute += 7) {
    const { x, y } = skyAt(at(0, minute));
    assert.ok(x >= 5 && x <= 95 && y >= 15 && y <= 80, `${minute}: ${x} ${y}`);
  }
});

test("a cena é decorativa e o app só move o sol quando nada mudou", async () => {
  const { daySkyHtml, skyAt } = await load();
  assert.match(daySkyHtml(skyAt(at(10))), /^<span class="bd-sky" data-phase="day"[^>]*aria-hidden="true">/);
  const app = read("src/app.js");
  assert.match(app, /if \(scene && bdEmptyDayKey === key\) \{ moveSky\(scene, sky\); return; \}/);
  assert.match(app, /<strong>\$\{escapeHtml\(next\.title\)\}<\/strong>/);
  assert.match(read("src/day-sky.css"), /prefers-reduced-motion: reduce/);
  assert.match(read("src/index.html"), /day-sky\.css\?v=1/);
  assert.match(read("src/sw.js"), /"\/src\/day-sky\.js"/);
});
