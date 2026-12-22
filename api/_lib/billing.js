"use strict";

const crypto = require("node:crypto");
const { getAdmin, isConfiguredAdminAccount, saoPauloToday, roleGrantActive } = require("./admin");
const { getRuntimeConfig } = require("./adminConfig");
const { publicPlan, sortPlans } = require("./plans");
const { buildPixCode } = require("./pixCode");
const { renewalRecord } = require("./renewals");

const OFFICIAL_APP_URL = "https://pulsenote.com.br";
// Endereço de antes do domínio próprio. Continua no ar para quem já tem o app
// instalado por ele e para os webhooks (WhatsApp, Stripe e lembretes).
const LEGACY_APP_URL = "https://pulse-note-5erj.vercel.app";

function billingError(status, code) {
  const error = new Error(code);
  error.status = status;
  error.code = code;
  return error;
}

function appBaseUrl() {
  const configured = String(process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
  if (!configured) return OFFICIAL_APP_URL;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:") throw new Error("https_required");
    return url.origin;
  } catch {
    throw billingError(500, "invalid_app_base_url");
  }
}

// Depois do pagamento a pessoa volta para o endereço de onde saiu: o login vale
// por endereço, e voltar no outro pediria para entrar de novo. Só os dois
// endereços do PulseNote são aceitos; qualquer outro volta para o oficial.
function returnOrigin(req) {
  const origin = String(req?.headers?.origin || "").trim();
  return origin === OFFICIAL_APP_URL || origin === LEGACY_APP_URL ? origin : appBaseUrl();
}

function stripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
}

async function requireUser(req, firebase = getAdmin()) {
  const authorization = req.headers?.authorization || "";
  if (!authorization.startsWith("Bearer ")) throw billingError(401, "unauthorized");
  let decoded;
  let user;
  try {
    decoded = await firebase.auth().verifyIdToken(authorization.slice(7), true);
    user = await firebase.auth().getUser(decoded.uid);
  } catch {
    throw billingError(401, "unauthorized");
  }
  if (user.disabled) throw billingError(403, "account_disabled");
  const status = await firebase.firestore().collection("adminUserStatus").doc(user.uid).get();
  if (status.data()?.disabled === true) throw billingError(403, "account_disabled");
  return { uid: user.uid, email: user.email || "", emailVerified: user.emailVerified === true, displayName: user.displayName || "", createdAt: user.metadata?.creationTime || null };
}

function addDaysIso(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Mesma regra do painel: cobrança paga vinculada a plano libera/estende o acesso.
function grantFromCharge(currentEntitlement, charge, today = saoPauloToday()) {
  if (!charge?.planId || !Number.isInteger(Number(charge.grantDays))) return null;
  const samePlan = currentEntitlement?.planId === charge.planId && (currentEntitlement.status || "active") === "active";
  const base = samePlan && currentEntitlement.validUntil && currentEntitlement.validUntil >= today
    ? currentEntitlement.validUntil : addDaysIso(today, -1);
  return { planId: charge.planId, status: "active", source: "charge", validUntil: addDaysIso(base, Number(charge.grantDays)), updatedAt: new Date().toISOString() };
}

async function isAdminUser(db, user) {
  // E-mail na lista só vale com e-mail verificado (antes bastava o e-mail).
  if (isConfiguredAdminAccount(user)) return true;
  const role = await db.collection("adminRoles").doc(user.uid).get();
  return roleGrantActive(role.data());
}

// Teste grátis automático: só para contas criadas depois que o teste foi
// ligado no painel e que ainda não têm nenhum registro de acesso.
async function maybeStartAutoTrial(db, user, config, entitlementSnapshot) {
  const trial = config?.trial;
  if (!trial?.enabled || !trial.planId || entitlementSnapshot.exists) return null;
  const createdAt = user.createdAt ? new Date(user.createdAt).toISOString() : "";
  if (!createdAt || (trial.enabledAt && createdAt < trial.enabledAt)) return null;
  const plan = await db.collection("adminPlans").doc(trial.planId).get();
  if (!plan.exists || plan.data()?.active === false) return null;
  const today = saoPauloToday();
  const entitlement = { planId: trial.planId, status: "active", source: "trial", trialStartedAt: today,
    validUntil: addDaysIso(today, trial.days - 1), updatedAt: new Date().toISOString(), updatedBy: "auto_trial" };
  try {
    await db.collection("adminEntitlements").doc(user.uid).create(entitlement);
  } catch (error) {
    if (error.code === 6 || error.code === "already-exists") return null;
    throw error;
  }
  await db.collection("adminAudit").add({ at: entitlement.updatedAt, actorUid: "system", actorEmail: "teste automático",
    action: "access_trial_auto", target: user.uid, details: { email: user.email || "", planId: trial.planId, validUntil: entitlement.validUntil } }).catch(() => {});
  return entitlement;
}

async function stripeRequest(path, params) {
  if (!process.env.STRIPE_SECRET_KEY) throw billingError(503, "billing_not_configured");
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: new URLSearchParams(params).toString(),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("stripe_request_failed", { path, status: response.status, type: payload?.error?.type || "unknown" });
    throw billingError(502, "billing_provider_error");
  }
  return payload;
}

