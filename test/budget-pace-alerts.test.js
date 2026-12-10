const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildBudgetAlerts, mergeBudgetAlerts, OPT_OUT_HINT } = require("../api/_lib/budgetPace");
const { buildNotifications, deliverBudgetAlerts, cooldownHoursFor } = require("../api/send-reminders")._test;
const serverPrefs = require("../api/_lib/notificationPrefs");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const exp = (date, amount, category, extra = {}) => ({ id: `${category}-${date}-${amount}`, type: "despesa", amount, category, date, ...extra });

// 14 de dezembro (31 dias): 45% do mês passado.
const TODAY = "2026-12-14";

function stateWith(finances, finGoals) {
  return { finances, finGoals };
}

test("três níveis: acima do ritmo, quase no limite e passou do limite", () => {
  const state = stateWith([
    exp("2026-12-02", 400, "mercado"), exp("2026-12-10", 300, "mercado"), // 700 de 1000 → 70%, projeção 1550
    exp("2026-12-03", 460, "lazer"), // 460 de 500 → 92%
    exp("2026-12-05", 650, "transporte"), // 650 de 600 → passou
    exp("2026-12-06", 100, "saude"), // 100 de 800 → no ritmo
  ], [
    { categoryId: "mercado", limit: 1000 },
    { categoryId: "lazer", limit: 500 },
    { categoryId: "transporte", limit: 600 },
    { categoryId: "saude", limit: 800 },
  ]);
  const alerts = buildBudgetAlerts(state, TODAY);
  assert.deepEqual(alerts.map((a) => a.key), ["budget_transporte_over", "budget_lazer_near", "budget_mercado_pace"]);
  const [over, near, pace] = alerts;
  assert.equal(over.title, "Transporte passou do limite");
  assert.match(over.body, /R\$ 650,00 de R\$ 600,00 neste mês — R\$ 50,00 acima\./);
  assert.equal(near.title, "Lazer quase no limite");
  assert.match(near.body, /^Restam R\$ 40,00 de R\$ 500,00 para 18 dias/);
  assert.equal(pace.title, "Mercado acima do ritmo");
  assert.match(pace.body, /fecha em R\$ 1\.550,00 \(limite R\$ 1\.000,00\)/);
  for (const alert of alerts) {
    assert.equal(alert.occurrence, "2026-12");
    assert.equal(alert.view, "finances");
    assert.ok(alert.plain.endsWith(OPT_OUT_HINT), "WhatsApp ensina a desligar");
    assert.doesNotMatch(alert.plain, /[\n\t]| {5,}/, "parâmetro de template do WhatsApp");
    assert.ok(!/ /.test(alert.body + alert.plain));
  }
  assert.equal(over.itemId, "budget:transporte");
});

test("ritmo só a partir do 7º dia e respeita contas futuras e o espaço do limite", () => {
  const early = stateWith([exp("2026-12-02", 300, "mercado")], [{ categoryId: "mercado", limit: 1000 }]);
  assert.deepEqual(buildBudgetAlerts(early, "2026-12-05"), []);
  // Aluguel lançado para o dia 28 não vira "ritmo diário".
  const scheduled = stateWith([exp("2026-12-01", 200, "moradia"), exp("2026-12-28", 500, "moradia")], [{ categoryId: "moradia", limit: 1000 }]);
  assert.deepEqual(buildBudgetAlerts(scheduled, TODAY), []);
  // Gasto de outro espaço não conta no limite pessoal.
  const spaces = stateWith([exp("2026-12-03", 900, "lazer", { workspaceId: "family" })], [{ categoryId: "lazer", limit: 500 }, { categoryId: "lazer", limit: 800, workspaceId: "family" }]);
  assert.deepEqual(buildBudgetAlerts(spaces, TODAY).map((a) => a.key), ["budget_lazer_family_over"]);
  // Limite zerado ou inválido é ignorado.
  assert.deepEqual(buildBudgetAlerts(stateWith([exp("2026-12-03", 10, "pet")], [{ categoryId: "pet", limit: 0 }]), TODAY), []);
  assert.deepEqual(buildBudgetAlerts(null, TODAY), []);
});

