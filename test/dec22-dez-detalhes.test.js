const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const { createTuck } = require("../src/site.js");

test("a barra recolhe ao descer, volta ao subir e não pisca com tremidas do dedo", () => {
  const tuck = createTuck();
  assert.equal(tuck(0, 5000), false);
  assert.equal(tuck(100, 5000), false, "perto do topo fica à mostra");
  assert.equal(tuck(300, 5000), true);
  assert.equal(tuck(295, 5000), true, "5px para cima não basta");
  assert.equal(tuck(302, 5000), true);
  assert.equal(tuck(280, 5000), false, "subiu de verdade");
  assert.equal(tuck(286, 5000), false);
  assert.equal(tuck(310, 5000), true);
  assert.equal(tuck(60, 5000), false, "no topo sempre volta");
});

test("o quique do iPhone no fim da página não mexe na barra", () => {
  const tuck = createTuck();
  tuck(0, 1000);
  assert.equal(tuck(1000, 1000), true);
  assert.equal(tuck(1060, 1000), true);
  assert.equal(tuck(1000, 1000), true);
});

test("privacidade: logo clicável, barra, rodapé e âncoras que existem", () => {
  const html = read("src/privacy.html");
  assert.match(html, /class="s-logo" href="\/"/);
  assert.match(html, /class="s-bar"/);
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const page of ["src/privacy.html", "src/login.html", "src/forgot-password.html"]) {
    const source = read(page);
    assert.match(source, /<footer class="s-foot/, page);
    assert.match(source, /\/src\/site\.css\?v=\d+/, page);
    assert.match(source, /\/src\/site\.js\?v=\d+/, page);
    assert.match(source, /property="og:image"/, `${page}: imagem do link`);
    assert.match(source, /rel="icon"/, page);
    const anchors = [...source.matchAll(/<a[^>]*href="(?:\/privacy)?#([a-z-]+)"/g)].map((m) => m[1]).filter((id) => !id.startsWith("i-"));
    for (const id of anchors) assert.ok(ids.has(id), `${page}: #${id} não existe em privacidade`);
  }
});

test("app e painel: topo recolhe só no celular e o logo do painel leva ao Início", () => {
  assert.match(read("src/web-motion.js"), /desktop\.matches \|\| scrollY < 110/);
  assert.match(read("src/motion-elastic.css"), /body\.pn-bar-tucked \.bd-topbar \{ transform: translateY\(calc\(-100% \+ env\(safe-area-inset-top, 0px\)\)\)/);
  const panel = read("src/console.html");
  assert.match(panel, /class="blogo" href="#central" data-go="central"/);
  assert.match(panel, /class="tlogo" href="#central" data-go="central"/);
});

test("arquivos novos entram no app instalado", () => {
  const sw = read("src/sw.js");
  assert.match(sw, /"\/src\/site\.css"/);
  assert.match(sw, /"\/src\/site\.js"/);
});
