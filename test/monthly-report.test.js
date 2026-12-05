const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildMonthlyReport, reportPlainText, shiftMonth } = require("../src/monthly-insights.js");
const { buildNotifications, buildMonthlyReportNotification, cooldownHoursFor } = require("../api/send-reminders")._test;
const serverPrefs = require("../api/_lib/notificationPrefs");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
let seq = 0;
const tx = (date, amount, category, description = category, type = "despesa", extra = {}) => ({ id: `t${seq++}`, date, amount, category, description, type, ...extra });
const NAMES = { alimentacao: "Restaurante/Delivery", mercado: "Mercado", moradia: "Moradia", transporte: "Transporte", viagem: "Viagem", salario: "Salário", lazer: "Lazer" };
const nameOf = (id) => NAMES[id] || id;

function history() {
  const list = [];
  for (const m of ["2026-08", "2026-09", "2026-10"]) {
    list.push(tx(`${m}-05`, 5000, "salario", "Salário", "receita"), tx(`${m}-06`, 1500, "moradia", "Aluguel"),
      tx(`${m}-10`, 600, "alimentacao", "iFood"), tx(`${m}-12`, 900, "mercado", "Mercado"), tx(`${m}-15`, 300, "transporte", "Uber"));
  }
  return list;
}

test("relatório: resumo do mês e 3 aprendizados sobre assuntos diferentes", () => {
  const finances = [...history(),
    tx("2026-11-05", 5000, "salario", "Salário", "receita"), tx("2026-11-06", 1500, "moradia", "Aluguel"),
    tx("2026-11-08", 700, "alimentacao", "iFood"), tx("2026-11-14", 530, "alimentacao", "Restaurante"),
    tx("2026-11-12", 650, "mercado", "Mercado"), tx("2026-11-15", 320, "transporte", "Uber")];
  const report = buildMonthlyReport({ finances, finGoals: [{ categoryId: "alimentacao", limit: 900 }, { categoryId: "mercado", limit: 900 }], monthKey: "2026-11", categoryName: nameOf });
  assert.equal(report.ready, true);
  assert.equal(report.monthName, "novembro");
  assert.equal(report.receitas, 5000);
  assert.equal(report.despesas, 3700);
  assert.equal(report.saldo, 1300);
  assert.equal(report.savingsRate, 26);
  assert.equal(report.despesasChange, 12);
  assert.equal(report.insights.length, 3);
  const [first, ...rest] = report.insights;
  assert.equal(first.title, "Restaurante/Delivery subiu 105%");
  assert.equal(first.text, "Foram R$ 1.230, contra a média de R$ 600 — R$ 630 a mais.");
  assert.deepEqual(first.compare, { label: "nov", value: 1230, baseLabel: "média", base: 600 });
  // O limite estourado também é de Restaurante: cede lugar a outro assunto.
  assert.ok(!rest.some((item) => item.id.startsWith("budgets:over:alimentacao")));
  assert.deepEqual(rest.map((item) => item.title), ["Você guardou 26% do que entrou", "Mercado caiu 28%"]);
  assert.ok(report.insights.every((item) => !("score" in item) && !("focus" in item)));
});

test("relatório só fica pronto com 5 despesas e respeita o espaço", () => {
  const few = [tx("2026-11-02", 100, "mercado"), tx("2026-11-03", 50, "lazer"), tx("2026-11-04", 30, "lazer"), tx("2026-11-05", 80, "mercado", "Feira", "despesa", { workspaceId: "family" })];
  const report = buildMonthlyReport({ finances: few, monthKey: "2026-11" });
  assert.equal(report.ready, false);
  assert.equal(report.expensesCount, 3);
  assert.deepEqual(report.insights, []);
  assert.equal(reportPlainText(report), "");
  assert.equal(buildMonthlyReport({ finances: few, monthKey: "nov" }), null);
});

