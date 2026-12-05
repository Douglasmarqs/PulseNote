"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const app = read("src/app.js");

test("a tela Autopilot saiu; a confirmação continua", () => {
  assert.doesNotMatch(html, /id="autopilotView"|data-view="autopilot"|autopilot-entry|apDetailModal|autopilot\.css/);
  assert.doesNotMatch(app, /view === "autopilot"|#apChatSlot|bindAutopilotBoard/);
  assert.match(html, /id="autopilotConfirmModal"/, "folha de confirmação: nada muda sem aprovar");
  assert.equal(fs.existsSync(path.join(__dirname, "..", "src/autopilot.css")), false);
});

test("sugestões aparecem no lugar onde fazem sentido", () => {
  for (const slot of ["planner", "notes", "finances"]) assert.match(html, new RegExp(`data-smart-slot="${slot}"`), slot);
  assert.match(html, /id="bdChatSteps"/, "próximos passos no Pulsinho");
  assert.match(app, /\["dashboard", "planner", "notes", "finances"\]\.includes\(view\)\) autopilotUi\.show\(\)/);
});

test("benefício do plano Família renomeado (inclusive textos antigos salvos no painel)", () => {
  const cards = read("src/plan-cards.js");
  assert.match(cards, /autopilot: "Sugestões inteligentes no app e no WhatsApp"/);
  assert.match(cards, /"pulse autopilot": PLAN_FEATURE_LABELS\.autopilot/);
  assert.doesNotMatch(cards, /"Pulse Autopilot"/);
  assert.doesNotMatch(read("api/whatsapp-webhook.js"), /Pulse Autopilot/);
});