test("categorias personalizadas aparecem pelo nome, sem emoji", () => {
  const state = { ...stateWith([exp("2026-12-03", 120, "cat_x")], [{ categoryId: "cat_x", limit: 100 }]), customCategories: [{ id: "cat_x", label: "🎮 jogos" }] };
  assert.equal(buildBudgetAlerts(state, TODAY)[0].title, "Jogos passou do limite");
});

test("vários alertas juntos viram uma mensagem só", () => {
  const alerts = buildBudgetAlerts(stateWith([
    exp("2026-12-05", 650, "transporte"), exp("2026-12-03", 460, "lazer"),
  ], [{ categoryId: "transporte", limit: 600 }, { categoryId: "lazer", limit: 500 }]), TODAY);
  const merged = mergeBudgetAlerts(alerts);
  assert.equal(merged.key, "budgetPace");
  assert.equal(merged.title, "2 limites do orçamento pedem atenção");
  assert.equal(merged.body, "Transporte passou R$ 50,00 do limite; Lazer está quase no limite (restam R$ 40,00).");
  assert.match(merged.plain, /^2 limites do orçamento pedem atenção: Transporte passou/);
  assert.ok(merged.plain.endsWith(OPT_OUT_HINT));
  assert.equal(merged.occurrence, "2026-12:budget_lazer_near,budget_transporte_over");
  assert.equal(mergeBudgetAlerts([alerts[1]]), alerts[1]);
  const many = Array.from({ length: 6 }, (_, i) => ({ ...alerts[0], key: `budget_c${i}_over`, budget: { ...alerts[0].budget, short: `C${i} passou` } }));
  assert.match(mergeBudgetAlerts(many).body, /C3 passou; e mais 2\.$/);
});

function memoryDb() {
  const docs = new Map();
  return {
    docs,
    collection: () => ({ doc: (id) => ({
      id,
      get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
      set: async (value) => docs.set(id, { ...docs.get(id), ...value }),
    }) }),
    runTransaction: async (fn) => fn({
      get: async (ref) => ({ data: () => docs.get(ref.id) }),
      set: (ref, value) => docs.set(ref.id, { ...docs.get(ref.id), ...value }),
    }),
  };
}

test("entrega agrupada: cada categoria/nível avisa uma vez só por canal", async () => {
  const db = memoryDb();
  const now = new Date("2026-12-14T15:00:00Z");
  const sent = [];
  const sendFor = (n) => async () => { sent.push(n); };
  const build = (finances) => buildBudgetAlerts(stateWith(finances, [{ categoryId: "transporte", limit: 600 }, { categoryId: "lazer", limit: 500 }, { categoryId: "mercado", limit: 1000 }]), TODAY);

  const first = build([exp("2026-12-05", 650, "transporte"), exp("2026-12-03", 460, "lazer")]);
  assert.equal(await deliverBudgetAlerts(db, "u1", first, "whatsapp", now, sendFor), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].key, "budgetPace");

  // Rodada seguinte (5 min depois): nada novo, nada sai.
  assert.equal(await deliverBudgetAlerts(db, "u1", first, "whatsapp", now, sendFor), false);
  assert.equal(sent.length, 1);

  // Mercado entra: só ele sai, sozinho e com o texto próprio.
  const second = build([exp("2026-12-05", 650, "transporte"), exp("2026-12-03", 460, "lazer"), exp("2026-12-02", 400, "mercado"), exp("2026-12-10", 300, "mercado")]);
  assert.equal(await deliverBudgetAlerts(db, "u1", second, "whatsapp", now, sendFor), true);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].key, "budget_mercado_pace");

  // Lazer sobe de nível (passou do limite): avisa de novo, agora como "over".
  const third = build([exp("2026-12-05", 650, "transporte"), exp("2026-12-03", 520, "lazer"), exp("2026-12-02", 400, "mercado"), exp("2026-12-10", 300, "mercado")]);
  assert.equal(await deliverBudgetAlerts(db, "u1", third, "whatsapp", now, sendFor), true);
  assert.equal(sent.at(-1).key, "budget_lazer_over");

  // O push tem recibos próprios: recebe o grupo inteiro uma vez.
  assert.equal(await deliverBudgetAlerts(db, "u1", third, "push", now, sendFor), true);
  assert.equal(sent.at(-1).key, "budgetPace");
  assert.equal(await deliverBudgetAlerts(db, "u1", third, "push", now, sendFor), false);

  const records = [...db.docs.values()];
  assert.ok(records.every((r) => !Object.hasOwn(r, "body") && !Object.hasOwn(r, "plain")), "recibos sem conteúdo");
  assert.equal(cooldownHoursFor("budget_lazer_over"), 0);
  assert.equal(cooldownHoursFor("budgetPace"), 0);
});