test("aprendizados: saldo negativo, gasto novo, gastinhos, fim de semana e gasto que pesou", () => {
  const finances = [...history(), tx("2026-11-05", 3000, "salario", "Salário", "receita"), tx("2026-11-06", 1500, "moradia", "Aluguel"), tx("2026-11-20", 1800, "viagem", "Passagem para Recife")];
  for (let d = 1; d <= 14; d++) finances.push(tx(`2026-11-${String(d).padStart(2, "0")}`, 18, "alimentacao", "Café"));
  const report = buildMonthlyReport({ finances, monthKey: "2026-11", categoryName: nameOf });
  const ids = report.insights.map((item) => item.id);
  assert.ok(ids.includes("savings:neg"), ids.join());
  assert.equal(report.insights.find((item) => item.id === "savings:neg").text, "As despesas passaram as receitas em R$ 552.");
  assert.ok(ids.includes("catNew:viagem"), ids.join());
  // Aluguel se repete todo mês: nunca vira "um gasto que pesou".
  assert.ok(!ids.some((id) => id.startsWith("biggest:")) || !ids.some((id) => /Aluguel/.test(id)));

  const weekend = [...history()];
  for (const d of ["07", "08", "14", "15", "21", "22", "28", "29"]) weekend.push(tx(`2026-11-${d}`, 200, "lazer", `Passeio ${d}`));
  weekend.push(tx("2026-11-10", 100, "mercado", "Mercado"), tx("2026-11-11", 100, "transporte", "Uber"));
  const wk = buildMonthlyReport({ finances: weekend, monthKey: "2026-11", categoryName: nameOf });
  const fds = wk.insights.find((item) => item.kind === "weekend");
  assert.ok(fds, wk.insights.map((item) => item.id).join());
  // Novembro/2026 começa num domingo: 9 dos 30 dias são fim de semana.
  assert.equal(fds.text, "R$ 1.600 em sábados e domingos, que são só 30% dos dias do mês.");
});

test("texto do WhatsApp em uma linha e aviso do dia 1 ao 3", () => {
  const finances = [...history(),
    tx("2026-11-05", 5000, "salario", "Salário", "receita"), tx("2026-11-06", 1500, "moradia", "Aluguel"),
    tx("2026-11-08", 700, "alimentacao", "iFood"), tx("2026-11-14", 530, "alimentacao", "Restaurante"),
    tx("2026-11-12", 650, "mercado", "Mercado"), tx("2026-11-15", 320, "transporte", "Uber")];
  const state = { finances, finGoals: [] };
  const n = buildMonthlyReportNotification(state, "2026-12-01");
  assert.equal(n.key, "monthlyReport");
  assert.equal(n.occurrence, "2026-11");
  assert.equal(n.title, "Novembro em 3 aprendizados");
  assert.equal(n.view, "finances");
  assert.equal(n.itemId, "report:2026-11");
  assert.match(n.plain, /^seu relatório de novembro chegou: 1\) Restaurante\/Delivery subiu 105%/);
  assert.match(n.plain, /Para não receber o relatório: Configurações › Notificações\.$/);
  assert.doesNotMatch(n.plain, /[\n\t]| {5,}/);
  assert.ok(buildMonthlyReportNotification(state, "2026-12-03"));
  assert.equal(buildMonthlyReportNotification(state, "2026-12-04"), null);
  assert.equal(buildMonthlyReportNotification({ finances: [] }, "2026-12-01"), null);
  assert.equal(cooldownHoursFor("monthlyReport"), 0);

  const now = new Date("2026-12-01T13:00:00Z");
  const keys = (prefs) => buildNotifications({ ...state, notificationPrefs: prefs }, "2026-12-01", now, "America/Sao_Paulo").map((item) => item.key);
  assert.ok(keys(undefined).includes("monthlyReport"));
  assert.ok(!keys({ monthlyReport: false }).includes("monthlyReport"));
  assert.equal(serverPrefs.notificationCategory("monthlyReport"), "monthlyReport");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
});

test("cartão do relatório na aba Análise, aviso de novo e opção de desligar", () => {
  const html = read("src/index.html");
  const app = appSource();
  const css = read("src/finance-v2.css");
  assert.match(html, /<div class="bf-an">\s*<section class="bd-card bf-rep" id="finReport" aria-labelledby="finRepTitle">[\s\S]*?<div id="finRepBody" class="bf-rep-body"><\/div>/);
  assert.match(html, /<script src="\/src\/monthly-insights\.js\?v=\d+"><\/script>/);
  assert.match(app, /renderFinCategoryBars\(entries, despesas, monthKey\);\n  renderFinReport\(\);\n  renderFinAnalysisExtras\(monthKey\);/);
  assert.match(app, /if \(target === "analise"\) markFinReportSeen\(\);/);
  assert.match(app, /\{ key: "monthlyReport", icon: "sparkle", label: "Relatório do mês"/);
  assert.match(app, /if \(String\(itemId\)\.startsWith\("report:"\)\) \{/);
  // O <p> do cartão vence o reset genérico ".bd-shell p".
  assert.match(css, /^\.bf-rep \.bf-rep-copy p, /m);
  assert.match(css, /\.bf\.bf-anim \.bf-rep-item \{ animation: cardRise/);
  assert.match(css, /\.bf\.bf-anim \.bf-rep-cmp i, #financesView \.bf-tabs \.fin-tab-btn\.has-new::before \{ animation: none !important; \}/);
});
