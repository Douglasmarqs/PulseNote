"use strict";

// Limite de frequência por conta (janela fixa), guardado no Firestore para
// valer entre instâncias da Vercel. Usado nas rotas que criam coisas fora do
// app (sessões de pagamento na Stripe, Pix, convites por e-mail): impede
// que alguém com uma conta válida dispare centenas de pedidos seguidos.
// A coleção "rateLimits" fica fechada ao app (regra padrão: nega tudo).
// Se o Firestore falhar, o pedido segue (nunca derruba o recurso).

function cleanKey(value) {
  return String(value || "").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 140) || "anon";
}

async function hitRateLimit(db, key, { limit, windowMs, now = Date.now() } = {}) {
  if (!db || !limit || !windowMs) return { ok: true };
  const ref = db.collection("rateLimits").doc(cleanKey(key));
  try {
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data() || {} : {};
      const start = Number(data.start) || 0;
      const fresh = !start || now - start >= windowMs;
      const count = fresh ? 0 : Number(data.count) || 0;
      if (count >= limit) {
        return { ok: false, retryAfter: Math.max(1, Math.ceil((start + windowMs - now) / 1000)) };
      }
      tx.set(ref, {
        start: fresh ? now : start,
        count: count + 1,
        // Para a política de expiração (TTL) do Firestore apagar sozinho.
        expiresAt: new Date((fresh ? now : start) + windowMs * 2),
      });
      return { ok: true };
    });
  } catch (error) {
    console.error("rate_limit_unavailable", { code: String(error?.code || error?.message || "unknown").slice(0, 80) });
    return { ok: true };
  }
}

function sendRateLimited(res, result) {
  if (result?.retryAfter) res.setHeader("Retry-After", String(result.retryAfter));
  return res.status(429).json({ error: "too_many_requests" });
}

module.exports = { hitRateLimit, sendRateLimited, cleanKey };
