const test = require("node:test");
const assert = require("node:assert/strict");
const { detectSubscriptions, isSubscriptionLike, subscriptionKey } = require("../src/subscription-detector.js");
const { appSource } = require("./helpers/app-source");

const TODAY = "2026-12-14";
const tx = (date, amount, description, category = "lazer", extra = {}) => ({ id: `${description}-${date}`, type: "despesa", amount, description, category, date, workspaceId: "personal", ...extra });

test("detecta uma assinatura mensal pelo nome do serviço, mesmo fora da categoria", () => {
  const result = detectSubscriptions({
    today: TODAY,
    finances: [tx("2026-10-09", 39.9, "Netflix"), tx("2026-11-09", 39.9, "Netflix"), tx("2026-12-09", 44.9, "Netflix")],
  });
  assert.equal(result.items.length, 1);
  const [netflix] = result.items;
  assert.equal(netflix.cadence, "monthly");
  assert.equal(netflix.source, "detected");
  assert.equal(netflix.amount, 44.9);
  assert.equal(netflix.day, 9);
  assert.equal(netflix.nextDate, "2027-01-09");
  assert.deepEqual(netflix.priceChange, { from: 39.9, to: 44.9, diff: 5, since: "2026-12-09" });
  assert.equal(result.monthlyTotal, 44.9);
  assert.equal(result.yearlyTotal, 538.8);
  assert.equal(result.increases.length, 1);
});

test("ignora compras frequentes, parcelas, contas de consumo e assinaturas paradas", () => {
  const result = detectSubscriptions({
    today: TODAY,
    finances: [
      // Várias compras no mesmo mês: não é assinatura.
      tx("2026-11-02", 80, "Assinatura revista"), tx("2026-11-12", 50, "Assinatura revista"), tx("2026-11-20", 40, "Assinatura revista"),
      tx("2026-12-03", 80, "Assinatura revista"), tx("2026-12-10", 60, "Assinatura revista"),
      // Parcelas.
      tx("2026-11-05", 120, "Notebook 3/10", "assinaturas"), tx("2026-12-05", 120, "Notebook 4/10", "assinaturas"),
      // Conta de consumo fixa, sem cara de assinatura.
      tx("2026-11-10", 180, "Conta de luz", "contas"), tx("2026-12-10", 175, "Conta de luz", "contas"),
      // Cancelada: última cobrança há 3 meses.
      tx("2026-07-15", 21.9, "Spotify"), tx("2026-08-15", 21.9, "Spotify"), tx("2026-09-15", 21.9, "Spotify"),
    ],
  });
  assert.deepEqual(result.items.map((item) => item.name), []);
});

test("encontra cobrança anual e divide o custo por mês", () => {
  const result = detectSubscriptions({
    today: TODAY,
    finances: [tx("2025-03-02", 199, "Amazon Prime"), tx("2026-03-02", 166.8, "Amazon Prime"), tx("2026-08-20", 479, "Plano anual Duolingo")],
  });
  const names = Object.fromEntries(result.items.map((item) => [item.name, item]));
  assert.equal(names["Amazon Prime"].cadence, "annual");
  assert.equal(names["Amazon Prime"].monthly, 13.9);
  assert.equal(names["Amazon Prime"].nextDate, "2027-03-02");
  assert.equal(names["Amazon Prime"].priceChange.diff, -32.2);
  assert.equal(names["Plano anual Duolingo"].cadence, "annual");
  assert.equal(result.increases.length, 0);
});

test("recorrências cadastradas entram como confirmadas e não duplicam o detectado", () => {
  const result = detectSubscriptions({
    today: TODAY,
    recurrents: [{ id: "r1", description: "Internet", amount: 149.9, type: "despesa", categoryId: "assinaturas", day: 20 }, { id: "r2", description: "Aluguel", amount: 1600, type: "despesa", categoryId: "moradia", day: 5 }],
    finances: [tx("2026-11-20", 139.9, "Internet", "assinaturas"), tx("2026-10-20", 139.9, "Internet", "assinaturas")],
  });
  assert.equal(result.items.length, 1);
  const [internet] = result.items;
  assert.equal(internet.source, "recurrent");
  assert.equal(internet.recurrentId, "r1");
  assert.equal(internet.nextDate, "2026-12-20");
  assert.equal(internet.lastDate, "2026-11-20");
  assert.equal(result.detectedCount, 0);
});

test("respeita o espaço de finanças e a lista de ignoradas", () => {
  const finances = [tx("2026-11-09", 39.9, "Netflix"), tx("2026-12-09", 39.9, "Netflix"), tx("2026-11-01", 55, "Spotify Família", "lazer", { workspaceId: "couple" }), tx("2026-12-01", 55, "Spotify Família", "lazer", { workspaceId: "couple" })];
  assert.equal(detectSubscriptions({ today: TODAY, finances, dismissed: [subscriptionKey("Netflix")] }).items.length, 0);
  const couple = detectSubscriptions({ today: TODAY, finances, workspaceId: "couple" });
  assert.deepEqual(couple.items.map((item) => item.name), ["Spotify Família"]);
});

test("reconhece serviços e categoria de assinatura", () => {
  assert.equal(isSubscriptionLike("Disney+", "lazer"), true);
  assert.equal(isSubscriptionLike("Mercado do bairro", "mercado"), false);
  assert.equal(isSubscriptionLike("Provedor", "assinaturas"), true);
  assert.equal(subscriptionKey("Netflix 09/2026"), "netflix");
});

const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("cartão de Assinaturas está ligado na aba Controle", () => {
  const html = read("src/index.html");
  const app = appSource();
  const css = read("src/finance-v2.css");
  assert.match(html, /<script src="\/src\/subscription-detector\.js\?v=\d+"><\/script>/);
  assert.match(html, /<section class="bd-card bf-subs" aria-labelledby="finSubsTitle">[\s\S]*?<div id="finSubsList" class="bs-wrap"><\/div>/);
  assert.match(html, /<symbol id="i-trend-down"/);
  assert.match(app, /renderFinUpcoming\(\);\n  bindFinUpcoming\(\);\n  renderFinSubscriptions\(\);\n  bindFinSubscriptions\(\);/);
  // Escolhas por espaço, com teto para não crescer para sempre.
  assert.match(app, /const entry = `\$\{activeWorkspaceId\}\|\$\{key\}`;/);
  assert.match(app, /\.slice\(-200\)/);
  // Mensal confirmada vira recorrência criada hoje (não duplica o mês atual).
  assert.match(app, /state\.finRecurrents\.push\(\{ id: crypto\.randomUUID\(\), description: item\.description, amount: item\.amount, type: "despesa"[^\n]*createdAt: todayIso \}\)/);
  // Faixas de aviso vencem o reset genérico ".bd-shell p".
  assert.match(css, /^\.bs-card \.bs-alert \{/m);
  assert.match(css, /^\.bb-hero \.bb-hero-msg \{/m);
  assert.match(css, /@keyframes bsArc/);
});
