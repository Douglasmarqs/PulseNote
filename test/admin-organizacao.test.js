"use strict";
// Painel: organização em cinco áreas, Início enxuto, Relatórios e topo que respeita o entalhe.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const pages = read("src/console/pages.js");
const actions = read("src/console/actions.js");
const html = read("src/console.html");
const css = read("src/console-org.css");

const block = (src, start, end) => src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));

test("cinco áreas e toda página pertence a uma delas", () => {
  const areas = [...block(pages, "const AREAS=", "\n").matchAll(/\["([^"]+)","[\w-]+"\]/g)].map((m) => m[1]);
  assert.deepEqual(areas, ["Início", "Pessoas", "Planos", "Cobranças", "Sistema"]);
  const groups = [...block(pages, "const PAGES=[", "}];").matchAll(/\{g:"([^"]+)",id:"(\w+)"/g)];
  assert.ok(groups.length >= 14);
  for (const [, g, id] of groups) assert.ok(areas.includes(g), `${id} está em ${g}`);
  const ids = groups.map((m) => m[2]);
  assert.equal(new Set(ids).size, ids.length, "ids repetidos");
  // A vitrine (escolher quais planos lançar) é a primeira página da área Planos.
  assert.equal(groups.find((m) => m[1] === "Planos")[2], "vitrine");
});

test("Início sem o fluxo de acessos: só números, pendências, planos e saúde", () => {
  const central = block(pages, "V.central=()=>", "/* ============================ RELATÓRIOS");
  for (const gone of ['id="feed"', "drawFeed", 'id="typed"', 'id="cLive"', "data-blk", 'data-act="customize"']) assert.ok(!central.includes(gone), gone);
  assert.doesNotMatch(pages + actions + read("src/console/admin-pages.js"), /function drawFeed|feedItems|PREFS\.blocks\b(?!;)|ACTS\.sheet|customize:/);
  assert.match(central, /kpiLink/);
  assert.match(central, /homePlans\(\)/);
  assert.match(central, /homeHealth\(\)/);
  assert.match(pages, /data-act="vt-toggle"/, "liga e desliga planos da vitrine direto do Início");
  assert.match(read("src/console/vitrine.js"), /if\(S\.route==="vitrine"\|\|S\.route==="central"\)refresh\(\)/);
});

test("Relatórios guarda os gráficos e o CSV funciona", () => {
  assert.match(pages, /V\.relatorios=\(\)=>/);
  assert.match(pages, /V\.relatorios\.after=/);
  assert.match(pages, /data-act="report"/);
  assert.match(actions, /ACTS\.report=\(\)=>\{/);
  assert.match(actions, /csvDownload\(`relatorio-\$\{spToday\(\)\}\.csv`/);
  // Sem histórico real, nada de gráfico vazio: mostra o aviso compacto.
  assert.match(pages, /hasLine=!!ser&&ser\.values\.some\(v=>v>0\)/);
});

test("fila do Início mostra os primeiros itens e abre o resto em Ver todos", () => {
  const n = +pages.match(/const TASKS_FIRST=(\d+)/)[1];
  assert.match(css, new RegExp(`#tasks:not\\(\\.all\\)>\\.task:nth-child\\(n\\+${n + 1}\\)\\{display:none\\}`));
  assert.match(actions, /ACTS\["tasks-all"\]=/);
});

test("topo desconta o entalhe do iPhone e a barra de baixo fica presa na borda", () => {
  assert.match(html, /<link rel="stylesheet" href="\/src\/console-vitrine\.css\?v=3">\n<link rel="stylesheet" href="\/src\/console-org\.css\?v=4">\n<link rel="stylesheet" href="\/src\/console-themes\.css\?v=1">\n<\/head>/);
  assert.match(css, /:root\{--sat:env\(safe-area-inset-top,0px\)/);
  // Margem e posição presa iguais: a barra não desce por cima do título.
  assert.match(css, /\.top\{margin-top:calc\(12px \+ var\(--sat\)\);top:calc\(12px \+ var\(--sat\)\)\}/);
  assert.match(css, /\.top\{margin-top:calc\(8px \+ var\(--sat\)\);top:calc\(8px \+ var\(--sat\)\)\}/);
  assert.match(css, /\.tabbar\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\);left:0;right:0;bottom:0;/);
  assert.doesNotMatch(html, /id="dateBtn"|id="sheet"/);
});

const core = read("src/console/core.js");
const vitrine = read("src/console/vitrine.js");
const people = read("src/console/people.js");
const money = read("src/console/money.js");

test("avisos e menus abrem dentro da tela no celular", () => {
  const pop = block(core, "function popAt(", "\n/*");
  // Largura limitada à tela, posição presa entre as margens e altura que não passa da barra de baixo.
  assert.match(pop, /p\.style\.width=vw<600\?\(vw-m\*2\)\+"px":""/);
  assert.match(pop, /Math\.min\(Math\.max\(m,/);
  assert.match(pop, /vw-w-m/);
  assert.match(pop, /#tabbar/);
  assert.doesNotMatch(pop, /innerWidth-r\.right/);
});

test("planos prontos: criados fora da vitrine e só lançados pelo usuário", () => {
  const ids = [...block(vitrine, "const STARTER=[", "}];").matchAll(/\{id:"([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["gratis", "pro", "casal", "familia", "parceria"]);
  for (const id of ids) assert.match(id, /^[a-z0-9_-]{2,40}$/);
  assert.match(vitrine, /active:true,pub:false/);
  assert.doesNotMatch(block(vitrine, "const starterPlan=", "\n"), /pub:true/);
  assert.match(vitrine, /ACTS\["vt-starter"\]=\(\)=>starterOpen\(\)/);
  // Não recria um modelo que já existe (mesmo id ou mesmo nome).
  assert.match(vitrine, /SAVED\.some\(p=>p\.id===t\.id\|\|p\.name\.trim\(\)\.toLowerCase\(\)===t\.name\.toLowerCase\(\)\)/);
  // A cortesia não vem marcada.
  assert.match(vitrine, /\["t_"\+t\.id,!t\.courtesy\]/);
  // Atalhos nos estados vazios e na busca.
  assert.match(money, /data-act="vt-starter"/);
  assert.match(pages, /data-act="vt-starter"/);
  assert.match(actions, /"Planos prontos para lançar"/);
});

test("ficha da pessoa: resumo de uso no lugar da lista de últimos acessos", () => {
  assert.doesNotMatch(people, /Últimos acessos/);
  assert.match(people, /function useFacts\(d,p\)/);
  assert.match(people, /Como usa<\/h3>\$\{d\?useFacts\(d,p\)/);
  for (const t of ["Aberturas em 7 dias", "Tempo médio", "Usa mais pelo", "Acessos pelo WhatsApp", "Dias de uso no mês"]) assert.ok(people.includes(t), t);
});

test("troca de página com direção (avança/volta) e respeito a movimento reduzido", () => {
  assert.match(block(pages, "function go(", "\nfunction "), /document\.documentElement\.dataset\.nav=b<a\?"back":"fwd"/);
  for (const k of ["vt-in-r", "vt-in-l", "vt-out-l", "vt-out-r"]) assert.match(css, new RegExp(`@keyframes ${k}\\{`));
  assert.match(css, /:root\[data-nav=fwd\]::view-transition-new\(main\)/);
  assert.match(css, /:root\[data-nav=back\]::view-transition-new\(main\)/);
  assert.match(css, /prefers-reduced-motion:reduce[\s\S]*view-transition-new\(main\)\{animation:none\}/);
});

test("seletor de planos do app: um cartão largo por plano, sem textos cortados", () => {
  const ck = read("src/plan-checkout.css");
  const js = read("src/plan-checkout.js");
  // Lista vertical: nada de rolagem lateral nem cartão cortado na borda.
  assert.match(ck, /\.pk-picks \{ display: grid; gap: 10px;/);
  assert.doesNotMatch(ck, /overflow-x: auto; scroll-snap-type: x mandatory/);
  assert.doesNotMatch(ck, /-webkit-line-clamp: 2/);
  assert.doesNotMatch(ck, /\.pk-badge \{/);
  // Ícone na cor do plano, selo e "Seu plano" ao lado do nome, preço à direita.
  for (const part of ['class="pk-pico"', 'class="pk-tag-b"', 'class="pk-tag-c">Seu plano', 'class="pk-pv"']) assert.ok(js.includes(part), part);
  assert.match(js, /planGlyph\(item, "pk-i"\)/);
  assert.match(ck, /\.pk-pick\.is-sel \{\n  border-color: var\(--pc-a\);/);
});
