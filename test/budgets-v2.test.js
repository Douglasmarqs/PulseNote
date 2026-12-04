"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = fs.readFileSync(path.join(__dirname, "..", "src/app.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "..", "src/index.html"), "utf8");

test("orçamentos: restante, por dia, ritmo e projeção por categoria", () => {
  const block = app.slice(app.indexOf("function finBudgetStats(goal, monthKey)"), app.indexOf("function finCategoryAverage("));
  assert.match(block, /const perDay = daysLeft > 0 \? Math\.max\(0, limit - spent\) \/ daysLeft : 0;/);
  assert.match(block, /day >= 5 \? \(spent \/ day\) \* daysInMonth : spent/, "projeção só depois do 5º dia");
  assert.match(block, /state = spent > limit \? "over"/);
  assert.match(app, /class="bf-bud-tick"/, "marca de onde deveria estar hoje");
  assert.match(app, /class="bf-bud-sum"/);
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
