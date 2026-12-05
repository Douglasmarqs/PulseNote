const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const source = readFileSync(join(__dirname, "../src/autopilot-ui.js"), "utf8");
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;

class FakeElement {
  constructor(id = "") {
    this.id = id;
    this.children = [];
    this.dataset = {};
    this.textContent = "";
    this.innerHTML = "";
    this.className = "";
    this.hidden = true;
    this.classList = { contains: () => false };
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener() {}
  focus() {}
}

const VIEWS = ["dashboardView", "plannerView", "notesView", "financesView", "profileView"];

function fakeDocument(activeView = "dashboardView") {
  const elements = new Map();
  for (const id of ["autopilotConfirmModal", "autopilotConfirmDescription", "autopilotConfirmApply",
    "autopilotConfirmCancel", "autopilotConfirmClose", "bdChatSteps", ...VIEWS]) elements.set(id, new FakeElement(id));
  for (const id of VIEWS) {
    elements.get(id).classList = { contains: (name) => name === "active-view" && activeView === id };
  }
  const plannerSlot = new FakeElement();
  plannerSlot.dataset.smartSlot = "planner";
  return {
    elements,
    plannerSlot,
    setActiveView(view) { activeView = view; },
    getElementById(id) { return elements.get(id) || null; },
    querySelectorAll(selector) { return selector === "[data-smart-slot]" ? [plannerSlot] : []; },
    createElement() { return new FakeElement(); },
    addEventListener() {},
    activeElement: null,
  };
}

function response(title, extra = {}) {
  return { ok: true, json: async () => ({ suggestions: [{
    id: "ap_0123456789abcdef0123", kind: "overdue_task", title: `Revisar tarefa atrasada: ${title}`, source: "planner",
    priority: "high", actionOptions: [{ action: "reschedule_task_tomorrow", label: "Reagendar para amanhã" }],
    metadata: { dueDate: "2026-10-10" }, ...extra,
  }] }) };
}

const stepsHtml = (document) => document.elements.get("bdChatSteps").innerHTML;

async function eventually(predicate, timeoutMs = 1500) {
  const until = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > until) throw new Error("condition_not_met");
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

test("Sugestões: coalesces Firestore snapshots and discards an in-flight stale response", async () => {
  const previousDocument = global.document;
  const previousFetch = global.fetch;
  const document = fakeDocument();
  global.document = document;
  let calls = 0;
  let resolveOld;
  global.fetch = async () => {
    calls++;
    return calls === 1 ? new Promise((resolve) => { resolveOld = resolve; }) : response("Sugestão atual");
  };
  try {
    const { createAutopilotUI } = await import(moduleUrl);
    const ui = createAutopilotUI({ getToken: () => ({ getIdToken: async () => "test-token" }), notify() {} });
    ui.bind();
    const initial = ui.load();
    await eventually(() => calls === 1);
    ui.invalidate();
    ui.invalidate();
    await new Promise((resolve) => setTimeout(resolve, 550));
    assert.equal(calls, 1, "snapshots não devem iniciar buscas simultâneas");
    resolveOld(response("Sugestão antiga"));
    await initial;
    await eventually(() => calls === 2);
    await eventually(() => stepsHtml(document).includes("Sugestão atual"));
    assert.ok(!stepsHtml(document).includes("Sugestão antiga"));
    assert.equal(calls, 2, "duas mudanças rápidas devem gerar só uma nova busca");
  } finally {
    global.document = previousDocument;
    global.fetch = previousFetch;
  }
});

test("Sugestões: does not fetch outside the four screens and loads on entry", async () => {
  const previousDocument = global.document;
  const previousFetch = global.fetch;
  const document = fakeDocument("profileView");
  global.document = document;
  let calls = 0;
  global.fetch = async () => { calls++; return response("Sugestão ao abrir"); };
  try {
    const { createAutopilotUI } = await import(moduleUrl);
    const ui = createAutopilotUI({ getToken: () => ({ getIdToken: async () => "test-token" }), notify() {} });
    ui.bind();
    ui.invalidate();
    await new Promise((resolve) => setTimeout(resolve, 550));
    assert.equal(calls, 0);
    document.setActiveView("plannerView");
    await ui.show();
    await eventually(() => stepsHtml(document).includes("Sugestão ao abrir"));
    assert.equal(calls, 1);
  } finally {
    global.document = previousDocument;
    global.fetch = previousFetch;
  }
});

test("Sugestões: refreshes on entry when a hidden snapshot invalidated an in-flight request", async () => {
  const previousDocument = global.document;
  const previousFetch = global.fetch;
  const document = fakeDocument("plannerView");
  global.document = document;
  let calls = 0;
  let resolveOld;
  global.fetch = async () => {
    calls++;
    return calls === 1 ? new Promise((resolve) => { resolveOld = resolve; }) : response("Depois do WhatsApp");
  };
  try {
    const { createAutopilotUI } = await import(moduleUrl);
    const ui = createAutopilotUI({ getToken: () => ({ getIdToken: async () => "test-token" }), notify() {} });
    ui.bind();
    const oldRequest = ui.load();
    await eventually(() => calls === 1);
    ui.invalidate();
    document.setActiveView("notesView");
    const entering = ui.show();
    resolveOld(response("Antes do WhatsApp"));
    await Promise.all([oldRequest, entering]);
    assert.equal(calls, 2);
    assert.ok(stepsHtml(document).includes("Depois do WhatsApp"));
  } finally {
    global.document = previousDocument;
    global.fetch = previousFetch;
  }
});

test("Sugestões: sem o recurso no plano nada aparece e nenhum erro vai para a tela", async () => {
  const previousDocument = global.document;
  const previousFetch = global.fetch;
  const document = fakeDocument("dashboardView");
  global.document = document;
  global.fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: "plan" }) });
  try {
    const { createAutopilotUI } = await import(moduleUrl);
    let counted = -1;
    const ui = createAutopilotUI({ getToken: () => ({ getIdToken: async () => "test-token" }), notify() {}, onChange: (n) => { counted = n; } });
    ui.bind();
    await ui.load({ force: true });
    assert.equal(counted, 0);
    assert.equal(stepsHtml(document), "");
    assert.equal(document.plannerSlot.innerHTML, "");
  } finally {
    global.document = previousDocument;
    global.fetch = previousFetch;
  }
});

