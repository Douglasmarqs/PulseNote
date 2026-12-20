// Verificação geral (20/12): efeito chiclete na rolagem do app, janelas de
// baixo que fecham ao arrastar/arremessar, deslizar entre abas, esqueleto dos
// planos e, no painel, arremesso da ficha, exportar com barra e botão ímã.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const css = read("src/motion-elastic.css");
const js = read("src/motion-elastic.js");
const consoleHtml = read("src/console.html");
const actions = read("src/console/actions.js");
const org = read("src/console-org.css");

test("app: o estique vertical nativo volta (html, body e com puxar-para-atualizar)", () => {
  assert.match(css, /html, body,\s*html\.pn-ptr-enabled, html\.pn-ptr-enabled body \{ overscroll-behavior-y: auto; overscroll-behavior-x: none; \}/);
  const links = [...html.matchAll(/href="\/src\/([a-z-]+)\.css/g)].map((m) => m[1]);
  for (const earlier of ["styles", "product-system", "experience", "boards"]) {
    assert.ok(links.indexOf(earlier) < links.indexOf("motion-elastic"), `${earlier}.css vem antes e perde para motion-elastic.css`);
  }
  assert.equal(links[links.length - 1], "themes", "themes.css continua por último");
  for (const later of ["glass", "web", "themes"]) {
    assert.doesNotMatch(read(`src/${later}.css`), /^\s*(html|body)[^{]*\{[^}]*overscroll-behavior(-y)?:\s*none/m, `${later}.css não trava de novo`);
  }
});

test("app: versões novas dos arquivos da camada elástica", () => {
  assert.match(html, /motion-elastic\.css\?v=2"/);
  assert.match(html, /motion-elastic\.js\?v=2" defer/);
});

test("app: puxar-para-atualizar aceita a rolagem negativa do estique", () => {
  const app = read("src/app.js");
  assert.match(app, /window\.scrollY > 0 \|\| blocked\(event\.target\)/);
  assert.match(app, /if \(window\.scrollY > 0 \|\| dy <= 0 \|\| dx > dy\)/);
});

test("app: janelas de baixo fecham ao arrastar ou arremessar pelo X", () => {
  assert.match(js, /\.modal-backdrop:not\(\[hidden\]\) > \.modal-card/);
  assert.match(js, /#bdNotif:not\(\[hidden\]\) \.bd-notif-panel/);
  assert.match(js, /f\.dy > Math\.min\(140, h \* 0\.3\) \|\| \(f\.v > 0\.55 && f\.dy > 20\)/);
  assert.match(js, /e\.type !== "pointercancel"/, "cancelar não fecha");
  assert.match(js, /f\.closeBtn\.click\(\)/, "fecha pelo próprio botão (o app limpa como sempre)");
  assert.match(css, /\.modal-backdrop \.modal-card::before \{/);
  assert.match(css, /\.modal-backdrop \.modal-header, \.bd-notif-head, \.bd-notif-grab \{ touch-action: none; \}/);
});

test("app: deslizar entre abas em Finanças e no Planner, sem brigar com faixas que rolam", () => {
  assert.match(js, /#financesView \.fin-tab-panel/);
  assert.match(js, /#plannerView \.planner-subview/);
  assert.match(js, /if \(scrollsX\(t, panel\.parentElement\)\) return;/);
  assert.match(js, /p\.clientX < 24 \|\| p\.clientX > innerWidth - 24/, "beirada da tela fica para o voltar do navegador");
  assert.match(js, /Math\.abs\(dx\) > Math\.abs\(dy\) \* 1\.6/);
  assert.match(js, /tabs\[next\]\.click\(\)/);
});

test("app: planos mostram esqueleto enquanto carregam (e somem ao desenhar)", () => {
  const grid = html.match(/<div class="billing-plan-grid pc-scope" id="billingPlanGrid" aria-live="polite">([\s\S]*?)<\/div><\/div>\s*<\/div>/);
  assert.ok(grid, "grade com esqueleto");
  assert.equal((html.match(/class="pn-skel-card" aria-hidden="true"/g) || []).length, 3);
  assert.match(read("src/app.js"), /grid\.innerHTML = plans\.length \? renderPlanCards\(plans, options\) : "";/);
  assert.match(css, /@keyframes pnSkel/);
  assert.match(css, /\.pn-skel \{ animation: none; \}|\.pn-skel \{ animation: none; \}|, \.pn-skel \{ animation: none; \}/);
});

test("app: ímã só volta ao centro ao sair do próprio botão", () => {
  assert.match(js, /event\.target === magEl \|\| event\.target === root/);
});

test("painel: ficha fecha com arremesso, exportar vira barra, botão principal ímã", () => {
  assert.match(actions, /d\.sp=\.8\*\(\(m-d\.m\)\/dt\)\+\.2\*d\.sp/);
  assert.match(actions, /far=e\.type!=="pointercancel"&&\(d\.m>120\|\|\(d\.sp>\.55&&d\.m>24\)\)/);
  assert.match(actions, /\[data-act="export"\],\[data-act="audit-csv"\],\[data-act="charges-csv"\]/);
  assert.match(actions, /tn\.textContent="Baixado"/);
  assert.match(actions, /closest\?\.\("\.btn\.p"\)/);
  assert.match(org, /\.btn\.pbar::after\{/);
  assert.match(org, /\.btn\.mag\{transition:/);
  assert.match(consoleHtml, /console\/actions\.js\?v=7/);
  assert.match(consoleHtml, /console-org\.css\?v=6/);
});
