"use strict";
// Painel: Vitrine e lançamentos (src/console/vitrine.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const vitrine = read("src/console/vitrine.js");
const html = read("src/console.html");

test("página registrada na área Planos (primeira da área), com script e estilo próprios", () => {
  assert.match(read("src/console/pages.js"), /\{g:"Planos",id:"vitrine",n:"Vitrine e lançamentos",s:"Vitrine",ic:"rocket",k:"t"\},\n \{g:"Planos",id:"planos"/);
  assert.match(html, /<script defer src="\/src\/console\/money\.js\?v=4"><\/script>\n<script defer src="\/src\/console\/vitrine\.js\?v=3"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\/src\/console-vitrine\.css\?v=1">/);
  assert.match(vitrine, /^V\.vitrine=\(\)=>\{/m);
  assert.match(vitrine, /^V\.vitrine\.after=/m);
});

test("situação do plano: rascunho, desativado, no ar e pronto", () => {
  const tierOf = new Function(`${vitrine.match(/function tierOf\(p\)\{[^\n]+/)[0]}; return tierOf;`)();
  assert.equal(tierOf({ isNew: true, active: true, pub: true }).l, "Rascunho");
  assert.equal(tierOf({ active: false, pub: true }).l, "Desativado");
  assert.equal(tierOf({ active: true, pub: true }).l, "No ar");
  assert.equal(tierOf({ active: true, pub: false }).l, "Pronto");
});

test("lançar e tirar da vitrine passam por confirmação e salvam pelo plan-save", () => {
  assert.match(vitrine, /"vt-launch":id=>vtSetPub\(id,true\)/);
  assert.match(vitrine, /"vt-toggle":\(id,el\)=>\{[^}]*vtSetPub\(id,!p\.pub\)/);
  assert.match(vitrine, /function vtSetPub\(id,pub\)\{[\s\S]*?wizard\(\{[\s\S]*?post\("plan-save",body\)/);
  // Usa o que está publicado (SAVED), sem publicar edições pendentes do Estúdio.
  assert.match(vitrine, /const p=SAVED\.find\(x=>x\.id===id\);if\(!p\)return;/);
});

test("formas de pagamento: nunca todas desligadas, salvas na configuração", () => {
  assert.match(vitrine, /if\(!PAY_KEYS\.some\(x=>next\[x\]\)\)\{toast\("Deixe pelo menos uma forma de pagamento ligada"/);
  assert.match(vitrine, /saveConfig\(\{payment:\{methods:next\}\}/);
  assert.match(vitrine, /saveConfig\(\{payment:\{pixKey,pixHolder,pixCity\}\},"Dados do Pix salvos"\)/);
  assert.match(read("src/console/data.js"), /payment_methods_empty:"Deixe pelo menos uma forma de pagamento ligada\."/);
});

test("cobranças do app: Pix direto pode ser marcado como recebido; forma aparece certa", () => {
  const data = read("src/console/data.js");
  assert.match(data, /manual:c\.source==="manual"\|\|\(c\.source==="plan_pix"&&c\.provider==="pix_manual"\)/);
  assert.match(data, /method:c\.method==="boleto"\?"Boleto":c\.method==="card"\?"Cartão"/);
  assert.match(data, /payment:"Pagamento"\}/);
});

test("prévia fictícia: tem plano pronto para lançar e formas de pagamento", () => {
  const preview = read("src/admin-preview.js");
  assert.match(preview, /\{ id: "casal", name: "Casal",[^\n]*visibility: "private"/);
  assert.match(preview, /methods: \{ card: true, pix: true, boleto: false \}/);
  assert.match(preview, /return fail\("payment_methods_empty", 400\)/);
});