async function ensureCustomer(firebase, user) {
  const db = firebase.firestore();
  const ref = db.collection("billingCustomers").doc(user.uid);
  const current = await ref.get();
  if (current.data()?.stripeCustomerId) return current.data().stripeCustomerId;
  const customer = await stripeRequest("customers", {
    email: user.email,
    name: user.displayName,
    "metadata[firebase_uid]": user.uid,
  });
  const now = new Date().toISOString();
  const batch = db.batch();
  batch.set(ref, { stripeCustomerId: customer.id, email: user.email, updatedAt: now }, { merge: true });
  batch.set(db.collection("billingCustomerLinks").doc(customer.id), { uid: user.uid, updatedAt: now });
  await batch.commit();
  return customer.id;
}

// ── Formas de pagamento na hora de assinar ───────────────────────────
// card: assinatura que renova sozinha (Stripe Checkout).
// pix: paga o período agora; QR do Stripe (confirma sozinho) ou, sem
//      Stripe, o copia e cola da chave do painel (o administrador confirma).
// boleto: só no plano anual, pelo Stripe Checkout.
const SELF_SOURCES = ["plan_pix", "plan_boleto"];
const PIX_STRIPE_SECONDS = 30 * 60;
const PIX_MANUAL_DAYS = 3;

function availableMethods(config) {
  const methods = config?.payment?.methods || {};
  const stripe = Boolean(process.env.STRIPE_SECRET_KEY);
  const pixMode = !methods.pix ? null : stripe ? "stripe" : config.payment.pixKey ? "manual" : null;
  return {
    card: Boolean(methods.card && stripe),
    pix: Boolean(pixMode),
    pixMode,
    // O Pix direto vira copia e cola quando o Pix do Stripe falha.
    pixFallback: Boolean(methods.pix && stripe && config.payment.pixKey),
    boleto: Boolean(methods.boleto && stripe),
  };
}

function chargeMethod(charge) {
  if (charge.method) return charge.method;
  if (charge.source === "stripe") return "card";
  if (charge.source === "manual") return "pix_manual";
  return charge.provider === "stripe" ? "card" : "other";
}

// Valor e dias liberados conforme o ciclo escolhido.
function planPrice(plan, interval) {
  const yearlyOfMonthly = interval === "year" && plan.billingInterval !== "year";
  const amountCents = yearlyOfMonthly ? Number(plan.yearlyPriceCents) || 0 : Number(plan.priceCents) || 0;
  const yearly = yearlyOfMonthly || plan.billingInterval === "year";
  return { amountCents, grantDays: yearly ? 365 : 30, interval: yearly ? "year" : "month" };
}

