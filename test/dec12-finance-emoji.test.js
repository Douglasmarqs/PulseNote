"use strict";

// Emoji do lançamento = o que foi comprado/recebido (IA → palavras →
// categoria), na confirmação do WhatsApp e no resumo do Pulsinho.
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../api/_lib/financeEmoji");
const { normalizeAction } = require("../api/_lib/pulsinhoActions");
const { buildCategoryList } = require("../api/_lib/financeCategories");
const { formatWhatsAppFinanceConfirmation } = require("../api/whatsapp-webhook")._test;
const fs = require("node:fs");

const categories = buildCategoryList({});
const ctx = (extra = {}) => ({ state: {}, categories, today: "2026-12-11", nowTime: "10:00", channel: "whatsapp", ...extra });

test("emoji: só um emoji válido; IA → palavras → categoria → padrão", () => {
  assert.equal(E.cleanFinanceEmoji("⛽"), "⛽");
  assert.equal(E.cleanFinanceEmoji(" 🍕 pizza"), "🍕");
  assert.equal(E.cleanFinanceEmoji("👨‍👩‍👧"), "👨‍👩‍👧", "emoji composto inteiro");
  assert.equal(E.cleanFinanceEmoji("pizza"), "");
  assert.equal(E.cleanFinanceEmoji("🖕"), "");
  assert.equal(E.cleanFinanceEmoji("✅"), "", "✅ é do app, não de gasto");
  const cases = [
    ["Gasolina", "despesa", "⛽"], ["Abasteci no posto", "despesa", "⛽"], ["Uber pro trabalho", "despesa", "🚕"],
    ["iFood", "despesa", "🛵"], ["Pizza", "despesa", "🍕"], ["Açaí", "despesa", "🍧"], ["Farmácia", "despesa", "💊"],
    ["Conta de luz", "despesa", "💡"], ["Ração do cachorro", "despesa", "🐾"], ["Netflix", "despesa", "📺"],
    ["Supermercado", "despesa", "🛒"], ["Café", "despesa", "☕"], ["Salário", "receita", "💼"], ["Vendi a bike na OLX", "receita", "🏷️"],
    ["Gasolina do Gol", "despesa", "⛽"],
  ];
  for (const [text, type, emoji] of cases) assert.equal(E.guessFinanceEmoji(text, type), emoji, text);
  assert.equal(E.guessFinanceEmoji("Comprei um Gol", "despesa"), "", "carro não vira avião");
  assert.equal(E.financeEmoji({ emoji: "🚲", description: "Bicicleta" }), "🚲", "o da IA vence");
  assert.equal(E.financeEmoji({ description: "Coisa aleatória", categoryLabel: "🔧 Manutenção e Reparos" }), "🔧");
  assert.equal(E.financeEmoji({ description: "Coisa", type: "despesa" }), "💸");
  assert.equal(E.financeEmoji({ description: "Coisa", type: "receita" }), "💰");
});

