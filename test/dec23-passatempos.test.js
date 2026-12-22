"use strict";
// Dia livre: o passatempo do Pulsinho na paisagem do Início.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = (name) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-passatempo-")), `${name}.mjs`);
  fs.writeFileSync(file, fs.readFileSync(path.join(__dirname, "..", "src", `${name}.js`), "utf8"));
  return import(pathToFileURL(file).href);
};
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
// As cenas de vários dias, meia em meia hora, como o Início as pede.
async function walk(days, weatherKind = null) {
  const [{ leisureFor }, { skyAt }] = await Promise.all([load("day-leisure"), load("day-sky")]);
  return Array.from({ length: days * 48 }, (_, i) => {
    const date = at(22, 0, i * 30);
    const { phase } = skyAt(date);
    return { date, phase, block: Math.floor(date.getHours() / 3), id: leisureFor({ phase, weatherKind, date }) };
  });
}

test("mesma hora, mesma cena: não troca dentro do bloco de 3 horas", async () => {
  const { leisureFor } = await load("day-leisure");
  const day = (hour, minute) => leisureFor({ phase: "day", weatherKind: null, date: at(22, hour, minute) });
  assert.equal(day(9, 0), day(9, 0));
  assert.equal(day(9, 0), day(11, 59));
  assert.notEqual(day(11, 59), day(12, 0));
  assert.equal(leisureFor({ phase: "day", weatherKind: "sol", date: at(22, 9) }), day(9, 0), "sol e sem clima dão no mesmo");
  const seen = new Map();
  for (const { date, phase, block, id } of await walk(14)) {
    const key = `${date.toDateString()}:${block}:${phase}`;
    assert.equal(seen.get(key) ?? id, id, key);
    seen.set(key, id);
  }
});

test("blocos seguidos nunca repetem, nem na virada do dia", async () => {
  const steps = await walk(60);
  for (let i = 6; i < steps.length; i += 1) {
    const [before, now] = [steps[i - 6], steps[i]];
    assert.notEqual(before.id, now.id, `${before.date} e ${now.date}`);
  }
});

test("cada momento tem os seus; na semana aparecem todos", async () => {
  const { LEISURE } = await load("day-leisure");
  const steps = await walk(7);
  const seen = (phase) => new Set(steps.filter((step) => step.phase === phase).map((step) => step.id));
  assert.deepEqual([...new Set(steps.map((step) => step.id))].sort(), [...LEISURE].sort());
  assert.deepEqual([...seen("night")].sort(), ["dormir", "fogueira", "telescopio"]);
  for (const phase of ["dawn", "day", "dusk"]) for (const id of ["dormir", "fogueira", "telescopio"]) assert.equal(seen(phase).has(id), false, `${id} em ${phase}`);
  assert.equal(seen("day").size, 4);
  const mornings = new Set(steps.filter(({ date }) => date.getHours() === 9).map((step) => step.id));
  assert.equal(mornings.size, 4, "quem só abre de manhã também vê variar");
  const nights = steps.filter((step) => step.phase === "night");
  const asleep = nights.filter((step) => step.id === "dormir").length / nights.length;
  assert.ok(asleep > 0.35 && asleep < 0.65, `dorme em boa parte da noite (${asleep})`);
});

test("com o clima ocupando o Pulsinho, não há passatempo", async () => {
  const { leisureFor } = await load("day-leisure");
  for (const phase of ["dawn", "day", "dusk", "night"]) {
    for (const weatherKind of ["chuva", "temporal", "neve", "calor", "vento", "nublado", "neblina", "frio"]) assert.equal(leisureFor({ phase, weatherKind, date: at(22, 10) }), null, weatherKind);
    assert.ok(leisureFor({ phase, weatherKind: "sol", date: at(22, 10) }));
  }
  assert.equal(leisureFor({ phase: "outra", weatherKind: null, date: at(22, 10) }), null);
});

test("desenhos limpos, sem id nem recurso de fora", async () => {
  const { LEISURE, leisureSvg } = await load("day-leisure");
  assert.equal(new Set(LEISURE).size, LEISURE.length);
  for (const id of LEISURE) {
    const { behind, front, eyes } = leisureSvg(id);
    assert.match(eyes, /^(open|closed|down)$/);
    if (id === "dormir") { assert.equal(behind + front, ""); assert.equal(eyes, "closed"); continue; }
    assert.ok(front, id);
    for (const svg of [behind, front].filter(Boolean)) {
      assert.match(svg, /^<g class="sky-leisure">[\s\S]*<\/g>$/, id);
      assert.doesNotMatch(svg, /undefined|NaN|null|\bid=|url\(|href|<text|<image|gradient/i, id);
      assert.equal(svg.match(/<g[ >]/g).length, svg.match(/<\/g>/g).length, `${id}: grupos fechados`);
    }
  }
  for (const id of ["nada", "toString", undefined]) assert.deepEqual(leisureSvg(id), { behind: "", front: "", eyes: "open" });
});