async function loadSellablePlan(db, planId, interval) {
  const id = String(planId || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(id)) throw billingError(400, "invalid_plan");
  const snapshot = await db.collection("adminPlans").doc(id).get();
  const plan = snapshot.data();
  if (!snapshot.exists || plan.active === false || plan.visibility === "private") throw billingError(404, "plan_unavailable");
  if (interval === "year" && plan.billingInterval !== "year" && !(Number(plan.yearlyPriceCents) > 0)) throw billingError(409, "plan_interval_unavailable");
  const price = planPrice(plan, interval);
  if (!Number.isSafeInteger(price.amountCents) || price.amountCents < 100) throw billingError(409, "plan_not_paid");
  return { id, plan, ...price };
}

// Cancela Pix/boletos gerados antes e não pagos (a pessoa começou de novo).
async function cancelOpenSelfCharges(db, uid, keepId = "") {
  const open = await db.collection("adminCharges").where("uid", "==", uid).limit(30).get();
  const now = new Date().toISOString();
  const stale = open.docs.filter((entry) => entry.id !== keepId && SELF_SOURCES.includes(entry.data()?.source) && entry.data()?.status === "manual_pending");
  if (!stale.length) return 0;
  const batch = db.batch();
  for (const entry of stale) batch.update(entry.ref, { status: "manual_cancelled", cancelReason: "replaced", updatedAt: now });
  await batch.commit();
  return stale.length;
}

function chargeTitle(plan, interval) {
  return `Plano ${plan.name || "PulseNote"} · ${interval === "year" ? "anual" : "mensal"}`;
}

async function createPixPayment(firebase, user, planId, interval = "month") {
  const db = firebase.firestore();
  const config = await getRuntimeConfig(db);
  const methods = availableMethods(config);
  if (!methods.pix) throw billingError(409, "method_unavailable");
  const sale = await loadSellablePlan(db, planId, interval);
  await cancelOpenSelfCharges(db, user.uid);
  const ref = db.collection("adminCharges").doc();
  const now = new Date();
  const base = { uid: user.uid, email: user.email || "", amountCents: sale.amountCents, currency: "BRL", note: chargeTitle(sale.plan, sale.interval),
    planId: sale.id, grantDays: sale.grantDays, interval: sale.interval, status: "manual_pending", source: "plan_pix", method: "pix",
    dueDate: saoPauloToday(), createdAt: now.toISOString(), updatedAt: now.toISOString() };
  if (methods.pixMode === "stripe") {
    try {
      const customerId = await ensureCustomer(firebase, user);
      const intent = await stripeRequest("payment_intents", {
        amount: String(sale.amountCents),
        currency: "brl",
        customer: customerId,
        "payment_method_types[0]": "pix",
        "payment_method_data[type]": "pix",
        "payment_method_options[pix][expires_after_seconds]": String(PIX_STRIPE_SECONDS),
        confirm: "true",
        description: base.note,
        "metadata[firebase_uid]": user.uid,
        "metadata[charge_id]": ref.id,
        "metadata[plan_id]": sale.id,
      });
      const qr = intent?.next_action?.pix_display_qr_code;
      if (!qr?.data) throw billingError(502, "pix_qr_missing");
      const expiresAt = qr.expires_at ? new Date(Number(qr.expires_at) * 1000).toISOString() : new Date(now.getTime() + PIX_STRIPE_SECONDS * 1000).toISOString();
      await ref.set({ ...base, provider: "stripe", providerRef: intent.id, pixMode: "stripe", expiresAt, pixCode: String(qr.data).slice(0, 600) });
      return { chargeId: ref.id, mode: "stripe", code: qr.data, expiresAt, amountCents: sale.amountCents, grantDays: sale.grantDays, planId: sale.id, interval: sale.interval };
    } catch (error) {
      // Conta Stripe sem Pix ativo: usa o copia e cola da chave do painel.
      if (!methods.pixFallback) throw error.status ? error : billingError(502, "billing_provider_error");
      console.error("stripe_pix_unavailable", { code: error.code || error.message });
    }
  }
  const code = buildPixCode({ key: config.payment.pixKey, name: config.payment.pixHolder, city: config.payment.pixCity,
    amountCents: sale.amountCents, txid: `PN${ref.id}`, description: base.note });
  const expiresAt = new Date(now.getTime() + PIX_MANUAL_DAYS * 86400000).toISOString();
  await ref.set({ ...base, provider: "pix_manual", pixMode: "manual", expiresAt, pixCode: code });
  return { chargeId: ref.id, mode: "manual", code, expiresAt, amountCents: sale.amountCents, grantDays: sale.grantDays, planId: sale.id, interval: sale.interval,
    holder: config.payment.pixHolder || "" };
}

