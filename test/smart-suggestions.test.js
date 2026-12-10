"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const app = read("src/app.js");

test("sugestões do Autopilot saíram do app (faixas, próximos passos e folha)", () => {
  assert.doesNotMatch(html, /id="autopilotView"|data-view="autopilot"|autopilot-entry|apDetailModal|autopilot\.css/);
  assert.doesNotMatch(html, /autopilotConfirmModal|data-smart-slot|id="bdChatSteps"/);
  assert.doesNotMatch(app, /autopilotUi|createAutopilotUI|autopilot-ui\.js/);
  for (const gone of ["src/autopilot.css", "src/autopilot-ui.js", "api/autopilot.js"]) assert.equal(fs.existsSync(path.join(__dirname, "..", gone)), false, gone);
  assert.doesNotMatch(read("src/boards.css"), /\.sg-nudge|\.ap-confirm/);
});

test("benefício do plano Família renomeado (inclusive textos antigos salvos no painel)", () => {
  const cards = read("src/plan-cards.js");
  assert.match(cards, /autopilot: "Sugestões inteligentes pelo WhatsApp"/);
  assert.match(cards, /"pulse autopilot": PLAN_FEATURE_LABELS\.autopilot/);
  assert.doesNotMatch(cards, /"Pulse Autopilot"/);
  assert.doesNotMatch(read("api/whatsapp-webhook.js"), /Pulse Autopilot/);
});
