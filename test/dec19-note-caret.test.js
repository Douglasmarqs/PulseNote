const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const motion = read("src/web-motion.js");
const webCss = read("src/web.css");

// iPhone: escrevendo uma lista numerada no fim da nota, a linha do cursor
// ficava atrás da pílula de formatação.
test("folga do fim da nota é um bloco (::after), não padding ignorado pelo Safari", () => {
  assert.match(webCss, /\.bn-detail \.bn-detail-scroll \{ padding-bottom: 0 !important; \}/);
  assert.match(webCss, /\.bn-detail \.bn-detail-scroll::after \{[^}]*flex: none;[^}]*height: 28vh/);
  assert.match(webCss, /\.bn-detail\.is-writing \.bn-detail-scroll::after \{ height: 150px; \}/);
  assert.doesNotMatch(webCss, /bn-detail-scroll \{ padding-bottom: 132px/);
});

test("chão do cursor conta a pílula mesmo escondida e o fim da área visível", () => {
  const body = motion.slice(motion.indexOf("const keepCaretVisible"), motion.indexOf("const queueCaret"));
  assert.doesNotMatch(body, /visibility !== "hidden"/);
  assert.match(body, /vv\.offsetTop \+ vv\.height/);
  assert.match(body, /floor -= Math\.round\(line \* 0\.5\) \+ 12/);
});

test("confere de novo depois da rolagem do iPhone e da pílula aparecer", () => {
  assert.match(motion, /const queueCaretSoon = \(\) =>/);
  assert.match(motion, /\["input", "keyup", "focus", "pointerup"\]\.forEach\(\(type\) => ndBody\.addEventListener\(type, queueCaretSoon\)\)/);
  assert.match(motion, /visualViewport\?\.addEventListener\("scroll", queueCaret\)/);
  assert.match(motion, /toolbar\?\.addEventListener\("animationend", queueCaret\)/);
});

test("retângulo zerado do cursor cai na medida do bloco", () => {
  assert.match(motion, /filter\(\(r\) => r\.height > 0 \|\| r\.top !== 0 \|\| r\.left !== 0\)/);
});
