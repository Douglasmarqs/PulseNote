"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const app = appSource();
const html = fs.readFileSync(path.join(__dirname, "..", "src/index.html"), "utf8");

test("orçamentos: restante, por dia, ritmo e projeção por categoria", () => {
  const block = app.slice(app.indexOf("function finBudgetStats(goal, monthKey)"), app.indexOf("function finCategoryAverage("));
  assert.match(block, /const perDay = daysLeft > 0 \? Math\.max\(0, limit - spent\) \/ daysLeft : 0;/);
  assert.match(block, /day >= 5 && !fixedCat \? \(\(spent - ahead\) \/ day\) \* daysInMonth \+ ahead : spent/, "projeção só depois do 5º dia, contas futuras contam uma vez");
  assert.match(block, /level = spent > limit \? "over"/);
  assert.match(app, /class="bb-bar" aria-hidden="true"><i style="width:\$\{Math\.min\(100, b\.pct\)\}%"><\/i>\$\{b\.running \? `<em style="left:/, "marca do ritmo em cada barra");
  assert.doesNotMatch(app, /bb-gauge/, "o medidor antigo não volta");
  assert.match(block, /const fixedCat = BB_FIXED_CATEGORIES\.has\(goal\.categoryId\);/, "contas fixas (aluguel, assinaturas) não são extrapoladas");
  assert.match(app, /Acaba dia \$\{b\.runOutDay\} nesse ritmo/, "dia em que o limite acaba no ritmo atual");
});

test("orçamentos: sugestão de limite pela média e contexto no modal", () => {
  assert.match(app, /function finSuggestedLimit\(categoryId\)/);
  assert.match(app, /data-budget-suggest/);
  assert.match(html, /id="finGoalsInsight"/);
  assert.match(app, /data-goal-suggest/);
});

test("orçamentos: aviso aos 80% e ao passar, com restante por dia e atalho", () => {
  const block = app.slice(app.indexOf("function checkFinGoalAlert"), app.indexOf("function saveExpense("));
  assert.match(block, /pct >= 80 && pct <= 100/);
  assert.match(block, /actionLabel: "Ver limite"/);
  assert.match(block, /\/dia até o fim do mês/);
});

test("orçamentos: situação com ícone + texto e quem pede atenção primeiro (lista única)", () => {
  const block = app.slice(app.indexOf("function finBudgetStatus(b)"), app.indexOf("function finBudgetChip("));
  for (const label of ["Estourou", "Quase no limite", "Acima do ritmo", "Sem gastos", "No ritmo"]) assert.match(block, new RegExp(label));
  assert.doesNotMatch(app, /Pedem atenção|Dentro do ritmo<|bb-group/);
  assert.match(app, /const rank = \(b\) => \(b\.state === "over" \? 2 : b\.state === "risk" \? 1 : 0\);/);
});

test("orçamentos: painel do limite com gráfico de ritmo, gastos e ajuste rápido", () => {
  assert.match(app, /function openBudgetSheet\(categoryId, draftLimit, \{ builder = false \} = \{\}\)/);
  const chart = app.slice(app.indexOf("function finBudgetChartHtml(b, monthKey)"), app.indexOf("function finBudgetSheetHtml("));
  assert.match(chart, /class="bb-c-ideal"/, "linha do ritmo ideal");
  assert.match(chart, /class="bb-c-limit"/, "linha do limite");
  assert.match(chart, /if \(cut > 0 && b\.spent > cum\[cut\]\) cum\[cut\] = b\.spent;/, "gráfico fecha com o total do cartão");
  assert.match(chart, /Gasto acumulado/);
  assert.match(app, /data-bb-step/);
  assert.match(app, /data-budget-suggest-all/);
  assert.match(app, /openBudgetSheet\(categoryId\); \}\); \};/, "aviso 'Ver limite' abre o painel");
});

test("orçamentos 2.0: alerta com folga, criar pelo painel e arrastar para fechar", () => {
  const stats = app.slice(app.indexOf("function finBudgetStats(goal, monthKey)"), app.indexOf("function finCategoryAverage("));
  assert.match(stats, /running && day >= 7 && projected > limit \* 1\.1 && pct > expectedPct \+ 10/, "acima do ritmo só com folga");
  assert.match(app, /function finBudgetPickerHtml\(\)/);
  assert.match(app, /document\.querySelector\("#finOpenGoalsModal"\)\?\.addEventListener\("click", \(\) => openBudgetSheet\(\)\);/);
  assert.match(app, /function attachSheetDrag\(wrap, onClose\)/);
  assert.match(app, /if \(\/\^\\d\{1,3\}\(\\\.\\d\{3\}\)\+\$\/\.test\(raw\)\) return Number\(raw\.replace\(\/\\\.\/g, ""\)\);/, "4.550 é milhar");
});

test("posso gastar: prévia do efeito no limite ao preencher a despesa", () => {
  assert.match(html, /id="expenseImpact" class="bf-impact bf-wide" aria-live="polite" hidden/);
  const block = app.slice(app.indexOf("function updateExpenseImpact()"), app.indexOf("// Remove acentos e caixa"));
  assert.match(block, /if \(type !== "despesa" \|\| !amount \|\| !categoryId\) return hide\(\);/);
  assert.match(block, /Passa o limite de \$\{name\} em/);
  assert.match(block, /editing\.category === categoryId/, "editar não conta o valor duas vezes");
  assert.match(app, /if \(event\.target\.id === "expenseAmount"\) updateExpenseImpact\(\);/);
});

test("limites 3.0: resumo do mês e plano de gastos montado em um toque", () => {
  const hero = app.slice(app.indexOf("function finBudgetHeroHtml(stats)"), app.indexOf("function finBudgetHeroHtml(stats)") + 4000);
  assert.match(hero, /Ainda dá para gastar/);
  assert.match(hero, /A previsão do mês aparece a partir do dia 7/, "sem previsão absurda no começo do mês");
  assert.match(app, /data-budget-builder/);
  for (const fn of ["finBudgetBuilderInit", "finBudgetBuilderDistribute", "finBudgetBuilderHtml", "applyBudgetBuilder"]) assert.match(app, new RegExp(`function ${fn}\\(`), fn);
  assert.match(app, /Seu plano de gastos em 30 segundos/, "estado vazio convida a montar o plano");
  assert.match(app, /Digite quanto entra por mês/, "sem renda, o botão explica o que falta");
});
