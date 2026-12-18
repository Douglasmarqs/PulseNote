"use strict";

// Assinatura com Pix no app, boleto anual, histórico e aviso de renovação.
// Tudo com Firestore e Stripe simulados: nenhum pagamento real.

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildPixCode, crc16, normalizePixKey } = require("../api/_lib/pixCode");
const billing = require("../api/_lib/billing");
const { renewalRecord, renewalNotification, dueRenewals } = require("../api/_lib/renewals");
const { normalizeRuntimeConfig } = require("../api/_lib/adminConfig");

// ── Firestore simulado (o suficiente para estes fluxos) ───────────────
function fakeDb(seed = {}) {
  const docs = new Map(Object.entries(seed).map(([path, data]) => [path, structuredClone(data)]));
  let auto = 0;
  const snap = (path) => ({ id: path.split("/").pop(), exists: docs.has(path), data: () => (docs.has(path) ? structuredClone(docs.get(path)) : undefined), ref: ref(path) });
  function ref(path) {
    return {
      id: path.split("/").pop(), path,
      get: async () => snap(path),
      set: async (data, opts) => { docs.set(path, opts?.merge ? { ...(docs.get(path) || {}), ...structuredClone(data) } : structuredClone(data)); },
      update: async (data) => { if (!docs.has(path)) throw new Error("not_found"); docs.set(path, { ...docs.get(path), ...structuredClone(data) }); },
      create: async (data) => { if (docs.has(path)) { const e = new Error("exists"); e.code = 6; throw e; } docs.set(path, structuredClone(data)); },
      delete: async () => { docs.delete(path); },
    };
  }
  const query = (name, filters = []) => ({
    where: (field, op, value) => query(name, [...filters, [field, op, value]]),
    limit: () => query(name, filters),
    get: async () => {
      const list = [...docs.keys()].filter((path) => path.startsWith(`${name}/`) && path.split("/").length === 2)
        .filter((path) => filters.every(([field, op, value]) => {
          const v = docs.get(path)[field];
          return op === "==" ? v === value : op === "<=" ? v <= value : false;
        })).map(snap);
      return { docs: list, empty: !list.length, size: list.length };
    },
  });
  const db = {
    collection: (name) => ({ doc: (id) => ref(`${name}/${id || `auto${++auto}x`}`), where: (...args) => query(name).where(...args), limit: () => query(name), get: () => query(name).get() }),
    batch: () => { const ops = []; return { set: (r, d, o) => ops.push(() => r.set(d, o)), update: (r, d) => ops.push(() => r.update(d)), commit: async () => { for (const op of ops) await op(); } }; },
    runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, d, o) => r.set(d, o), update: (r, d) => r.update(d), create: (r, d) => r.create(d) }),
  };
  return { db, docs, firebase: { firestore: () => db } };
}

const PLAN_PRO = { name: "Pro", active: true, visibility: "public", priceCents: 2990, yearlyPriceCents: 29900, billingInterval: "month", stripePriceId: "price_pro" };
const USER = { uid: "u1", email: "pessoa@example.test", displayName: "Pessoa" };

