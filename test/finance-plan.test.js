const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const app = appSource();
const css = read("src/finance-v2.css");

function fn(name) {
  const from = app.indexOf(`function ${name}(`);
  assert.notEqual(from, -1, name);
  return app.slice(from, app.indexOf("\n}\n", from) + 2);
}

test("Controle: plano do mês no topo, membros em Automação", () => {
  const ctl = html.slice(html.indexOf('data-fin-panel="controle"'), html.indexOf("<!-- /aba controle -->"));
  assert.ok(ctl.indexOf('id="finPlan"') < ctl.indexOf('class="bd-card bf-upcoming"'), "plano antes das contas");
  for (const piece of ["bf-upcoming", "bf-budgets", "bf-savings", "bf-subs"]) assert.match(ctl, new RegExp(piece));
  assert.doesNotMatch(ctl, /bf-members/);
  const auto = html.slice(html.indexOf('data-fin-panel="automacao"'), html.indexOf("<!-- /aba automação -->"));
  assert.match(auto, /<section class="bd-card bf-members"/);
  assert.match(app, /setFinBoardTab\("automacao"\);\n    requestAnimationFrame\(\(\) => document\.querySelector\("\.bf-members"\)/);
});

test("plano do mês: entradas − gasto − contas a vencer − guardar = livre", () => {
  const data = fn("finPlanData");
  assert.match(data, /const income = received \+ toReceive;/);
  assert.match(data, /const free = Math\.round\(\(income - spent - toPay - save\) \* 100\) \/ 100;/);
  assert.match(data, /const save = phase === "past" \? 0 : finPlanSaveTarget\(\);/, "mês passado vira fechamento");
  assert.match(data, /const perDay = daysLeft > 0 \? Math\.max\(0, free\) \/ daysLeft : 0;/);
  assert.match(fn("finPlanSaveTarget"), /state\.financialSettings\?\.planSave\?\.\[activeWorkspaceId\]/, "guardar é por espaço");
  // Sem renda no mês não aparece um "falta" enganoso: o plano pede a renda.
  assert.match(fn("renderFinPlan"), /if \(plan\.income <= 0 && plan\.phase !== "past"\) \{/);
});

test("testar uma compra desenha a compra na barra e diz se cabe", () => {
  const bar = fn("finPlanBarHtml");
  assert.match(bar, /<i class="is-buy\$\{buyFits \? "" : " is-over"\}"/);
  const upd = fn("finPlanUpdateTest");
  assert.match(upd, /<b>Cabe no plano\.<\/b>/);
  assert.match(upd, /<b>Não cabe agora\.<\/b> Faltariam/);
  assert.match(upd, /A próxima entrada prevista é/);
  assert.match(html, /<p id="finPlanTestResult" class="bf-plan-test-out" role="status" aria-live="polite">/);
  assert.match(fn("openFinanceSimulator"), /openFinPlanTest\(\);/);
});

test("Pulsinho: leitura do mês e perguntas que abrem a conversa", () => {
  const reading = fn("finPlanReading");
  assert.match(reading, /faltam \$\{formatCurrency\(-plan\.free\)\} para fechar o mês/);
  assert.match(reading, /está quase no limite: restam/);
  assert.match(reading, /if \(hot\.projected > hot\.limit\)/, "'acelerado' só quando a projeção passa do limite");
  const ask = fn("askPulsinhoAbout");
  assert.match(ask, /setView\("dashboard"\);/);
  assert.match(ask, /askPulsinhoFromDashboard\(question\);/);
  assert.match(html, /<div class="bf-ask" id="finAnalysisAsk"/);
  assert.match(css, /\.bf-ask-chip \{/);
});

test("Análise enxuta: sem simulador, uso do orçamento e recentes repetidos", () => {
  const an = html.slice(html.indexOf('data-fin-panel="analise"'), html.indexOf("<!-- /aba análise -->"));
  for (const piece of ["bf-rep", "bf-evo", "bf-cats", "bf-cmp", 'id="finCmpAvg"']) assert.match(an, new RegExp(piece));
  assert.doesNotMatch(an, /finSimulator|finBudgetCard|finRecentMini|finInsights/);
  for (const gone of ["renderFinBudget", "renderFinRecentMini", "renderFinInsights", "runFinanceSimulation", "finLocalForecast", "updateFinMood"]) {
    assert.doesNotMatch(app, new RegExp(`function ${gone}\\(`), gone);
  }
});

test("barra do plano: cores validadas nos dois temas e contagem suave do valor livre", () => {
  assert.match(css, /\.bf-plan \{ --pl-spent: var\(--pn-acc\); --pl-bills: #e8930c; --pl-save: #0f9f95;/);
  assert.match(css, /:root\[data-theme="dark"\] \.bf-plan, [^{]+\{ --pl-spent: var\(--pa-t70\); --pl-bills: #c9841a; --pl-save: #1aa99e; --pl-link: var\(--pa-t50\); \}/);
  assert.match(read("src/web-motion.js"), /\.bf-plan-hero > strong/);
});
