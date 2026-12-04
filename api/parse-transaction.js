// api/parse-transaction.js
// ============================================================
// Endpoint usado pelo recurso "✨ Lançar por texto" em Finanças.
// Usa o nível GRATUITO da API do Gemini (Google).
//
// Por que isso precisa de um backend (e não pode ser chamado direto do
// navegador): a chave da API é secreta. Se o app chamasse o Gemini direto
// do navegador, qualquer pessoa poderia abrir o DevTools e roubar a chave —
// e ela ficaria associada à SUA cota gratuita. Por isso o frontend chama
// ESTE endpoint (no mesmo domínio, sem problema de CORS), e é ele quem
// guarda a chave e fala com a IA.
//
// Fluxo:
//   1) Confirma que quem está chamando é um usuário de verdade, logado no
//      PulseNote (verifica o token do Firebase Auth) — sem isso, qualquer
//      pessoa na internet poderia consumir sua cota gratuita do Gemini.
//   2) Manda o texto livre + a lista de categorias do usuário para o
//      Gemini, com um "responseSchema" que obriga a resposta a vir num
//      formato JSON fixo (e a escolher só entre os ids de categoria que
//      realmente existem para esse usuário).
//   3) Se o Gemini falhar por qualquer motivo (cota do nível grátis
//      esgotada, erro de rede etc.), devolve um erro claro — o frontend
//      then cai para o reconhecimento local (sem IA) como reserva, então o
//      recurso nunca trava completamente.
//
// Variáveis de ambiente necessárias (configure no painel da Vercel — veja
// AI_FEATURE_SETUP.md):
//   GEMINI_API_KEY
//   FIREBASE_PROJECT_ID
//   FIREBASE_CLIENT_EMAIL
//   FIREBASE_PRIVATE_KEY
// ============================================================

const { rememberRequestOidc } = require("./_lib/aiGatewayFetch");
const { getFirebaseAdmin } = require("./_lib/firebaseAdmin");
const { parseTransactionText, parseTransactionImage, transcribeAudio } = require("./_lib/parseTransactionAI");
const { checkUserFeature } = require("./_lib/admin");

// ── Limite diário contra abuso (custo da IA) ─────────────────────
// Separado da cota de conversas do Pulsinho: lançar por texto/foto/áudio não
// gasta as conversas da pessoa. Folgado para uso real; só barra robôs/abuso.
// Ajustável por PARSE_DAILY_LIMIT_TEXT / PARSE_DAILY_LIMIT_MEDIA (0 = sem
// limite). Se o contador falhar, a leitura segue (nunca derruba o recurso).
function parseDailyLimit(kind) {
  const raw = String(process.env[kind === "media" ? "PARSE_DAILY_LIMIT_MEDIA" : "PARSE_DAILY_LIMIT_TEXT"] ?? "").trim();
  const value = Number(raw);
  if (raw && Number.isInteger(value) && value >= 0 && value <= 100000) return value;
  return kind === "media" ? 60 : 300;
}

async function consumeParseQuota(uid, kind) {
  const limit = parseDailyLimit(kind);
  if (!limit) return true;
  try {
    const db = getFirebaseAdmin().firestore();
    const day = new Date().toISOString().slice(0, 10);
    const ref = db.collection("aiParseUsage").doc(uid);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data() || {} : {};
      const used = data.day === day ? Math.max(0, Number(data[kind]) || 0) : 0;
      if (used >= limit) return false;
      tx.set(ref, data.day === day ? { [kind]: used + 1, updatedAt: new Date().toISOString() } : { day, [kind]: 1, updatedAt: new Date().toISOString() }, { merge: data.day === day });
      return true;
    });
  } catch (err) {
    console.error("Falha no limite diário de leitura por IA:", err?.message || err);
    return true;
  }
}

async function verifyUser(req) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) throw new Error("missing_token");

  const fb = getFirebaseAdmin();
  const decoded = await fb.auth().verifyIdToken(token, true);
  return decoded.uid;
}