async function withEnv(vars, run) {
  const saved = {};
  for (const [k, v] of Object.entries(vars)) { saved[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await run(); } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

// ── Pix copia e cola ──────────────────────────────────────────────────
test("Pix copia e cola segue o BR Code do Banco Central", () => {
  // Exemplo oficial do manual do BR Code (CRC 1D3D).
  const sample = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
  assert.equal(crc16(sample), "1D3D");
  const code = buildPixCode({ key: "(11) 91234-5678", name: "José Ávila", city: "São Paulo", amountCents: 2990, txid: "PN-abc_123", description: "Plano Pro · mensal" });
  assert.match(code, /^000201/);
  assert.match(code, /0014br\.gov\.bcb\.pix0114\+5511912345678/);
  assert.match(code, /540529\.90/);
  assert.match(code, /5910JOSE AVILA6009SAO PAULO/);
  assert.match(code, /0508PNabc123/);
  assert.equal(code.slice(-4), crc16(code.slice(0, -4)));
  assert.equal(normalizePixKey("123.456.789-09"), "12345678909");
  assert.equal(normalizePixKey("Pessoa@Example.TEST"), "pessoa@example.test");
  assert.throws(() => buildPixCode({ key: "", amountCents: 100 }), /pix_key_invalid/);
  assert.throws(() => buildPixCode({ key: "a@b.co", amountCents: 0 }), /pix_amount_invalid/);
});

test("formas de pagamento: padrão seguro e só o que está disponível de verdade", () => {
  const config = normalizeRuntimeConfig({});
  assert.deepEqual(config.payment.methods, { card: true, pix: true, boleto: false });
  return withEnv({ STRIPE_SECRET_KEY: undefined }, () => {
    // Sem Stripe e sem chave Pix: nada para oferecer.
    assert.deepEqual(billing.availableMethods(config), { card: false, pix: false, pixMode: null, pixFallback: false, boleto: false });
    const withKey = normalizeRuntimeConfig({ payment: { pixKey: "a@b.co", methods: { boleto: true } } });
    assert.equal(billing.availableMethods(withKey).pixMode, "manual");
    assert.equal(billing.availableMethods(withKey).boleto, false, "boleto precisa do Stripe");
    return withEnv({ STRIPE_SECRET_KEY: "sk_test_x" }, () => {
      const all = billing.availableMethods(withKey);
      assert.equal(all.card, true);
      assert.equal(all.pixMode, "stripe");
      assert.equal(all.pixFallback, true);
      assert.equal(all.boleto, true);
    });
  });
});

test("preço e dias liberados seguem o ciclo escolhido", () => {
  assert.deepEqual(billing.planPrice(PLAN_PRO, "month"), { amountCents: 2990, grantDays: 30, interval: "month" });
  assert.deepEqual(billing.planPrice(PLAN_PRO, "year"), { amountCents: 29900, grantDays: 365, interval: "year" });
  assert.deepEqual(billing.planPrice({ priceCents: 50000, billingInterval: "year" }, "month"), { amountCents: 50000, grantDays: 365, interval: "year" });
});

// ── Pix sem Stripe: copia e cola + confirmação no painel ──────────────
test("Pix sem Stripe gera o copia e cola e fica pendente até o painel confirmar", async () => {
  const { firebase, docs } = fakeDb({
    "adminPlans/pro": PLAN_PRO,
    "systemConfig/global": { payment: { pixKey: "financeiro@example.test", pixHolder: "PulseNote Ltda", pixCity: "Curitiba" } },
  });
  await withEnv({ STRIPE_SECRET_KEY: undefined }, async () => {
    const first = await billing.createPixPayment(firebase, USER, "pro", "month");
    assert.equal(first.mode, "manual");
    assert.equal(first.amountCents, 2990);
    assert.match(first.code, /financeiro@example\.test/);
    assert.match(first.code, /5802BR5914PULSENOTE LTDA6008CURITIBA/);
    const charge = docs.get(`adminCharges/${first.chargeId}`);
    assert.equal(charge.status, "manual_pending");
    assert.equal(charge.source, "plan_pix");
    assert.equal(charge.grantDays, 30);
    // Gerar de novo cancela o anterior (sem pendências fantasmas no painel).
    const second = await billing.createPixPayment(firebase, USER, "pro", "year");
    assert.equal(docs.get(`adminCharges/${first.chargeId}`).status, "manual_cancelled");
    assert.equal(docs.get(`adminCharges/${second.chargeId}`).grantDays, 365);
    assert.deepEqual(await billing.chargeStatus(firebase, USER, second.chargeId), { status: "pending" });
    // A tela do app não vê cobrança de outra pessoa.
    await assert.rejects(billing.chargeStatus(firebase, { ...USER, uid: "u2" }, second.chargeId), /charge_not_found/);
    // O Pix gerado pela pessoa não vira "cobrança pendente" (aviso falso);
    // volta como pendingCheckout para retomar a tela.
    const state = await billing.publicBillingState(firebase, USER);
    assert.equal(state.charges.length, 0);
    assert.equal(state.pendingCheckout.id, second.chargeId);
    assert.equal(state.pendingCheckout.code, second.code, "reabre o mesmo copia e cola");
    assert.equal(state.payment.methods.pixMode, "manual");
  });
});

test("plano privado, gratuito ou sem anual não abre Pix", async () => {
  const { firebase } = fakeDb({
    "adminPlans/vip": { ...PLAN_PRO, visibility: "private" },
    "adminPlans/free": { name: "Essencial", active: true, priceCents: 0, billingInterval: "month" },
    "adminPlans/mensal": { name: "Só mensal", active: true, priceCents: 1990, billingInterval: "month" },
    "systemConfig/global": { payment: { pixKey: "a@b.co" } },
  });
  await withEnv({ STRIPE_SECRET_KEY: undefined }, async () => {
    await assert.rejects(billing.createPixPayment(firebase, USER, "vip"), /plan_unavailable/);
    await assert.rejects(billing.createPixPayment(firebase, USER, "free"), /plan_not_paid/);
    await assert.rejects(billing.createPixPayment(firebase, USER, "mensal", "year"), /plan_interval_unavailable/);
  });
});

// ── Pix pelo Stripe: QR na hora e confirmação automática ──────────────
test("Pix pelo Stripe: QR no app e o webhook libera o plano e agenda o lembrete", async () => {
  const { firebase, docs } = fakeDb({ "adminPlans/pro": PLAN_PRO, "billingCustomers/u1": { stripeCustomerId: "cus_1" } });
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url, body: new URLSearchParams(init.body) });
    return { ok: true, json: async () => ({ id: "pi_1", next_action: { pix_display_qr_code: { data: "00020126...6304ABCD", expires_at: 1900000000 } } }) };
  };
  try {
    await withEnv({ STRIPE_SECRET_KEY: "sk_test_x" }, async () => {
      const pix = await billing.createPixPayment(firebase, USER, "pro", "month");
      assert.equal(pix.mode, "stripe");
      assert.equal(pix.code, "00020126...6304ABCD");
      const sent = calls[0].body;
      assert.match(calls[0].url, /payment_intents$/);
      assert.equal(sent.get("payment_method_types[0]"), "pix");
      assert.equal(sent.get("amount"), "2990");
      assert.equal(sent.get("metadata[charge_id]"), pix.chargeId);
      // Webhook do Stripe: pagou.
      const result = await billing.applyStripeEvent(firebase, { type: "payment_intent.succeeded", data: { object: { id: "pi_1", metadata: { firebase_uid: "u1", charge_id: pix.chargeId } } } });
      assert.equal(result.paid, true);
      assert.equal(docs.get(`adminCharges/${pix.chargeId}`).status, "paid");
      const entitlement = docs.get("adminEntitlements/u1");
      assert.equal(entitlement.planId, "pro");
      assert.equal(entitlement.status, "active");
      const renewal = docs.get("billingRenewals/u1");
      assert.equal(renewal.validUntil, entitlement.validUntil);
      assert.equal(renewal.method, "pix");
      assert.deepEqual(await billing.chargeStatus(firebase, USER, pix.chargeId), { status: "paid", planId: "pro", validUntil: entitlement.validUntil });
      // Evento repetido não estende de novo.
      const again = await billing.applyStripeEvent(firebase, { type: "payment_intent.succeeded", data: { object: { id: "pi_1", metadata: { firebase_uid: "u1", charge_id: pix.chargeId } } } });
      assert.equal(again.duplicate, true);
      assert.equal(docs.get("adminEntitlements/u1").validUntil, entitlement.validUntil);
      // Histórico em Configurações → Plano.
      const state = await billing.publicBillingState(firebase, USER);
      assert.equal(state.history.length, 1);
      assert.equal(state.history[0].method, "pix");
      assert.equal(state.history[0].amountCents, 2990);
    });
  } finally { global.fetch = realFetch; }
});

