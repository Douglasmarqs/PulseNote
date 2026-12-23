// api/_lib/geminiFetch.js
// ============================================================
// Chamada única e resiliente ao endpoint generateContent do Gemini,
// compartilhada por parseCommandIntent.js e parseTransactionAI.js.
//
// GEMINI_MODEL fica centralizado AQUI — é o único lugar que precisa
// mudar pra trocar de modelo (ex.: "gemini-3.1-flash-lite" -> um Flash
// completo como "gemini-3.7-flash"). Antes de trocar em produção,
// confirme o nome exato do modelo em
// https://ai.google.dev/gemini-api/docs/models (ou no seletor de
// modelo dentro do seu próprio AI Studio) — nomes de modelo do Gemini
// mudam com frequência, e um nome errado aqui derruba TODAS as
// chamadas de IA do app (WhatsApp e "Lançar por texto") com erro 404.
//
// Antes, uma instabilidade passageira da API (429 de rate limit, 5xx,
// timeout de rede, ou uma resposta que não veio como JSON válido)
// derrubava a mensagem inteira na hora — sem repetir a tentativa, o
// usuário via a mensagem genérica de "não entendi" mesmo tendo escrito
// uma frase perfeitamente compreensível. Isso é exatamente a classe de
// falha que apareceu nos logs antes da troca de modelo (ver comentário
// em parseTransactionAI.js) — a diferença é que agora, em vez de só
// trocar de modelo, também damos 1 nova chance antes de desistir.
// ============================================================

const GEMINI_MODEL = "gemini-3.8-flash";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// label: string curta só pra identificar a origem da chamada nos logs
// (ex.: "intent", "transaction"). attempts: quantas tentativas no total
// (2 = tenta 1x, e se der erro de rede/HTTP tenta mais 1x). thinkingLevel:
// "low"|"medium"|"high" (família Gemini 3 — ver
// https://ai.google.dev/gemini-api/docs/whats-new-gemini-3.5); "minimal"
// NÃO existe no 3.8 Flash. Omitido, o modelo usa o padrão dele (medium).
// Usar "high" onde a mensagem pode ser ambígua/composta (várias
// intenções possíveis, correção implícita, categoria por sentido em vez
// de palavra-chave) vale o raciocínio extra; pra chamada simples e
// sensível a latência, deixe no padrão.
async function fetchGeminiJson({ model, apiKey, systemPrompt, contents, generationConfig, label, attempts = 2, thinkingLevel, timeoutMs = 9000 }) {
  let lastFailure = { ok: false, status: 502, error: "ai_request_failed" };
  const fullGenerationConfig = thinkingLevel
    ? { ...generationConfig, thinkingConfig: { thinkingLevel } }
    : generationConfig;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    let raw;
    const startedAt = Date.now();
    try {
      const aiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(timeoutMs),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ parts: contents }],
            generationConfig: fullGenerationConfig,
          }),
        }
      );

      if (!aiRes.ok) {
        const retryable = aiRes.status === 429 || aiRes.status >= 500;
        const log = attempt < attempts && retryable ? console.warn : console.error;
        log("gemini_request", { label, attempt, status: aiRes.status, durationMs: Date.now() - startedAt });
        lastFailure = aiRes.status === 429
          ? { ok: false, status: 429, error: "ai_rate_limited" }
          : { ok: false, status: 502, error: "ai_request_failed" };
        if (attempt < attempts && retryable) {
          await sleep(350 * attempt);
          continue;
        }
        return lastFailure;
      }

      const data = await aiRes.json();
      raw = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
      console.info("gemini_request", { label, attempt, status: aiRes.status, durationMs: Date.now() - startedAt });
    } catch (err) {
      const log = attempt < attempts ? console.warn : console.error;
      log("gemini_request", { label, attempt, error: err?.name || "network_error", durationMs: Date.now() - startedAt });
      lastFailure = { ok: false, status: 502, error: "ai_request_failed" };
      if (attempt < attempts) {
        await sleep(350 * attempt);
        continue;
      }
      return lastFailure;
    }

    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
      return { ok: true, parsed, raw };
    } catch (err) {
      console.error("gemini_bad_json", { label, attempt, durationMs: Date.now() - startedAt });
      lastFailure = { ok: false, status: 502, error: "ai_bad_response" };
      if (attempt < attempts) {
        await sleep(250 * attempt);
        continue;
      }
      return lastFailure;
    }
  }

  return lastFailure;
}

