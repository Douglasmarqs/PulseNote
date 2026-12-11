const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const { normalizeMoneyWords } = require("../api/_lib/moneyWords");
const { localExpenseFallback, extractAmountFromText } = require("../api/_lib/localTextFallback");
const { parseTextIntent } = require("../api/_lib/parseCommandIntent");
const { appSource } = require("./helpers/app-source");

const TODAY = "2026-12-07";
const YESTERDAY = "2026-12-06";
const CATEGORIES = [
  ["alimentacao", "🍔 Restaurante/Delivery"], ["mercado", "🛒 Mercado"], ["transporte", "🚗 Transporte"],
  ["contas", "💡 Contas e Utilidades"], ["lazer", "🎬 Lazer"], ["beleza", "💇 Beleza"], ["outros", "📦 Outros"],
].map(([id, label]) => ({ id, label, type: "despesa" }))
  .concat([{ id: "salario", label: "💼 Salário", type: "receita" }, { id: "outros_receita", label: "📦 Outros", type: "receita" }]);

// Mesmo parser local que roda no navegador (src/app.js), isolado do resto.
function appParser() {
  const source = appSource();
  const start = source.indexOf("const FIN_CATEGORY_KEYWORDS = {");
  const end = source.indexOf("return { type, amount, categoryId, description, date };", start);
  const closing = source.indexOf("\n}", end);
  assert.ok(start >= 0 && end > start && closing > end, "parser financeiro do app não encontrado");
  const context = {
    todayIso: TODAY,
    state: { customCategories: [] },
    expenseCategories: CATEGORIES.filter((c) => c.type === "despesa"),
    incomeCategories: CATEGORIES.filter((c) => c.type === "receita"),
    findCategory: (id) => CATEGORIES.find((c) => c.id === id) || { label: "📦 Outros" },
    toLocalIso: (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    normalizeMoneyWords,
  };
  vm.runInNewContext(`${source.slice(start, closing + 2)}\nglobalThis.parse = parseFinanceText;`, context);
  return context.parse;
}

// As quatro frases do pedido + variações comuns de valor por extenso.
const PHRASES = [
  ["gastei um real hoje", { amount: 1, date: TODAY, type: "despesa", categoryId: "outros", description: "Gasto" }],
  ["compra de 1 real", { amount: 1, date: TODAY, type: "despesa", categoryId: "outros", description: "Compra" }],
  ["almoço de R$ 32 ontem", { amount: 32, date: YESTERDAY, type: "despesa", categoryId: "alimentacao", description: "Almoço" }],
  ["paguei 10 reais no mercado", { amount: 10, date: TODAY, type: "despesa", categoryId: "mercado", description: "Mercado" }],
  ["gastei vinte e cinco reais no uber", { amount: 25, date: TODAY, type: "despesa", categoryId: "transporte", description: "Uber" }],
  ["recebi dois mil reais de salário", { amount: 2000, date: TODAY, type: "receita", categoryId: "salario" }],
  ["dez reais e cinquenta centavos de pão", { amount: 10.5, date: TODAY, type: "despesa", categoryId: "alimentacao", description: "Pão" }],
];

test("valor por extenso vira algarismo só quando colado à moeda", () => {
  assert.equal(normalizeMoneyWords("gastei um real hoje"), "gastei 1 real hoje");
  assert.equal(normalizeMoneyWords("Gastei vinte e cinco reais no Uber"), "Gastei 25 reais no Uber");
  assert.equal(normalizeMoneyWords("mil e duzentos reais de aluguel"), "1200 reais de aluguel");
  assert.equal(normalizeMoneyWords("cento e cinquenta reais farmácia"), "150 reais farmácia");
  assert.equal(normalizeMoneyWords("dez reais e cinquenta centavos"), "10,50 reais");
  assert.equal(normalizeMoneyWords("R$ trinta e dois no mercado"), "R$ 32 no mercado");
  assert.equal(normalizeMoneyWords("gastei 30 conto no bar"), "gastei 30 reais no bar");
  // Sem moeda colada, "um"/"uma" seguem como artigo.
  assert.equal(normalizeMoneyWords("comprei um livro de 40 reais"), "comprei um livro de 40 reais");
  assert.equal(normalizeMoneyWords("comprei uma coxinha por cinco reais"), "comprei uma coxinha por 5 reais");
  assert.equal(normalizeMoneyWords("almoço de R$ 32 ontem"), "almoço de R$ 32 ontem");
});

test("cópia do app (módulo ES) dá o mesmo resultado que a do servidor", async () => {
  // O pacote é CommonJS: copia o módulo ES para um .mjs temporário e importa.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pn-money-")), "money-words.mjs");
  fs.copyFileSync(path.join(__dirname, "../src/app/money-words.js"), file);
  const esm = await import(pathToFileURL(file).href);
  for (const text of ["gastei um real hoje", "dez reais e cinquenta centavos", "R$ trinta e dois", "recebi dois mil reais", "50 centavos bala", "comprei um livro"]) {
    assert.equal(esm.normalizeMoneyWords(text), normalizeMoneyWords(text), text);
  }
});

test("app (reconhecimento local) entende frases naturais", () => {
  const parse = appParser();
  for (const [text, expected] of PHRASES) {
    const result = parse(text);
    for (const [key, value] of Object.entries(expected)) assert.equal(result[key], value, `${text} → ${key}`);
  }
});

test("servidor (WhatsApp/Pulsinho, sem IA) entende as mesmas frases", async () => {
  for (const [text, expected] of PHRASES) {
    assert.equal(extractAmountFromText(text), expected.amount, `valor: ${text}`);
    const local = localExpenseFallback({ text, categories: CATEGORIES, todayIso: TODAY });
    assert.equal(local.amount, expected.amount, `fallback valor: ${text}`);
    assert.equal(local.date, expected.date, `fallback data: ${text}`);
    assert.equal(local.type, expected.type, `fallback tipo: ${text}`);
  }
  // Com categoria explícita, nem precisa de IA.
  const quick = await parseTextIntent({ text: "gastei vinte reais no uber", categories: CATEGORIES, today: TODAY, aiEnabled: false });
  assert.equal(quick.entry?.amount, 20);
  assert.equal(quick.entry?.categoryId, "transporte");
});

test("palavra inteira: 'gastei' não é a categoria 'gás' e acentos não cortam a descrição", () => {
  const parse = appParser();
  assert.equal(parse("gastei 15 reais").categoryId, "outros");
  assert.equal(parse("barbearia 40 reais").categoryId, "beleza");
  assert.equal(parse("paguei 3 no pão").description, "Pão");
  assert.equal(parse("gás 120 reais").categoryId, "contas");
});

test("Lançar com IA: uma linha no Novo lançamento, valor por extenso, resumo e Desfazer", () => {
  const app = appSource();
  const html = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "src", "index.html"), "utf8");
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "src", "boards.css"), "utf8");
  assert.match(app, /import \{ normalizeMoneyWords \} from "\.\/app\/money-words\.js\?v=\d+";/);
  assert.match(app, /const text = normalizeMoneyWords\(input\.value\.trim\(\)\);/);
  assert.match(app, /let working = normalizeMoneyWords\(text\)\.toLowerCase\(\);/);
  // campo de uma linha acima do formulário, com status falado ao leitor de tela
  assert.match(html, /<div class="bf-ai" id="aiQuickEntry">[^]*?id="aiQuickText"[^]*?id="aiQuickSubmit"[^]*?disabled[^]*?id="aiQuickStatus" role="status" aria-live="polite" hidden/);
  assert.doesNotMatch(html, /ou preencha os dados manualmente|aiQuickMascot/, "sem mascote nem texto extra");
  assert.ok(html.indexOf('id="aiQuickEntry"') < html.indexOf('id="expenseForm"'));
  // usa o mesmo chamador da foto (tempo-limite e erros claros) e cai no reconhecimento local
  const bind = app.slice(app.indexOf("function bindAiQuickEntry("), app.indexOf("const shownFinGoalAlerts"));
  assert.match(bind, /await finCallParser\(\{ text \}, \{ timeoutMs: 20000 \}\)/);
  assert.match(bind, /const local = parseFinanceText\(text\);/);
  assert.match(bind, /Inclua o valor na frase/);
  // resumo do que preencheu + Desfazer que volta o formulário como estava
  assert.match(bind, /undoSnap = expenseFormSnapshot\(\);/);
  assert.match(bind, /restoreExpenseForm\(undoSnap\);/);
  assert.match(bind, /Confira e toque em Registrar\./);
  assert.match(app, /function flashAiFilledFields\(\)/);
  assert.match(app, /recebi 1\.500 do freela/, "exemplo muda na aba Receita");
  assert.match(css, /month-closed \.bf-ai \{ opacity/);
  assert.match(css, /\.bf-input\.is-ai-filled \{ animation: bfAiFilled/);
  // espaço compartilhado só leitura também trava o campo
  assert.match(app, /"#expenseForm button", "#aiQuickText", "#finCloseMonth"/);
});