test("Pix do Stripe indisponível cai para o copia e cola quando há chave no painel", async () => {
  const { firebase } = fakeDb({ "adminPlans/pro": PLAN_PRO, "billingCustomers/u1": { stripeCustomerId: "cus_1" }, "systemConfig/global": { payment: { pixKey: "a@b.co" } } });
  const realFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { type: "invalid_request_error" } }) });
  try {
    await withEnv({ STRIPE_SECRET_KEY: "sk_test_x" }, async () => {
      const pix = await billing.createPixPayment(firebase, USER, "pro", "month");
      assert.equal(pix.mode, "manual");
      assert.match(pix.code, /a@b\.co/);
    });
  } finally { global.fetch = realFetch; }
});

test("Pix expirado no Stripe cancela a cobrança; boleto exige plano anual", async () => {
  const { firebase, docs } = fakeDb({ "adminPlans/pro": PLAN_PRO, "adminCharges/c1": { uid: "u1", status: "manual_pending", source: "plan_pix" },
    "adminCharges/c2": { uid: "u1", status: "manual_pending", source: "manual" } });
  await billing.applyStripeEvent(firebase, { type: "payment_intent.payment_failed", data: { object: { metadata: { firebase_uid: "u1", charge_id: "c1" } } } });
  assert.equal(docs.get("adminCharges/c1").status, "manual_cancelled");
  // Cobrança criada pelo administrador nunca é cancelada pelo webhook.
  await billing.applyStripeEvent(firebase, { type: "payment_intent.payment_failed", data: { object: { metadata: { firebase_uid: "u1", charge_id: "c2" } } } });
  assert.equal(docs.get("adminCharges/c2").status, "manual_pending");
  await withEnv({ STRIPE_SECRET_KEY: "sk_test_x" }, async () => {
    await assert.rejects(billing.createBoletoCheckout(firebase, USER, "pro"), /method_unavailable/, "boleto vem desligado");
  });
});