async function createBoletoCheckout(firebase, user, planId) {
  const db = firebase.firestore();
  const config = await getRuntimeConfig(db);
  if (!availableMethods(config).boleto) throw billingError(409, "method_unavailable");
  const sale = await loadSellablePlan(db, planId, "year");
  if (sale.interval !== "year") throw billingError(409, "boleto_yearly_only");
  await cancelOpenSelfCharges(db, user.uid);
  const ref = db.collection("adminCharges").doc();
  const now = new Date().toISOString();
  const customerId = await ensureCustomer(firebase, user);
  const base = user.returnOrigin || appBaseUrl();
  const session = await stripeRequest("checkout/sessions", {
    mode: "payment",
    customer: customerId,
    client_reference_id: user.uid,
    "payment_method_types[0]": "boleto",
    "payment_method_options[boleto][expires_after_days]": "3",
    "line_items[0][price_data][currency]": "brl",
    "line_items[0][price_data][unit_amount]": String(sale.amountCents),
    "line_items[0][price_data][product_data][name]": chargeTitle(sale.plan, "year"),
    "line_items[0][quantity]": "1",
    locale: "pt-BR",
    success_url: `${base}/app?billing=boleto`,
    cancel_url: `${base}/app?billing=cancelled`,
    "metadata[firebase_uid]": user.uid,
    "metadata[charge_id]": ref.id,
    "payment_intent_data[metadata][charge_id]": ref.id,
    "payment_intent_data[metadata][firebase_uid]": user.uid,
  });
  await ref.set({ uid: user.uid, email: user.email || "", amountCents: sale.amountCents, currency: "BRL", note: chargeTitle(sale.plan, "year"),
    planId: sale.id, grantDays: sale.grantDays, interval: "year", status: "manual_pending", source: "plan_boleto", method: "boleto",
    provider: "stripe", providerRef: session.id, dueDate: saoPauloToday(), createdAt: now, updatedAt: now,
    expiresAt: new Date(Date.now() + 5 * 86400000).toISOString() });
  return { url: session.url };
}

// A tela do Pix pergunta de tempos em tempos se o pagamento caiu.
async function chargeStatus(firebase, user, chargeId) {
  const id = String(chargeId || "").trim();
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(id)) throw billingError(400, "invalid_charge");
  const db = firebase.firestore();
  const ref = db.collection("adminCharges").doc(id);
  const snapshot = await ref.get();
  const charge = snapshot.data();
  if (!snapshot.exists || charge.uid !== user.uid) throw billingError(404, "charge_not_found");
  if (charge.status === "paid" || charge.status === "manual_received") {
    const entitlement = await db.collection("adminEntitlements").doc(user.uid).get();
    return { status: "paid", planId: charge.planId || null, validUntil: entitlement.data()?.validUntil || null };
  }
  if (charge.status === "manual_pending" && charge.expiresAt && charge.expiresAt <= new Date().toISOString()) {
    await ref.update({ status: "manual_cancelled", cancelReason: "expired", updatedAt: new Date().toISOString() });
    return { status: "expired" };
  }
  return { status: charge.status === "manual_pending" ? "pending" : "cancelled" };
}

