// Painel de administração: fluxos e transições entre telas sem saltos.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const html = read("src/console.html");
const pages = read("src/console/pages.js");
const core = read("src/console/core.js");
const css = read("src/console-org.css");

test("versões novas do roteador, utilidades e estilos do painel", () => {
  assert.match(html, /\/src\/console\/core\.js\?v=6/);
  assert.match(html, /\/src\/console\/pages\.js\?v=8/);
  assert.match(html, /\/src\/console-org\.css\?v=7/);
});

test("barras trocam os botões sem recriar a bolinha e o marcador", () => {
  assert.match(pages, /function fillKeep\(box,keep,html\)/);
  assert.match(pages, /fillKeep\(\$\("#nav"\),\["ind","hov"\],h\)/);
  assert.match(pages, /fillKeep\(\$\("#tabbar"\),\["blob"\],AREAS\.map/);
  assert.doesNotMatch(pages, /\$\("#tabbar"\)\.innerHTML=`<span class="blob">/);
  assert.doesNotMatch(pages, /\$\("#nav"\)\.innerHTML=h/);
});

test("a área nova é marcada no toque e a faixa de páginas mantém a rolagem", () => {
  assert.match(pages, /function preNav\(id\)/);
  assert.match(pages, /preNav\(id\);const top0=/);
  assert.match(pages, /sameG=sub\.dataset\.g===cur\.g,sl=sub\.scrollLeft/);
});

test("transição: página antiga fica onde estava e nada desenha sobre as barras", () => {
  assert.match(pages, /function vtClip\(top0\)/);
  assert.match(pages, /vt\(\(\)=>\{render\(id\);window\.scrollTo\(\{top:0\}\);vtClip\(top0\)\}\)/);
  assert.match(css, /::view-transition-group\(main\)\{animation:none\}/);
  assert.match(css, /::view-transition-image-pair\(main\)\{clip-path:inset\(var\(--vt-ct,0px\) -48px var\(--vt-cb,0px\) -48px\)\}/);
  assert.match(css, /::view-transition-old\(main\)\{translate:0 var\(--vt-dy,0px\)\}/);
});

test("redesenho da mesma página não repete animações de entrada", () => {
  assert.match(pages, /const same=booted&&id===S\.route/);
  assert.match(pages, /main\.classList\.toggle\("calm",same\)/);
  assert.match(pages, /main\.classList\.toggle\("navd",!same&&booted&&!!document\.startViewTransition&&!RM\)/);
  assert.match(css, /\.main\.navd :is\(\.rise,\.fade,\.pop\)\{animation:none\}/);
  assert.match(css, /\.main\.calm :is\(\.rise,\.fade,\.pop,/);
  assert.match(css, /\.main\.calm \.ring \.rg\{transition:none\}/);
  assert.match(css, /\.main\.calm\.sbk \.savebar\{animation:none\}/);
});

test("marcadores das abas deslizam da aba anterior depois do redesenho", () => {
  assert.match(core, /function thumbSnap\(root\)/);
  assert.match(core, /function thumbsFrom\(root,snap\)/);
  assert.match(pages, /snap\?thumbsFrom\(main,snap\):thumbs\(main\)/);
});

test("troca de tema revela a tela inteira pelo círculo", () => {
  assert.match(css, /:root\.vt-theme \.main\{view-transition-name:none\}/);
  assert.match(css, /:root\.vt-theme::view-transition-old\(root\)\{display:block;animation:none\}/);
});

test("fechar paleta, janela ou ficha devolve o foco", () => {
  assert.match(core, /for\(const id of\["pal","modal","drawer"\]\)/);
  assert.match(core, /prev\.focus\(\{preventScroll:true\}\)/);
});