test("boleto anual abre o Checkout do Stripe só com boleto e o valor do ano", async () => {
  const { firebase, docs } = fakeDb({ "adminPlans/pro": PLAN_PRO, "billingCustomers/u1": { stripeCustomerId: "cus_1" }, "systemConfig/global": { payment: { methods: { boleto: true } } } });
  const realFetch = global.fetch;
  let body;
  global.fetch = async (url, init) => { body = new URLSearchParams(init.body); return { ok: true, json: async () => ({ id: "cs_1", url: "https://checkout.stripe.com/c/cs_1" }) }; };
  try {
    await withEnv({ STRIPE_SECRET_KEY: "sk_test_x" }, async () => {
      const out = await billing.createBoletoCheckout(firebase, USER, "pro");
      assert.equal(out.url, "https://checkout.stripe.com/c/cs_1");
      assert.equal(body.get("payment_method_types[0]"), "boleto");
      assert.equal(body.get("line_items[0][price_data][unit_amount]"), "29900");
      const chargeId = body.get("metadata[charge_id]");
      assert.equal(docs.get(`adminCharges/${chargeId}`).grantDays, 365);
      assert.equal(docs.get(`adminCharges/${chargeId}`).method, "boleto");
    });
  } finally { global.fetch = realFetch; }
});

test("cartão desligado no painel não abre o checkout", async () => {
  const { firebase } = fakeDb({ "adminPlans/pro": PLAN_PRO, "systemConfig/global": { payment: { methods: { card: false } } } });
  await withEnv({ STRIPE_SECRET_KEY: "sk_test_x" }, async () => {
    await assert.rejects(billing.createCheckout(firebase, USER, "pro", "month"), /method_unavailable/);
  });
});