async function publicBillingState(firebase, user) {
  const db = firebase.firestore();
  const [plansSnapshot, entitlementSnapshot, config, chargesSnapshot] = await Promise.all([
    db.collection("adminPlans").where("active", "==", true).limit(50).get(),
    db.collection("adminEntitlements").doc(user.uid).get(),
    getRuntimeConfig(db),
    db.collection("adminCharges").where("uid", "==", user.uid).limit(30).get(),
  ]);
  const autoTrial = await maybeStartAutoTrial(db, user, config, entitlementSnapshot).catch((error) => {
    console.error("auto_trial_failed", { code: error.code || error.message });
    return null;
  });
  const entitlementData = autoTrial || (entitlementSnapshot.exists ? entitlementSnapshot.data() : null);
  const entitlement = { exists: Boolean(entitlementData), data: () => entitlementData };
  const currentPlanId = entitlementData?.planId || null;
  // Vitrine na ordem escolhida no painel, com a mesma montagem da prévia.
  const stripeReady = Boolean(process.env.STRIPE_SECRET_KEY);
  const plans = sortPlans(plansSnapshot.docs
    .filter((entry) => entry.data()?.visibility !== "private" || entry.id === currentPlanId)
    .map((entry) => publicPlan(entry.id, entry.data() || {}, { stripeReady })));
  // Teste grátis no checkout só para quem nunca assinou pelo Stripe.
  const trialEligible = !(entitlementData?.provider === "stripe" || entitlementData?.providerSubscriptionId);
  const subscription = entitlement.exists ? {
    planId: entitlement.data().planId || null,
    status: entitlement.data().status || "unassigned",
    provider: entitlement.data().provider || entitlement.data().source || null,
    validUntil: entitlement.data().validUntil || null,
    trial: entitlement.data().source === "trial",
    startedAt: entitlement.data().source === "trial" ? entitlement.data().trialStartedAt || null : null,
    expired: Boolean(entitlement.data().validUntil && saoPauloToday() > entitlement.data().validUntil),
  } : { planId: null, status: "unassigned", provider: null, validUntil: null, trial: false, expired: false };
  // O que vale para quem está sem plano (e para quem terminou o teste): o app
  // só fala em "voltar para o plano X" quando é isso mesmo que acontece.
  const noPlanDoc = config.access?.noPlan === "plan" && config.access.noPlanPlanId
    ? plansSnapshot.docs.find((entry) => entry.id === config.access.noPlanPlanId && entry.data()?.active !== false) : null;
  const afterTrial = noPlanDoc ? { mode: "plan", plan: publicPlan(noPlanDoc.id, noPlanDoc.data() || {}, { stripeReady }) } : { mode: "full", plan: null };
  const allCharges = chargesSnapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
  const nowIso = new Date().toISOString();
  // Pix/boleto que a própria pessoa gerou ao assinar não viram "cobrança
  // pendente" (seria um aviso falso se ela desistiu); o último ainda válido
  // volta como pendingCheckout para retomar a tela de pagamento.
  const selfStarted = (charge) => SELF_SOURCES.includes(charge.source);
  const pendingCheckout = allCharges
    .filter((charge) => selfStarted(charge) && charge.status === "manual_pending" && (!charge.expiresAt || charge.expiresAt > nowIso))
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .map((charge) => ({ id: charge.id, method: charge.method || "pix", planId: charge.planId || null, interval: charge.interval || "month",
      amountCents: Number(charge.amountCents) || 0, grantDays: Number(charge.grantDays) || null, expiresAt: charge.expiresAt || null,
      mode: charge.pixMode || null, code: charge.method === "pix" ? charge.pixCode || null : null }))[0] || null;
  const history = allCharges
    .filter((charge) => charge.status === "paid" || charge.status === "manual_received")
    .sort((a, b) => String(b.paidAt || b.createdAt || "").localeCompare(String(a.paidAt || a.createdAt || "")))
    .slice(0, 12)
    .map((charge) => ({ id: charge.id, amountCents: Number(charge.amountCents) || 0, note: charge.note || "", planId: charge.planId || null,
      paidAt: charge.paidAt || charge.createdAt || null, method: chargeMethod(charge) }));
  const charges = allCharges
    .filter((charge) => charge.status === "manual_pending" && !selfStarted(charge))
    .sort((a, b) => String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")))
    .map((charge) => ({ id: charge.id, amountCents: Number(charge.amountCents) || 0, note: charge.note || "Cobrança PulseNote",
      dueDate: charge.dueDate || null, planId: charge.planId || null, grantDays: charge.grantDays || null }));
  const maintenance = config.maintenance.enabled
    ? { enabled: true, message: config.maintenance.message, eta: config.maintenance.eta,
      bypass: config.maintenance.allowAdmins !== false && await isAdminUser(db, user) }
    : { enabled: false };
  const manualPayment = config.payment.pixKey ? { pixKey: config.payment.pixKey, pixHolder: config.payment.pixHolder, instructions: config.payment.instructions } : null;
  return { configured: stripeConfigured(), plans, subscription, afterTrial, charges, maintenance, trialEligible, history, pendingCheckout,
    payment: { online: stripeConfigured(), manual: charges.length ? manualPayment : null, methods: availableMethods(config) } };
}

// Pagamento de uma cobrança avulsa pelo Stripe Checkout (cartão ou Pix,
// conforme os métodos ativos na conta Stripe).
async function createChargeCheckout(firebase, user, chargeId) {
  const id = String(chargeId || "").trim();
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(id)) throw billingError(400, "invalid_charge");
  const snapshot = await firebase.firestore().collection("adminCharges").doc(id).get();
  const charge = snapshot.data();
  if (!snapshot.exists || charge.uid !== user.uid) throw billingError(404, "charge_not_found");
  if (charge.status !== "manual_pending") throw billingError(409, "charge_not_pending");
  const amount = Number(charge.amountCents);
  if (!Number.isSafeInteger(amount) || amount < 100) throw billingError(400, "invalid_charge_amount");
  const customerId = await ensureCustomer(firebase, user);
  const base = user.returnOrigin || appBaseUrl();
  const session = await stripeRequest("checkout/sessions", {
    mode: "payment",
    customer: customerId,
    client_reference_id: user.uid,
    "line_items[0][price_data][currency]": "brl",
    "line_items[0][price_data][unit_amount]": String(amount),
    "line_items[0][price_data][product_data][name]": String(charge.note || "Cobrança PulseNote").slice(0, 120),
    "line_items[0][quantity]": "1",
    locale: "pt-BR",
    success_url: `${base}/app?billing=charge_success`,
    cancel_url: `${base}/app?billing=cancelled`,
    "metadata[firebase_uid]": user.uid,
    "metadata[charge_id]": id,
    "payment_intent_data[metadata][charge_id]": id,
  });
  return { url: session.url };
}

