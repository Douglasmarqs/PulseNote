"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { appSource } = require("./helpers/app-source");

const src = (file) => fs.readFileSync(path.join(__dirname, "../src", file), "utf8");

// Módulos ES do app copiados como .mjs (o projeto é CommonJS).
let loaded = null;
const load = () => {
  if (!loaded) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-trial-"));
    fs.writeFileSync(path.join(dir, "plan-cards.mjs"), src("plan-cards.js"));
    fs.writeFileSync(path.join(dir, "trial-notice.mjs"), src("trial-notice.js").replace('from "./plan-cards.js"', 'from "./plan-cards.mjs"'));
    loaded = import(pathToFileURL(path.join(dir, "trial-notice.mjs")).href);
  }
  return loaded;
};

const PRO = { id: "pro", name: "Pro", accent: "violet", priceCents: 2990, aiDailyLimit: 200, features: { whatsapp: true, aiParsing: true, reminders: true, pdfReports: true } };
const FREE = { id: "essencial", name: "Essencial", accent: "slate", priceCents: 0, aiDailyLimit: 50, features: { reminders: true } };
const status = (sub, afterTrial = { mode: "plan", plan: FREE }) => ({ plans: [PRO, FREE], afterTrial,
  subscription: { planId: "pro", status: "active", trial: true, startedAt: "2026-12-12", validUntil: "2026-12-18", expired: false, ...sub } });

test("teste grátis: estado, dias que faltam e progresso", async () => {
  const tn = await load();
  const t = tn.trialState(status(), "2026-12-14");
  assert.equal(t.plan.id, "pro");
  assert.equal(t.left, 4);
  assert.equal(t.total, 7);
  assert.equal(t.used, 2);
  assert.equal(t.ended, false);
  assert.equal(t.after.id, "essencial");
  assert.equal(tn.trialState(status(), "2026-12-19").ended, true, "depois do último dia o teste acabou");
  assert.equal(tn.trialState(status({ expired: true }), "2026-12-18").ended, true);
  assert.equal(tn.trialState(status({ trial: false }), "2026-12-14"), null, "assinatura paga não mostra aviso");
  assert.equal(tn.trialState(status({ status: "paused" }), "2026-12-14"), null, "pausado pelo painel não mostra aviso");
  assert.equal(tn.trialState({ subscription: null }, "2026-12-14"), null);
  assert.equal(tn.trialState(status({}, { mode: "full", plan: null }), "2026-12-14").after, null);
  assert.equal(tn.shortDay("2026-12-18"), "18 de dez");
});

test("teste grátis: faixa do Início muda de tom nos 2 últimos dias", async () => {
  const tn = await load();
  const calm = tn.trialBannerHtml(tn.trialState(status(), "2026-12-14"));
  assert.match(calm, /Teste grátis do Pro/);
  assert.match(calm, /Faltam 5 dias<span class="tn-date"> · até 18 de dez<\/span>/);
  assert.match(calm, /role="progressbar"[^>]*aria-valuemax="7" aria-valuenow="2"/);
  assert.match(calm, /data-trial="subscribe">Assinar</);
  assert.match(calm, /data-trial="hide" aria-label="Esconder até amanhã"/);
  assert.doesNotMatch(calm, /is-soon/);
  const soon = tn.trialBannerHtml(tn.trialState(status(), "2026-12-17"));
  assert.match(soon, /class="tn [^"]*is-soon/);
  assert.match(soon, />Acaba amanhã</);
  assert.match(soon, /Teste do Pro<span class="tn-date"> · até 18 de dez<\/span>/);
  assert.match(tn.trialBannerHtml(tn.trialState(status(), "2026-12-18")), />Acaba hoje</);
  // Com acesso completo para quem está sem plano, não promete que algo muda.
  const full = tn.trialBannerHtml(tn.trialState(status({}, { mode: "full", plan: null }), "2026-12-17"));
  assert.doesNotMatch(full, /volta para/);
  assert.equal(tn.trialBannerHtml(tn.trialState(status(), "2026-12-19")), "", "teste acabado não mostra a faixa");
});

test("teste grátis: tela de fim só quando a conta perde algo de verdade", async () => {
  const tn = await load();
  assert.deepEqual(tn.trialLosses(PRO, FREE).map((row) => row.label), ["Conversas com o Pulsinho", "Pulsinho no WhatsApp", "Lançamentos com IA", "Relatórios em PDF"]);
  assert.deepEqual(tn.trialLosses(PRO, FREE)[0], { label: "Conversas com o Pulsinho", from: "200/dia", to: "50/dia" });
  assert.deepEqual(tn.trialLosses(PRO, null), []);
  const ended = tn.trialEndedHtml(tn.trialState(status(), "2026-12-19"));
  assert.match(ended, /role="dialog" aria-modal="true"/);
  assert.match(ended, /Seu teste do Pro acabou/);
  assert.match(ended, /Notas, tarefas e finanças continuam todas salvas/);
  assert.match(ended, /<s>200\/dia<\/s> 50\/dia/);
  assert.match(ended, /Não inclui/);
  assert.match(ended, /data-trial="subscribe">Assinar o Pro</);
  assert.match(ended, /data-trial="end-close">Continuar no Essencial</);
  assert.equal(tn.trialEndedHtml(tn.trialState(status({}, { mode: "full", plan: null }), "2026-12-19")), "", "acesso completo: nada muda, sem tela");
  assert.equal(tn.trialEndedHtml(tn.trialState(status({}, { mode: "plan", plan: PRO }), "2026-12-19")), "", "sem perdas, sem tela");
  assert.equal(tn.trialEndedHtml(tn.trialState(status(), "2026-12-14")), "", "durante o teste não aparece");
});

test("teste grátis: ligado no app, no CSS e no cache", () => {
  const app = appSource();
  assert.match(app, /import \{ createTrialNotice \} from "\.\/trial-notice\.js\?v=2";/);
  assert.match(app, /const trialNotice = createTrialNotice\(\{\s*host: \(\) => document\.querySelector\("#dashboardView \.bd-dash-main"\),\s*after: "\.bd-ws",/);
  assert.match(app, /subscription: active \? current : null \};\s*renderBillingPlans\(\);\s*renderBillingExtras\(\);\s*trialNotice\.update\(data, billingTodayIso\(\)\);/);
  assert.match(app, /timeZone: "America\/Sao_Paulo"/);
  const css = src("plan-checkout.css");
  for (const cls of [".tn {", ".tn.is-soon", ".tn-bar", ".tn-end {", ".tn-end-card", ".tn-end-act", ".tn-lrow", "html.tn-open"]) assert.ok(css.includes(cls), cls);
  assert.match(css, /\.bd-dash-main:has\(> \.tn\) \{ grid-template-areas: "ws ws" "tn tn" "kpis kpis"/);
  assert.match(src("index.html"), /plan-checkout\.css\?v=6/);
  assert.match(src("sw.js"), /"\/src\/trial-notice\.js",/);
});