// ── Lembrete de renovação ─────────────────────────────────────────────
test("lembrete de renovação: 3 dias antes, uma vez, e some se a pessoa trocou de forma", async () => {
  const record = renewalRecord({ planId: "pro", validUntil: "2027-01-18" }, { method: "pix", grantDays: 30 });
  assert.equal(record.remindOn, "2027-01-15");
  const note = renewalNotification(record, "Pro", "2027-01-15");
  assert.equal(note.title, "Plano Pro vence em 3 dias (18 de jan)");
  assert.match(note.plain, /^seu plano Pro vence em 3 dias/);
  assert.equal(note.view, "settings");
  assert.equal(renewalNotification(record, "Pro", "2027-01-17").title, "Plano Pro vence amanhã");

  const { db, docs } = fakeDb({
    "billingRenewals/u1": record,
    "adminEntitlements/u1": { planId: "pro", status: "active", validUntil: "2027-01-18" },
    "adminPlans/pro": PLAN_PRO,
    "billingRenewals/u2": renewalRecord({ planId: "pro", validUntil: "2027-01-18" }),
    "adminEntitlements/u2": { planId: "pro", status: "active", validUntil: null, provider: "stripe" },
    "billingRenewals/u3": { ...record, remindedFor: "2027-01-18" },
    "adminEntitlements/u3": { planId: "pro", status: "active", validUntil: "2027-01-18" },
  });
  assert.equal((await dueRenewals(db, "2027-01-14")).length, 0, "antes da hora");
  const due = await dueRenewals(db, "2027-01-15");
  assert.deepEqual(due.map((item) => item.uid), ["u1"]);
  assert.equal(docs.has("billingRenewals/u2"), false, "passou para cartão: o registro sai");
});

// ── Painel: formas de pagamento e confirmação do Pix gerado no app ────
test("painel: salvar formas de pagamento não apaga a chave Pix e vice-versa", async () => {
  const { updateConfig } = require("../api/admin.js")._test;
  const { db, docs } = fakeDb({ "systemConfig/global": { payment: { pixKey: "a@b.co", pixHolder: "Loja", instructions: "Envie o comprovante" } } });
  const actor = { uid: "adm", email: "adm@example.test" };
  await updateConfig(db, actor, { payment: { methods: { card: true, pix: true, boleto: true } } });
  let saved = docs.get("systemConfig/global").payment;
  assert.equal(saved.pixKey, "a@b.co");
  assert.equal(saved.instructions, "Envie o comprovante");
  assert.deepEqual(saved.methods, { card: true, pix: true, boleto: true });
  await updateConfig(db, actor, { payment: { pixKey: "nova@b.co", pixHolder: "Loja", pixCity: "Recife", instructions: "" } });
  saved = docs.get("systemConfig/global").payment;
  assert.equal(saved.pixKey, "nova@b.co");
  assert.equal(saved.pixCity, "Recife");
  assert.deepEqual(saved.methods, { card: true, pix: true, boleto: true }, "a chave Pix não desliga o boleto");
  await assert.rejects(updateConfig(db, actor, { payment: { methods: { card: false, pix: false, boleto: false } } }), /payment_methods_empty/);
});

test("painel: Recebida no Pix gerado pela pessoa libera o plano e agenda o lembrete", async () => {
  const { updateCharge } = require("../api/admin.js")._test;
  const { db, docs } = fakeDb({
    "adminCharges/c9": { uid: "u1", status: "manual_pending", source: "plan_pix", method: "pix", planId: "pro", grantDays: 30, amountCents: 2990 },
    "adminCharges/c10": { uid: "u1", status: "manual_pending", source: "plan_boleto", planId: "pro", grantDays: 365 },
  });
  const out = await updateCharge(db, { uid: "adm", email: "adm@example.test" }, { id: "c9", status: "manual_received" });
  assert.equal(docs.get("adminCharges/c9").status, "manual_received");
  assert.equal(docs.get("adminEntitlements/u1").planId, "pro");
  assert.equal(docs.get("billingRenewals/u1").validUntil, out.granted?.validUntil || docs.get("adminEntitlements/u1").validUntil);
  // Boleto confirma pelo Stripe, não à mão.
  await assert.rejects(updateCharge(db, { uid: "adm", email: "adm@example.test" }, { id: "c10", status: "manual_received" }), /charge_not_found/);
});
