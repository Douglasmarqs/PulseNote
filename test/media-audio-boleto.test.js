"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("áudio continua só pelo WhatsApp (decisão de 15/11 e termos de privacidade)", () => {
  const app = appSource();
  const html = read("src/index.html");
  assert.doesNotMatch(html, /id="finAudioBtn"/);
  assert.doesNotMatch(app, /getUserMedia/);
  assert.match(read("vercel.json"), /microphone=\(\)/);
});

test("foto de boleto: o servidor devolve tipo/situação/vencimento e o app agenda", () => {
  const api = read("api/parse-transaction.js");
  assert.match(api, /json\(\{ \.\.\.result\.entry, assessment: result\.mediaAssessment \|\| null \}\)/);
  const app = appSource();
  assert.match(app, /assessment\.documentKind === "boleto" && assessment\.paymentStatus !== "pago"/);
  assert.match(app, /function scheduleBillFromReceipt\(data, dueDate\)/);
});

test("WhatsApp: boleto com vencimento vira conta agendada e áudio da Meta tem tipo limpo", () => {
  const hook = read("api/whatsapp-webhook.js");
  assert.match(hook, /\{ id: `media:sched:\$\{token\}`, title: "Agendar conta" \}/);
  assert.match(hook, /\^media:\(save\|task\|sched\|note\|cancel\)/);
  assert.match(hook, /async function scheduleBillFromWhatsApp\(fb, uid, entry, dueDate\)/);
  assert.match(hook, /String\(meta\.mime_type \|\| ""\)\.split\(";"\)\[0\]/);
  const ai = read("api/_lib/parseTransactionAI.js");
  assert.match(ai, /String\(mimeType \|\| ""\)\.split\(";"\)\[0\]\.trim\(\)\.toLowerCase\(\) \|\| "audio\/ogg"/);
});

test("projeção não conta de novo uma conta agendada já paga", () => {
  const { buildMonthProjection } = require("../src/finance-projection.js");
  const result = buildMonthProjection({
    monthKey: "2026-12",
    finances: [{ id: "f", type: "despesa", amount: 100, date: "2026-12-03", description: "Luz" }],
    scheduledFinances: [
      { id: "s1", description: "Luz", amount: 100, date: "2026-12-03", status: "paid" },
      { id: "s2", description: "Água", amount: 50, date: "2026-12-10", status: "scheduled" },
    ],
  });
  assert.deepEqual(result.projectedEntries.map((e) => e.description), ["Água"]);
  assert.equal(result.days["31"].balance, -150);
});
