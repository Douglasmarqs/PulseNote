const { callName } = require("./_lib/nickname");
const { getFirebaseAdmin } = require("./_lib/firebaseAdmin");
const { createAiQuota } = require("./_lib/aiQuota");
const { rememberRequestOidc } = require("./_lib/aiGatewayFetch");
const { buildFinanceForecast } = require("./_lib/financeForecast");
const { askPulsinho } = require("./_lib/pulsinhoAssistant");
const { loadFinanceState, PRIVATE_WORKSPACES } = require("./_lib/financeState");
const { sendTestPush } = require("./_lib/pushSend");
const { TONES } = require("./_lib/pulsinhoTone");

function bodyOf(req) {
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  return req.body && typeof req.body === "object" ? req.body : null;
}

function numberParam(value) {
  if (value === undefined || value === null || value === "") return 0;
  const raw = String(value).trim();
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const number = Number(normalized);
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) / 100 : null;
}

module.exports = async (req, res) => {
  rememberRequestOidc(req);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "")?.[1];
  if (!token) return res.status(401).json({ error: "unauthorized" });

  try {
    const firebase = getFirebaseAdmin();
    const decoded = await firebase.auth().verifyIdToken(token, true);
    if (req.method === "GET") {
      const workspaceId = typeof req.query?.workspaceId === "string" ? req.query.workspaceId : undefined;
      const purchaseAmount = numberParam(req.query?.amount);
      if (purchaseAmount === null) return res.status(400).json({ error: "invalid_amount" });
      const { state } = await loadFinanceState(firebase.firestore(), decoded.uid, workspaceId);
      const forecast = buildFinanceForecast(state, {
        workspaceId,
        purchaseAmount,
        purchaseDate: typeof req.query?.purchaseDate === "string" ? req.query.purchaseDate : undefined,
        reserve: req.query?.reserve === undefined ? undefined : numberParam(req.query.reserve),
      });
      return res.status(200).json({ ok: true, forecast });
    }

    const body = bodyOf(req);
    if (!body) return res.status(400).json({ error: "invalid_json" });
    // Central de notificações → "Enviar teste": push só para os aparelhos
    // da própria conta (uid do token verificado), no máximo 1 por minuto.
    if (body.action === "push-test") {
      const test = await sendTestPush(firebase, decoded.uid);
      if (!test.ok) return res.status(test.status || 400).json({ error: test.error });
      return res.status(200).json(test);
    }
    const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : undefined;
    // A conversa precisa do estado pessoal (tarefas, agenda, notas, metas)
    // mesmo quando o espaço financeiro ativo é compartilhado; nesse caso
    // as finanças do espaço substituem as pessoais na análise.
    const db = firebase.firestore();
    // Pessoal e espaço compartilhado leem em paralelo (antes, um após o outro).
    const sharedSpace = workspaceId && !PRIVATE_WORKSPACES.has(workspaceId);
    const [personal, sharedFinance] = await Promise.all([
      loadFinanceState(db, decoded.uid, "personal"),
      sharedSpace ? loadFinanceState(db, decoded.uid, workspaceId) : null,
    ]);
    const finance = sharedFinance || personal;
    const mergedState = finance.shared ? { ...personal.state, ...finance.state } : personal.state;
    // O app manda o jeito que a pessoa acabou de escolher: vale já nesta
    // pergunta, mesmo que a gravação na nuvem ainda esteja a caminho.
    const state = typeof body.pulsinhoTone === "string" && Object.prototype.hasOwnProperty.call(TONES, body.pulsinhoTone)
      ? { ...mergedState, pulsinhoTone: body.pulsinhoTone }
      : mergedState;
    const quota = createAiQuota({ db, uid: decoded.uid, actor: { email: decoded.email || "", emailVerified: decoded.email_verified === true } });
    const result = await askPulsinho({
      quota,
      state,
      question: body.question,
      history: body.history,
      workspaceId,
      workspaceName: finance.shared ? finance.name : ({ personal: "Pessoal", couple: "Casal", family: "Família", business: "Empresa" })[workspaceId] || "Pessoal",
      // Apelido salvo (WhatsApp ou app) vale aqui também.
      name: callName(personal.state, typeof decoded.name === "string" ? decoded.name : ""),
      accountName: typeof decoded.name === "string" ? decoded.name : "",
      channel: "app",
      providerPreference: ["openai", "anthropic"].includes(body.providerPreference) ? body.providerPreference : state.aiProviderPreference,
    });
    if (!result.ok) return res.status(Number(result.status) || 502).json({ error: result.error || "assistant_unavailable" });
    return res.status(200).json(result);
  } catch (error) {
    const authError = String(error?.code || "").startsWith("auth/");
    if (authError) return res.status(401).json({ error: "unauthorized" });
    if (["space_not_found", "space_forbidden"].includes(error?.code)) return res.status(error.code === "space_forbidden" ? 403 : 404).json({ error: error.code });
    const isForecast = req.method === "GET";
    console.error(isForecast ? "finance_forecast_failed" : "pulsinho_request_failed", { code: error?.code || error?.message || "unknown" });
    return res.status(500).json({ error: isForecast ? "forecast_unavailable" : "assistant_unavailable" });
  }
};