test("Pulsinho: o lançamento guarda o emoji e o resumo começa com ele", () => {
  const ai = normalizeAction({ type: "add_transaction", amount: 150, title: "Gasolina", categoryId: "transporte", emoji: "⛽" }, ctx());
  assert.equal(ai.action.record.emoji, "⛽");
  assert.match(ai.action.summary, /^⛽ Gasto de R\$\s150,00 — Gasolina \((?!⛽)/u, "sem repetir o emoji na categoria");
  const words = normalizeAction({ type: "add_transaction", amount: 40, title: "Ração", categoryId: "pet", emoji: "não sei" }, ctx());
  assert.equal(words.action.record.emoji, "🐾", "emoji inválido da IA → palavras");
  const income = normalizeAction({ type: "add_transaction", amount: 5000, title: "Salário", transactionType: "receita", categoryId: "salario" }, ctx());
  assert.match(income.action.summary, /^💼 Receita de R\$\s5\.000,00/);
  // Corrigir a descrição troca o emoji junto.
  const state = { finances: [{ id: "f1", type: "despesa", amount: 30, description: "Gasolina", emoji: "⛽", category: "transporte", date: "2026-12-11" }] };
  const edit = normalizeAction({ type: "edit_transaction", targetId: "f1", title: "Pizza" }, ctx({ state }));
  if (edit.ok) assert.equal(edit.action.patch.emoji, "🍕");
});

test("confirmação do WhatsApp: emoji do que foi comprado e o da categoria", () => {
  const record = { id: "wa_abc123", type: "despesa", amount: 150, description: "Gasolina", category: "transporte", date: "2026-12-11", emoji: "⛽" };
  const text = formatWhatsAppFinanceConfirmation(record, record, categories);
  const cat = categories.find((c) => c.id === "transporte");
  const catEmoji = E.categoryEmoji(cat.label);
  assert.match(text, /^⛽ Descrição: Gasolina$/m);
  assert.match(text, new RegExp(`^${catEmoji} Categoria: `, "m"));
  assert.doesNotMatch(text, /📝 Descrição|🗂️ Categoria/);
  // Registro antigo (sem emoji) também ganha um pelas palavras.
  const old = { ...record, emoji: undefined, description: "Farmácia", category: "saude" };
  assert.match(formatWhatsAppFinanceConfirmation(old, old, categories), /^💊 Descrição: Farmácia$/m);
  // Sem pista nenhuma: emoji da categoria.
  const vague = { ...record, emoji: undefined, description: "Diversos", category: "manutencao" };
  assert.match(formatWhatsAppFinanceConfirmation(vague, vague, categories), /^🔧 Descrição: Diversos$/m);
});

test("IA pede o emoji nos dois caminhos (Pulsinho e comando rápido)", () => {
  const brain = fs.readFileSync(require.resolve("../api/_lib/pulsinhoBrain.js"), "utf8");
  assert.match(brain, /emoji: em add_transaction, UM emoji do que foi comprado\/recebido/);
  assert.match(brain, /emoji: \{ type: "string" \}/);
  const quick = fs.readFileSync(require.resolve("../api/_lib/parseCommandIntent.js"), "utf8");
  assert.match(quick, /- "emoji": UM emoji do que foi comprado\/recebido/);
  assert.match(quick, /entry: \{ type: finalType, amount, categoryId, description, date, \.\.\.\(emoji \? \{ emoji \} : \{\}\) \}/);
  const hook = fs.readFileSync(require.resolve("../api/whatsapp-webhook.js"), "utf8");
  assert.match(hook, /const emoji = cleanFinanceEmoji\(entry\.emoji\) \|\| guessFinanceEmoji\(entry\.description, entry\.type\)/);
  assert.match(hook, /\.\.\.editedEmoji\(finances\[idx\], patch\)/);
});

test("app: o emoji da IA vira o ícone do lançamento quando a descrição não basta", () => {
  const app = fs.readFileSync(require.resolve("../src/app.js"), "utf8");
  assert.match(app, /function finEmojiIconName\(entry\) \{[^]*?FIN_EMOJI_SVG\[emoji\]/);
  assert.match(app, /return finDescriptionIconName\(entry\.description, entry\.type\)\n    \|\| finEmojiIconName\(entry\)\n    \|\| finCategoryIconName\(entry\.category\)/);
  assert.match(app, /const byText = finDescriptionIconName\(entry\.description, entry\.type\) \|\| finEmojiIconName\(entry\);/);
  // todo emoji que o servidor escolhe pelas palavras tem ícone no app
  const map = app.match(/const FIN_EMOJI_SVG = \{([^]*?)\n\};/)[1];
  const keys = new Set([...map.matchAll(/"([^"]+)":"/g)].map((m) => m[1]));
  const words = fs.readFileSync(require.resolve("../api/_lib/financeEmoji.js"), "utf8");
  const used = [...words.matchAll(/\/, "([^"]+)"\]/g)].map((m) => m[1]);
  assert.ok(used.length > 40);
  assert.deepEqual(used.filter((e) => !keys.has(e) && !keys.has(e.replace(/️/g, ""))), []);
});
