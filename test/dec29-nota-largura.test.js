// Nota aberta não pode ficar mais larga que a tela (palavra sem espaços no iPhone).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(path.join(__dirname, "..", "src", "boards.css"), "utf8");

test("a área da nota não rola na horizontal", () => {
  assert.match(css, /\.bn-detail \.bn-detail-scroll \{ overflow-x: hidden; \}/);
});

test("palavra longa quebra também no Safari", () => {
  assert.match(css, /\.bn-detail \.bn-detail-body \*[^{]*\{[^}]*word-break: break-word/);
});