test("falha no envio agrupado não marca as categorias como avisadas", async () => {
  const db = memoryDb();
  const now = new Date("2026-12-14T15:00:00Z");
  const alerts = buildBudgetAlerts(stateWith([exp("2026-12-05", 650, "transporte"), exp("2026-12-03", 460, "lazer")], [{ categoryId: "transporte", limit: 600 }, { categoryId: "lazer", limit: 500 }]), TODAY);
  await assert.rejects(deliverBudgetAlerts(db, "u1", alerts, "whatsapp", now, () => async () => { throw new Error("whatsapp_503_rejected"); }));
  const sent = [];
  assert.equal(await deliverBudgetAlerts(db, "u1", alerts, "whatsapp", now, (n) => async () => { sent.push(n.key); }), true);
  assert.deepEqual(sent, ["budgetPace"]);
});

test("servidor inclui o ritmo do orçamento e respeita a opção de desligar", () => {
  const state = {
    finances: [exp("2026-12-05", 650, "transporte")],
    finGoals: [{ categoryId: "transporte", limit: 600 }],
  };
  const now = new Date("2026-12-14T15:00:00Z");
  const keys = (prefs) => buildNotifications({ ...state, notificationPrefs: prefs }, TODAY, now, "America/Sao_Paulo").map((n) => n.key);
  assert.deepEqual(keys(undefined), ["budget_transporte_over"]);
  assert.deepEqual(keys({ budgetPace: false }), []);
  assert.deepEqual(keys({ spending: false }), [], "desligar alertas de gastos desliga o ritmo também");
  assert.deepEqual(keys({ tasks: false, budgetPace: true }), ["budget_transporte_over"]);
  assert.equal(serverPrefs.notificationCategory("budget_x_over"), "budgetPace");
  assert.equal(serverPrefs.notificationCategory("budgetPace"), "budgetPace");
});

test("Configurações › Notificações tem as chaves de cada aviso", () => {
  const html = read("src/index.html");
  const app = appSource();
  const css = read("src/boards.css");
  assert.match(html, /<div class="st-block st-prefs">[\s\S]*?O que avisar[\s\S]*?<div class="st-pref-list" id="stNotifPrefs"><\/div>/);
  assert.match(app, /\{ key: "budgetPace", parent: "spending", icon: "trend-up", label: "Ritmo do orçamento"/);
  assert.match(app, /function renderNotifPrefs\(\)/);
  assert.match(app, /renderNotifPrefs\(\);\n  renderSettingsQuick\(\);\n  if \(typeof renderAutopilotAiPreference/);
  assert.match(app, /bindNotifPrefs\(\);/);
  // Toque no push de orçamento abre a categoria em Controle.
  assert.match(app, /if \(String\(itemId\)\.startsWith\("budget:"\)\) \{/);
  assert.match(css, /\.st-pref\.is-child::before/);
  assert.match(css, /\.st-switch:disabled/);
});