// Motivo do erro do Google (RESOURCE_EXHAUSTED, cota por dia/minuto...),
// sem números de projeto: só o necessário para saber o que aconteceu.
async function googleErrorDetail(response) {
  try {
    const body = await response.json();
    const error = body?.error || {};
    const quota = (Array.isArray(error.details) ? error.details : [])
      .flatMap((detail) => (Array.isArray(detail?.violations) ? detail.violations : []))
      .map((violation) => String(violation?.quotaId || violation?.quotaMetric || "").slice(0, 120))
      .filter(Boolean)[0] || "";
    return {
      reason: String(error.status || "").slice(0, 40),
      quota,
      message: String(error.message || "").replace(/\d{6,}/g, "#").replace(/\s+/g, " ").slice(0, 200),
    };
  } catch {
    return {};
  }
}

// Resposta em texto com pesquisa do Google (grounding) — usada pelo
// Pulsinho para notícias e informações atuais. Devolve o texto e as
// fontes citadas pelo próprio Gemini (groundingMetadata).
// GEMINI_SEARCH_MODEL (opcional, na Vercel) troca só o modelo da pesquisa
// do Google — útil quando a cota gratuita de pesquisa de um modelo é zero.
function geminiSearchModel() {
  return String(process.env.GEMINI_SEARCH_MODEL || "").trim() || GEMINI_MODEL;
}

async function fetchGeminiGrounded({ apiKey, systemPrompt, prompt, label = "grounded", model = geminiSearchModel(), timeoutMs = 15000 }) {
  const startedAt = Date.now();
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { maxOutputTokens: 1000 },
      }),
    });
    if (!response.ok) {
      const detail = await googleErrorDetail(response);
      console.warn("gemini_grounded_request", { label, model, status: response.status, durationMs: Date.now() - startedAt, ...detail });
      return { ok: false, status: response.status, error: response.status === 429 ? "ai_rate_limited" : "ai_request_failed", detail, model };
    }
    const data = await response.json();
    const candidate = data.candidates?.[0] || {};
    const text = (candidate.content?.parts || []).map((part) => part.text || "").join("").trim();
    const sources = (candidate.groundingMetadata?.groundingChunks || [])
      .map((chunk) => chunk?.web)
      .filter((web) => web && (web.title || web.uri))
      .map((web) => ({ title: String(web.title || "").slice(0, 80), uri: String(web.uri || "") }));
    console.info("gemini_grounded_request", { label, model, status: response.status, durationMs: Date.now() - startedAt, sources: sources.length });
    return text ? { ok: true, text, sources, provider: "gemini-search", model } : { ok: false, status: 502, error: "ai_bad_response", model };
  } catch (error) {
    console.warn("gemini_grounded_request", { label, model, error: error?.name || "network_error", durationMs: Date.now() - startedAt });
    return { ok: false, status: 504, error: error?.name === "TimeoutError" ? "timeout" : "ai_request_failed", model };
  }
}

// O plano gratuito do Gemini permite que o Google use o conteúdo enviado
// para melhorar produtos (com revisão humana). Por isso, sem a confirmação
// de plano pago (GEMINI_PAID_TIER=true na Vercel), o Gemini não recebe
// textos com dados pessoais quando existe alternativa (GPT/Claude pelo
// gateway). Fotos/PDF e áudio começam no Gemini e têm o gateway
// como reserva.
function geminiAllowedForPersonalText() {
  return String(process.env.GEMINI_PAID_TIER || "").trim().toLowerCase() === "true";
}

module.exports = { fetchGeminiJson, fetchGeminiGrounded, geminiSearchModel, geminiAllowedForPersonalText, GEMINI_MODEL };
