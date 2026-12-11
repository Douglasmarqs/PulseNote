"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { callName } = require("../api/_lib/nickname");
const { buildSystemPrompt, firstName } = require("../api/_lib/pulsinhoBrain");
const hook = require("../api/whatsapp-webhook")._test;

const now = { today: "2026-12-11", weekday: "sexta-feira", time: "19:20" };
const promptFor = (name) => buildSystemPrompt({ name, now, channel: "whatsapp", context: {}, categories: [] });

function fakeFb(data) {
  const doc = { get: async () => ({ exists: true, data: () => ({ data }) }) };
  const db = { collection: () => ({ doc: () => doc, where: () => ({ get: async () => ({ docs: [], empty: true }) }) }) };
  return { firestore: () => db };
}

test("WhatsApp: apelido salvo no app vira o nome usado pela IA na mesma mensagem", async () => {
  const store = { messageId: "m1", userName: "Douglas Marques" };
  await new Promise((resolve, reject) => hook.messageContext.run(store, () => {
    hook.getUserCategoriesAndContext(fakeFb({ nickname: "Dodô" }), "uid-1").then(resolve, reject);
  }));
  assert.equal(firstName(store.userName), "Dodô");
  const prompt = promptFor(store.userName);
  assert.match(prompt, /pediu para ser chamada de "Dodô"/);
  assert.match(prompt, /Nunca use o nome da conta nem outro nome que apareça na conversa/);
  assert.doesNotMatch(prompt, /Douglas/);
});

test("WhatsApp: sem apelido continua pelo nome da conta", async () => {
  const store = { messageId: "m2", userName: "Douglas Marques" };
  await new Promise((resolve, reject) => hook.messageContext.run(store, () => {
    hook.getUserCategoriesAndContext(fakeFb({}), "uid-1").then(resolve, reject);
  }));
  assert.equal(firstName(store.userName), "Douglas");
  assert.match(promptFor(store.userName), /A pessoa se chama Douglas\./);
});

test("apelido com mais de uma palavra é usado inteiro", () => {
  assert.match(promptFor(callName({ nickname: "Dona Maria" }, "Maria Silva")), /chamada de "Dona Maria"/);
});

test("app: apelido salva ao sair do campo e vai na hora para a nuvem", () => {
  const app = fs.readFileSync(path.join(__dirname, "../src/app.js"), "utf8");
  const fn = app.match(/function applyNickname\(\) \{[^]*?\n  \}\n/)[0];
  assert.match(fn, /saveState\(\);\n    syncToServer\(\);/);
  assert.match(app, /nickInput\?\.addEventListener\("change", \(\) => \{[^]*?applyNickname\(\)/);
  assert.match(app, /const nickResult = applyNickname\(\);/, "o botão Salvar alterações usa o mesmo caminho");
  assert.match(fs.readFileSync(path.join(__dirname, "../src/boards.css"), "utf8"), /\.st-hint\.is-saved \{/);
});

test("Resultado do mês: valor da legenda não sai invertido (,97 2.624 R$)", () => {
  const css = fs.readFileSync(path.join(__dirname, "../src/boards.css"), "utf8");
  // A inversão vale só para o item da legenda, não para as partes do valor
  // (R$, inteiro, centavos) que o web-motion.js cria dentro dele.
  assert.match(css, /\.bd-res-ends > span:last-child \{ flex-direction: row-reverse; \}/);
  assert.doesNotMatch(css, /\.bd-res-ends span(:last-child)? \{/);
});
