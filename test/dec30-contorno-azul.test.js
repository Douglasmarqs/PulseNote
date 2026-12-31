"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("contorno do campo em foco é azul no claro e no Órbita (não ciano)", () => {
  const css = fs.readFileSync(path.join(__dirname, "../src/themes.css"), "utf8");
  const rings = [...css.matchAll(/--bd-focus: 0 0 0 3px rgba\((\d+),(\d+),(\d+),/g)].map((m) => m.slice(1).map(Number));
  assert.equal(rings.length, 3);
  for (const [r, g, b] of rings.slice(0, 2)) assert.ok(b > g + 60 && b > r + 60, `${r},${g},${b}`);
});