async function markChargePaid(db, chargeId, uid, providerRef) {
  const ref = db.collection("adminCharges").doc(chargeId);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const charge = snapshot.data();
    if (!snapshot.exists || charge.uid !== uid) return { ignored: true, reason: "charge_not_found" };
    if (charge.status === "paid") return { duplicate: true };
    if (charge.status !== "manual_pending") return { ignored: true, reason: "charge_not_pending" };
    let granted = null;
    if (charge.planId) {
      const entitlementRef = db.collection("adminEntitlements").doc(uid);
      const entitlement = await tx.get(entitlementRef);
      granted = grantFromCharge(entitlement.exists ? entitlement.data() : null, charge);
      if (granted) {
        tx.set(entitlementRef, { ...granted, updatedBy: "stripe" });
        tx.set(db.collection("billingRenewals").doc(uid), renewalRecord(granted, charge));
      }
    }
    const now = new Date().toISOString();
    tx.update(ref, { status: "paid", paidAt: now, updatedAt: now, provider: "stripe", providerRef: providerRef || null });
    return { chargeId, paid: true, granted };
  });
}

async function cancelSelfCharge(db, chargeId, uid, reason) {
  const ref = db.collection("adminCharges").doc(chargeId);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const charge = snapshot.data();
    if (!snapshot.exists || charge.uid !== uid) return { ignored: true, reason: "charge_not_found" };
    if (charge.status !== "manual_pending" || !SELF_SOURCES.includes(charge.source)) return { ignored: true, reason: "charge_not_pending" };
    tx.update(ref, { status: "manual_cancelled", cancelReason: reason, updatedAt: new Date().toISOString() });
    return { chargeId, cancelled: true };
  });
}

