"use strict";
// setPersistence movia a sessão entre dois armazenamentos a cada página:
// a outra aba aberta via a sessão sumir e mandava a pessoa para o login.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("nenhuma página muda o lugar onde o Firebase guarda a sessão", () => {
  const src = path.join(__dirname, "..", "src");
  const files = fs.readdirSync(src, { recursive: true }).filter((name) => /\.(m?js|html)$/.test(name));
  assert.ok(files.length > 20);
  for (const name of files) {
    assert.doesNotMatch(fs.readFileSync(path.join(src, name), "utf8"), /\bsetPersistence\s*\(/, name);
  }
});