module.exports = async (req, res) => {
  rememberRequestOidc(req);
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed" });
  }

  // ── 1) Autenticação ──────────────────────────────────────────
  let uid;
  try {
    uid = await verifyUser(req);
  } catch (err) {
    console.error("Falha na autenticação:", err.message);
    return res.status(401).json({ error: "unauthorized" });
  }

  // A chave do painel administrativo governa o backend de verdade:
  // desligar IA ou colocar em manutenção impede novas chamadas ao Gemini.
  try {
    const access = await checkUserFeature(getFirebaseAdmin().firestore(), uid, "aiParsing");
    if (!access.allowed) {
      const status = access.reason === "maintenance" || access.reason === "feature_disabled" ? 503 : 403;
      return res.status(status).json({ error: access.reason });
    }
  } catch (err) {
    console.error("Falha ao verificar acesso à IA:", err?.message || err);
    return res.status(503).json({ error: "service_unavailable" });
  }

  // ── 2) Validação básica + chamada à IA (lógica compartilhada com o
  //      webhook do WhatsApp — ver api/_lib/parseTransactionAI.js) ──
  const { text, categories, today, mode } = req.body || {};

  // Foto/PDF do comprovante (botão "Foto / PDF do comprovante" em Finanças).
  // O modo áudio segue aceito aqui, mas o app não grava mais pelo microfone
  // (áudio chega só pelo WhatsApp). Usa a mesma IA do WhatsApp e respeita
  // a chave "mediaRecognition" do painel administrativo.
  if (mode === "image" || mode === "audio") {
    return handleMedia(req, res, uid);
  }

  if (!(await consumeParseQuota(uid, "text"))) return res.status(429).json({ error: "daily_limit" });

  let result;
  try {
    result = await parseTransactionText({ text, categories, today });
  } catch (err) {
    console.error("Falha ao interpretar lançamento:", err?.message || err);
    return res.status(502).json({ error: "parser_unavailable" });
  }

  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  return res.status(200).json(result.entry);
};

// ── Comprovante (imagem/PDF) e áudio ─────────────────────────────
// Limites: o corpo de uma função da Vercel aceita ~4,5 MB; o app reduz fotos
// para JPEG de até 1600px e limita PDF a 2,5 MB e áudio a 3 MB antes de enviar.
const MAX_MEDIA_BASE64 = 4_300_000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"]);
const AUDIO_TYPES = new Set(["audio/wav", "audio/x-wav", "audio/wave", "audio/ogg", "audio/mpeg", "audio/mp3", "audio/mp4", "audio/aac", "audio/x-m4a", "audio/flac", "audio/webm"]);

async function handleMedia(req, res, uid) {
  const { mode, categories, today } = req.body || {};
  const mimeType = String(req.body?.mimeType || "").split(";")[0].trim().toLowerCase();
  const base64 = mode === "image" ? req.body?.imageBase64 : req.body?.audioBase64;

  if (typeof base64 !== "string" || !base64 || !/^[A-Za-z0-9+/=]+$/.test(base64.slice(0, 200))) {
    return res.status(400).json({ error: mode === "image" ? "invalid_image" : "invalid_audio" });
  }
  if (base64.length > MAX_MEDIA_BASE64) return res.status(413).json({ error: "media_too_large" });
  if (!(mode === "image" ? IMAGE_TYPES : AUDIO_TYPES).has(mimeType)) return res.status(415).json({ error: "unsupported_media" });

  try {
    const access = await checkUserFeature(getFirebaseAdmin().firestore(), uid, "mediaRecognition");
    if (!access.allowed) {
      const status = access.reason === "maintenance" || access.reason === "feature_disabled" ? 503 : 403;
      return res.status(status).json({ error: access.reason });
    }
  } catch (err) {
    console.error("Falha ao verificar acesso à leitura de mídia:", err?.message || err);
    return res.status(503).json({ error: "service_unavailable" });
  }
  if (!(await consumeParseQuota(uid, "media"))) return res.status(429).json({ error: "daily_limit" });

  try {
    if (mode === "image") {
      const result = await parseTransactionImage({ imageBase64: base64, mimeType, categories, today });
      if (!result.ok) return res.status(result.status).json({ error: result.error });
      // Junto vai o tipo do documento (boleto, cupom…), se está pago e o
      // vencimento: o app usa isso para AGENDAR um boleto em aberto em vez de
      // lançar como gasto de hoje (antes essa informação era descartada aqui).
      return res.status(200).json({ ...result.entry, assessment: result.mediaAssessment || null });
    }
    const heard = await transcribeAudio({ audioBase64: base64, mimeType });
    if (!heard.ok) return res.status(heard.status || 422).json({ error: heard.error || "audio_not_understood" });
    const result = await parseTransactionText({ text: heard.transcript, categories, today });
    if (!result.ok) return res.status(result.status === 400 ? 422 : result.status).json({ error: result.error, transcript: heard.transcript });
    return res.status(200).json({ ...result.entry, transcript: heard.transcript });
  } catch (err) {
    console.error("Falha ao interpretar mídia:", err?.message || err);
    return res.status(502).json({ error: "parser_unavailable" });
  }
}