test("Sugestões: cada faixa vai para a tela certa, com texto curto e sem data crua", async () => {
  const previousDocument = global.document;
  const previousFetch = global.fetch;
  const document = fakeDocument("plannerView");
  global.document = document;
  global.fetch = async () => response("Ignorada", { kind: "upcoming_event", title: "Preparar compromisso: Consulta", actionOptions: [{ action: "create_prep_task", label: "Criar tarefa de preparação" }], metadata: { date: "2030-01-15", time: "09:00" } });
  try {
    const { createAutopilotUI, nudgeCopy } = await import(moduleUrl);
    const ui = createAutopilotUI({ getToken: () => ({ getIdToken: async () => "test-token" }), notify() {} });
    ui.bind();
    await ui.load({ force: true });
    assert.match(document.plannerSlot.innerHTML, /Consulta/);
    assert.match(document.plannerSlot.innerHTML, /data-sg-run=/);
    assert.match(document.plannerSlot.innerHTML, /aria-label="Agora não"/);
    assert.doesNotMatch(document.plannerSlot.innerHTML, /2030-01-15/);
    const subs = nudgeCopy({ kind: "recurring_subscriptions", actionOptions: [{ action: "pause_subscription_recurrents" }], metadata: { monthly: 79.8, ids: ["a", "b"] } });
    assert.equal(subs.action, "pause_subscription_recurrents");
    assert.match(subs.sub, /2 somam R\$\s?79,80\/mês/);
  } finally {
    global.document = previousDocument;
    global.fetch = previousFetch;
  }
});
