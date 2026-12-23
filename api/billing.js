"use strict";

const { getAdmin } = require("./_lib/admin");
const { hitRateLimit, sendRateLimited } = require("./_lib/rateLimit");
const { requireUser, returnOrigin, publicBillingState, createCheckout, createChargeCheckout, createPortal, createPixPayment, createBoletoCheckout, chargeStatus } = require("./_lib/billing");

module.exports = async function billingApi(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method)) return res.status(405).json({ error: "method_not_allowed" });
  try {
    const firebase = getAdmin();
    const user = { ...await requireUser(req, firebase), returnOrigin: returnOrigin(req) };
    const action = String(req.query?.action || "status");
    // Ações que criam sessão na Stripe/Pix: no máximo 12 a cada 10 minutos.
    if (req.method === "POST") {
      const gate = await hitRateLimit(firebase.firestore(), `billing_${user.uid}`, { limit: 12, windowMs: 10 * 60 * 1000 });
      if (!gate.ok) return sendRateLimited(res, gate);
    }
    let result;
    if (req.method === "GET" && action === "status") result = await publicBillingState(firebase, user);
    else if (req.method === "POST" && action === "checkout") result = await createCheckout(firebase, user, req.body?.planId, req.body?.interval === "year" ? "year" : "month");
    else if (req.method === "POST" && action === "portal") result = await createPortal(firebase, user);
    else if (req.method === "POST" && action === "charge-pay") result = await createChargeCheckout(firebase, user, req.body?.chargeId);
    else if (req.method === "POST" && action === "pix-start") result = await createPixPayment(firebase, user, req.body?.planId, req.body?.interval === "year" ? "year" : "month");
    else if (req.method === "POST" && action === "boleto-start") result = await createBoletoCheckout(firebase, user, req.body?.planId);
    else if (req.method === "GET" && action === "charge-status") result = await chargeStatus(firebase, user, req.query?.id);
    else return res.status(404).json({ error: "unknown_action" });
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error("billing_api_failed", { code: error.code || error.message });
    return res.status(status).json({ error: status >= 500 ? "internal_error" : (error.code || error.message) });
  }
};
