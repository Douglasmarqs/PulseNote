// Camada elástica do app (motion-elastic.js/.css): o mesmo "estica e volta"
// do painel aplicado ao app, mais os itens das listas que faltavam.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const read = (file) => readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const js = read("src/motion-elastic.js");
const css = read("src/motion-elastic.css");
const app = read("src/app.js");
const sw = read("src/sw.js");

test("arquivos novos ligados no app e guardados pelo service worker", () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="\/src\/([\w-]+)\.css/g)].map((m) => m[1]);
  assert.ok(links.includes("motion-elastic"), "CSS ligado");
  assert.ok(links.indexOf("motion-elastic") < links.indexOf("glass"), "antes de glass/web/themes (themes continua por último)");
  assert.equal(links.at(-1), "themes");
  const scripts = [...html.matchAll(/<script[^>]+src="\/src\/([\w-]+)\.js/g)].map((m) => m[1]);
  assert.equal(scripts[scripts.indexOf("web-motion") + 1], "motion-elastic", "logo depois de web-motion.js (matchMedia já ajustado)");
  assert.match(html, /motion-elastic\.js\?v=\d+" defer/);
  assert.match(sw, /"\/src\/motion-elastic\.js"/);
  assert.match(sw, /"\/src\/motion-elastic\.css"/);
  assert.match(sw, /const CACHE_NAME = "pulsenote-v153";/);
});

test("mola igual à do painel e movimento reduzido respeitado", () => {
  assert.match(css, /--pn-spring:\s*cubic-bezier\(\.34, 1\.56, \.64, 1\)/);
  assert.match(js, /cubic-bezier\(\.34, 1\.56, \.64, 1\)/);
  assert.match(js, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  // a pílula antiga (web-motion.js), as abas do Planner, a barra de baixo e a
  // pílula de Finanças passam a usar a mesma mola
  for (const sel of [".pn-seg-pill:not(.snap)", ".bd-tabbar .bd-tab-ink:not(.is-instant)", "#plannerView .bp-tabs .bp-tab-ink", ".bf-tab-pill"]) {
    assert.ok(css.includes(`${sel} { transition: transform`), `mola em ${sel}`);
  }
});

test("toque elástico usa a propriedade scale (não briga com transform/:active)", () => {
  assert.match(js, /el\.animate\(\[\{ scale: "1" \}, \{ scale: String\(a\.down\) \}\]/);
  assert.doesNotMatch(js, /animate\(\[\{ transform: "scale/);
  // amplitude limitada pelo tamanho: cartão largo não "pula"
  assert.match(js, /Math\.min\(0\.045, 5 \/ big\)/);
  assert.match(js, /Math\.min\(0\.04, 7 \/ big\)/);
  // arrastar/rolar cancela a mola; campos de texto e editor ficam de fora
  assert.match(js, /> 10 \|\| Math\.abs\(event\.clientY - pressed\.y\) > 10/);
  assert.match(js, /NO_PRESS = "\[data-no-elastic\], input, textarea, select, \[contenteditable='true'\]/);
});

test("marcador deslizante só onde ainda não existia", () => {
  const segs = js.slice(js.indexOf("const SEGS = ["), js.indexOf("];", js.indexOf("const SEGS = [")));
  for (const sel of [".segmented:not(.planner-tabs)", ".bf-type-seg", ".pfx-seg", ".fin-type-toggle"]) assert.ok(segs.includes(`"${sel}"`), sel);
  assert.doesNotMatch(segs, /"\.bd-seg"/, ".bd-seg já tem a pílula de web-motion.js");
  assert.doesNotMatch(segs, /data-pn-seg/, "data-pn-seg é a marca usada por web-motion.js");
  // copia a cor do ativo (vermelho Despesa / verde Receita) medindo sem transição
  assert.match(js, /box\.classList\.add\("pn-measure"\)/);
  assert.match(css, /\.pn-measure > \* \{ transition: none !important; \}/);
  assert.match(css, /\.pn-thumbed > :not\(\.pn-thumb\):not\(\.pn-seg-pill\) \{ position: relative; z-index: 1; \}/);
  // ignora as próprias trocas de classe para não entrar em ciclo
  assert.match(js, /m\.target === box && m\.type === "attributes"/);
  // troca de tema mede de novo
  assert.match(js, /attributeFilter: \["data-theme"\]/);
});

test("segurar o + abre atalhos; tocar continua abrindo a janela normal", () => {
  assert.match(js, /openPlannerQuickAdd\?\.\("task"\)/);
  assert.match(js, /openPlannerQuickAdd\?\.\("event"\)/);
  assert.match(js, /startNewNote\?\.\(\)/);
  assert.match(js, /getElementById\("expenseAmount"\)\?\.focus/);
  assert.match(js, /setTimeout\(\(\) => \{ fabTimer = 0; fabSuppressClick = true;[^}]*openFabMenu\(fab\); \}, 420\)/);
  assert.match(js, /event\.stopImmediatePropagation\(\)/);
  assert.match(js, /fab\.setAttribute\("aria-haspopup", "menu"\)/);
  assert.match(js, /role="menu"/);
  assert.match(js, /event\.key === "Escape"/);
  assert.match(css, /\.pn-fab-scrim \{[^}]*background: rgba\(6, 8, 20, \.46\)/, "fundo escurecido");
  assert.match(css, /transform-origin: 50% 100%/, "nasce do botão");
});

test("segurar para confirmar nas ações sem volta", () => {
  assert.match(app, /function confirmAction\(\{[^}]*hold = false \} = \{\}\)/);
  assert.match(app, /confirmLabel: "Excluir conta", hold: true/);
  assert.match(app, /title: "Substituir seus dados pelo backup\?"[^\n]*hold: true/);
  assert.match(app, /if \(hold && button\.dataset\.answer === "1"\) return; \/\/ só segurando/);
  assert.match(app, /const CONFIRM_HOLD_MS = 1200;/);
  // teclado também funciona (Enter/Espaço segurados)
  assert.match(app, /\(event\.key === "Enter" \|\| event\.key === " "\) && !event\.repeat/);
  assert.match(app, /Mantenha pressionado até a barra encher\./);
});

test("pilha de avisos, estrela líquida, texto decifrado e exportar com barra", () => {
  assert.match(app, /if \(elements\.toast\?\.classList\.contains\("show"\)\) window\.pnToastGhost\?\.\(elements\.toast\);/);
  assert.match(app, /window\.pnLiquidFill\?\.\(star\)/);
  assert.match(app, /document\.dispatchEvent\(new CustomEvent\("pn:vault-open"\)\)/);
  assert.match(js, /doc\.addEventListener\("pn:vault-open"/);
  assert.match(js, /<linearGradient id="pnLiquid"/);
  // exportar: o trabalho roda dentro do toque (iPhone só abre o PDF assim)
  assert.match(app, /icon: "note", progress: true, run: \(\) => exportMonthReport\(monthKey\)/);
  assert.match(app, /icon: "bars", progress: true, run: \(\) => downloadXlsxReport\(monthKey\)/);
  assert.match(app, /window\.pnProgressButton\(button, \(\) => action\.run\?\.\(\), \{ onDone: close \}\)/);
  const prog = js.slice(js.indexOf("window.pnProgressButton ="), js.indexOf("// ── Inicialização"));
  assert.ok(prog.indexOf("run();") < prog.indexOf("requestAnimationFrame(finish)"), "trabalho antes da animação, sem atraso");
});

test("carrossel com profundidade só esmaece o cartão cortado na borda", () => {
  assert.match(js, /const seen = Math\.max\(0, Math\.min\(r\.right, box\.right\) - Math\.max\(r\.left, box\.left\)\);/);
  assert.match(js, /bindDepth\(doc\.getElementById\("bdKpis"\)\)/);
});

test("botão ímã só com mouse e sem mexer em botões largos", () => {
  assert.match(js, /event\.pointerType !== "mouse" \|\| !finePointer\(\) \|\| reduced\(\)/);
  assert.match(js, /if \(r\.width > 360\) return;/);
  assert.match(js, /el\.style\.translate = /);
});
