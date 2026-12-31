// ✓ do teclado (iPhone) na nota aberta: antes o texto saltava ~135px num
// quadro só. Agora fica no lugar e o que precisa andar desliza com o teclado.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const motion = read("src/web-motion.js");
const css = read("src/web.css");
const leave = motion.slice(motion.indexOf("const leaveWriting = "), motion.indexOf("// Segue a área visível a cada quadro"));

test("toda saída da escrita passa por leaveWriting", () => {
  assert.equal((motion.match(/classList\.remove\("is-writing"\)/g) || []).length, 1);
  assert.match(leave, /classList\.remove\("is-writing"\)/);
  assert.match(motion, /ndBody\.blur\(\); leaveWriting\(\);/);
  assert.match(motion, /if \(!keepWriting\(\)\) leaveWriting\(\); else syncKeyboard\(\);/);
});

test("segura o texto, desliza o resto e respeita movimento reduzido", () => {
  assert.match(leave, /if \(hold\) ndScroll\.scrollTop \+=/);
  assert.match(leave, /prefers-reduced-motion: reduce/);
  assert.match(leave, /translateY\(\$\{shift\}px\)/);
});

test("nota ocupa a altura cheia enquanto o teclado desce e solta depois", () => {
  assert.match(css, /\.bn-detail-wrap\.pn-kb-leaving \{ inset: 0 0 auto 0 !important; height: var\(--pn-rest-h, 100%\) !important; \}/);
  assert.match(css, /\.pn-kb-leaving \.bn-detail-scroll::after \{ height: calc\(var\(--pn-rest-h\) \* \.28\); \}/);
  assert.match(motion, /pinTimer = setTimeout\(unpinRest, 700\)/);
});

test("atrás do teclado a cor é a da nota", () => {
  assert.match(css, /body\.note-detail-open \{ background: var\(--bd-card\) !important; \}/);
});