async function createCheckout(firebase, user, planId, interval = "month") {
  const id = String(planId || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(id)) throw billingError(400, "invalid_plan");
  const db = firebase.firestore();
  const [planSnapshot, entitlementSnapshot] = await Promise.all([
    db.collection("adminPlans").doc(id).get(),
    db.collection("adminEntitlements").doc(user.uid).get(),
  ]);
  const plan = planSnapshot.data();
  if (!planSnapshot.exists || plan.active === false) throw billingError(404, "plan_unavailable");
  if (!availableMethods(await getRuntimeConfig(db)).card) throw billingError(409, "method_unavailable");
  // Anual só quando o plano tem preço anual próprio no Stripe.
  const yearly = interval === "year" && plan.billingInterval !== "year";
  const priceId = yearly ? plan.stripePriceIdYear : plan.stripePriceId;
  if (!priceId) throw billingError(409, "plan_checkout_not_configured");
  // Dias grátis definidos no painel: só para quem nunca assinou (sem repetir teste).
  const previous = entitlementSnapshot.exists ? entitlementSnapshot.data() || {} : {};
  const trialDays = Number.isInteger(plan.trialDays) && plan.trialDays > 0 && plan.trialDays <= 60
    && previous.provider !== "stripe" && !previous.providerSubscriptionId ? plan.trialDays : 0;
  const customerId = await ensureCustomer(firebase, user);
  const base = user.returnOrigin || appBaseUrl();
  const session = await stripeRequest("checkout/sessions", {
    mode: "subscription",
    customer: customerId,
    client_reference_id: user.uid,
    "line_items[0][price]": priceId,
    ...(trialDays ? { "subscription_data[trial_period_days]": String(trialDays) } : {}),
    "line_items[0][quantity]": "1",
    allow_promotion_codes: "true",
    billing_address_collection: "auto",
    locale: "pt-BR",
    success_url: `${base}/app?billing=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/app?billing=cancelled`,
    "metadata[firebase_uid]": user.uid,
    "metadata[plan_id]": id,
    "subscription_data[metadata][firebase_uid]": user.uid,
    "subscription_data[metadata][plan_id]": id,
  });
  return { url: session.url };
}

async function createPortal(firebase, user) {
  const customer = await firebase.firestore().collection("billingCustomers").doc(user.uid).get();
  const customerId = customer.data()?.stripeCustomerId;
  if (!customerId) throw billingError(404, "billing_customer_not_found");
  const session = await stripeRequest("billing_portal/sessions", {
    customer: customerId,
    return_url: `${user.returnOrigin || appBaseUrl()}/app`,
  });
  return { url: session.url };
}

