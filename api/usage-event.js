"use strict";

const { getAdmin } = require("./_lib/admin");
const { recordUsage } = require("./_lib/usageTracking");

const ALLOWED_AREAS = new Set(["dashboard", "planner", "notes", "finances", "autopilot", "profile", "settings"]);

module.exports = async function usageEvent(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // Endereço /api/... que não existe chega aqui pelo vercel.json. Mora neste
  // arquivo porque a pasta api/ já tem 12 funções, o máximo do plano gratuito.
  if (req.query?.mode === "not-found") return res.status(404).json({ error: "not_found" });
  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  const authorization = req.headers?.authorization || "";
  if (!authorization.startsWith("Bearer ")) return res.status(401).json({ error: "unauthorized" });
  const area = typeof req.body?.area === "string" ? req.body.area.trim().toLowerCase() : "";
  if (!ALLOWED_AREAS.has(area)) return res.status(400).json({ error: "invalid_area" });
  // "beat" = o app continua aberto e visível; mantém a sessão viva sem contar visualização.
  const beat = req.body?.beat === true;

  try {
    const firebase = getAdmin();
    const decoded = await firebase.auth().verifyIdToken(authorization.slice(7), true);
    const user = await firebase.auth().getUser(decoded.uid);
    if (user.disabled || !user.emailVerified) return res.status(403).json({ error: "forbidden" });
    await recordUsage(firebase, {
      uid: decoded.uid,
      kind: beat ? "beat" : "view",
      area,
      userAgent: req.headers?.["user-agent"] || "",
      channel: "app",
    });
    return res.status(204).end();
  } catch (error) {
    const status = error.code?.startsWith("auth/") ? 401 : 500;
    if (status === 500) console.error("Falha ao registrar uso agregado:", error);
    return res.status(status).json({ error: status === 500 ? "internal_error" : "unauthorized" });
  }
};

module.exports._test = { ALLOWED_AREAS };