function verifyStripeSignature(rawBody, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!Buffer.isBuffer(rawBody) || !header || !secret) return false;
  const parts = String(header).split(",").map((part) => part.trim().split("="));
  const timestamp = Number(parts.find(([key]) => key === "t")?.[1]);
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!Number.isFinite(timestamp) || Math.abs(nowSeconds - timestamp) > 300 || !signatures.length) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody.toString("utf8")}`).digest("hex");
  return signatures.some((signature) => {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    return crypto.timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"));
  });
}

function entitlementStatus(stripeStatus) {
  if (["active", "trialing"].includes(stripeStatus)) return "active";
  if (["canceled", "cancelled"].includes(stripeStatus)) return "cancelled";
  return "paused";
}

async function resolveUid(db, object) {
  const metadataUid = object?.metadata?.firebase_uid || object?.client_reference_id;
  if (metadataUid) return String(metadataUid);
  if (!object?.customer) return "";
  const link = await db.collection("billingCustomerLinks").doc(String(object.customer)).get();
  return link.data()?.uid || "";
}

async function applyStripeEvent(firebase, event) {
  const db = firebase.firestore();
  const object = event?.data?.object || {};
  const uid = await resolveUid(db, object);
  const now = new Date().toISOString();
  // Cobrança avulsa (mode=payment). Pix confirma depois: só marca paga
  // quando o Stripe informa payment_status "paid".
  if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type) && object.mode === "payment") {
    const chargeId = String(object.metadata?.charge_id || "");
    if (!uid || !chargeId) return { ignored: true };
    if (object.payment_status !== "paid") return { pending: true, chargeId };
    return markChargePaid(db, chargeId, uid, object.payment_intent || object.id);
  }
  // Pix gerado no app (PaymentIntent): pago libera o plano; expirado cancela.
  if (event.type === "payment_intent.succeeded" && object.metadata?.charge_id) {
    if (!uid) return { ignored: true };
    return markChargePaid(db, String(object.metadata.charge_id), uid, object.id);
  }
  if (["payment_intent.payment_failed", "payment_intent.canceled", "checkout.session.async_payment_failed", "checkout.session.expired"].includes(event.type)) {
    const chargeId = String(object.metadata?.charge_id || "");
    if (!uid || !chargeId) return { ignored: true };
    return cancelSelfCharge(db, chargeId, uid, event.type);
  }
  if (["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
    const planId = String(object.metadata?.plan_id || "").toLowerCase();
    if (!uid || !/^[a-z0-9_-]{2,40}$/.test(planId)) return { ignored: true };
    const status = event.type === "checkout.session.completed" ? "active" : entitlementStatus(object.status);
    await db.collection("adminEntitlements").doc(uid).set({
      planId,
      status,
      source: "stripe",
      provider: "stripe",
      providerCustomerId: object.customer || null,
      providerSubscriptionId: event.type.startsWith("customer.subscription") ? object.id : object.subscription || null,
      validUntil: null,
      updatedAt: now,
    }, { merge: true });
    return { uid, planId, status };
  }
  if (["invoice.paid", "invoice.payment_failed"].includes(event.type)) {
    if (!uid) return { ignored: true };
    const paid = event.type === "invoice.paid";
    const batch = db.batch();
    batch.set(db.collection("adminCharges").doc(event.id), {
      uid,
      amountCents: Number(paid ? object.amount_paid : object.amount_due) || 0,
      currency: String(object.currency || "brl").toUpperCase(),
      status: paid ? "paid" : "failed",
      source: "stripe",
      providerInvoiceId: object.id || null,
      createdAt: now,
      updatedAt: now,
    }, { merge: true });
    batch.set(db.collection("adminEntitlements").doc(uid), { status: paid ? "active" : "paused", updatedAt: now }, { merge: true });
    await batch.commit();
    return { uid, status: paid ? "paid" : "failed" };
  }
  return { ignored: true };
}

async function readRawBody(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw billingError(413, "payload_too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

module.exports = {
  OFFICIAL_APP_URL,
  LEGACY_APP_URL,
  appBaseUrl,
  returnOrigin,
  stripeConfigured,
  requireUser,
  publicBillingState,
  createCheckout,
  createChargeCheckout,
  createPixPayment,
  createBoletoCheckout,
  chargeStatus,
  availableMethods,
  planPrice,
  createPortal,
  grantFromCharge,
  maybeStartAutoTrial,
  markChargePaid,
  verifyStripeSignature,
  applyStripeEvent,
  readRawBody,
};
