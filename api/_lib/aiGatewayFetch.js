function extractJson(text) {
  const raw = String(text || "").trim();
  const match = raw.match(/\{[\s\S]*\}/);
  return JSON.parse(match ? match[0] : raw);
}

// A IA respondeu, mas o JSON veio quebrado (cortado no limite de tokens,
// ou a resposta veio em texto corrido). Antes isso descartava a resposta
// inteira e o Pulsinho caía no modo sem IA. Agora aproveitamos o "reply"
// — ou o texto puro — e só desistimos se não houver nada legível.
// QA 18/11: respostas apareciam com restos do JSON estruturado, como
// `navigationTarget":"planner"}` ou `Follow-ups":[...]`. Remove qualquer
// campo técnico colado ao texto que vai para a pessoa.
const TECH_FIELDS = "followUps|follow-ups|follow_ups|navigationTarget|navigation_target|actions|lookups|asks|kind|provider|reply";
function stripStructuredArtifacts(text) {
  let out = String(text ?? "");
  // Se o próprio texto é um JSON com "reply", usa só o reply.
  const trimmed = out.trim();
  if (/^\{[\s\S]*"reply"\s*:/.test(trimmed)) {
    try { const parsed = JSON.parse(trimmed); if (typeof parsed?.reply === "string") out = parsed.reply; } catch { /* segue limpando */ }
  }
  // Corta a partir do primeiro campo técnico (com ou sem aspas/vírgula antes).
  const cut = new RegExp(`(?:["']?\\s*[,}]?\\s*)?["']?\\b(?:${TECH_FIELDS})\\b["']?\\s*:\\s*[\\[{"'nt0-9-][\\s\\S]*$`, "i");
  out = out.replace(cut, "");
  return out
    .replace(/["'}\]\s,]+$/u, (tail) => (/[}\]]/.test(tail) ? "" : tail))
    .replace(/\bremindes?\b/gi, "lembretes")
    .replace(/\\n/g, "\n")
    .trim();
}

function salvageReply(text) {
  const raw = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  if (!raw) return null;
  const field = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(raw);
  if (field) {
    let value = field[1];
    // Cortado no meio de um escape: remove a barra solta do fim.
    if (/\\$/.test(value) && !/\\\\$/.test(value)) value = value.slice(0, -1);
    try { value = JSON.parse(`"${value}"`); } catch { value = value.replace(/\\n/g, "\n").replace(/\\"/g, '"'); }
    value = stripStructuredArtifacts(String(value).trim());
    return value ? { reply: value, salvaged: true } : null;
  }
  // Texto corrido, sem cara de JSON: vale como resposta (sem restos de campos).
  const plainText = stripStructuredArtifacts(raw);
  if (!/^[{\[]/.test(plainText) && plainText.length >= 2) return { reply: plainText.slice(0, 2400), salvaged: true };
  return null;
}

// Limite de requisições do AI Gateway (plano gratuito: limite por modelo).
// Guardamos, nesta instância, até quando cada modelo pediu pausa — assim
// a próxima pergunta já começa pelo modelo livre, em vez de gastar o tempo
// batendo de novo no que acabou de recusar.
const rateLimitedUntil = new Map();
function retryAfterMs(response) {
  const header = Number(response?.headers?.get?.("retry-after"));
  return Number.isFinite(header) && header > 0 ? Math.min(header * 1000, 60000) : 0;
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Credencial do AI Gateway.
// Na Vercel, o token OIDC das Functions NÃO fica em process.env em tempo de
// execução: ele chega em cada requisição no header "x-vercel-oidc-token"
// (process.env.VERCEL_OIDC_TOKEN só existe no build e no `vercel dev`).
// Por isso lemos, nesta ordem: chave fixa (AI_GATEWAY_API_KEY) → header da
// requisição atual (contexto da Vercel ou o que o handler registrou) →
// variável de ambiente (desenvolvimento local).
const OIDC_HEADER = "x-vercel-oidc-token";
let requestOidcToken = "";
let requestOidcSeenAt = 0;

function headerValue(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") return String(headers.get(name) || "");
  const value = headers[name] ?? headers[name.toLowerCase()];
  return String(Array.isArray(value) ? value[0] : value || "");
}

function vercelRequestContextToken() {
  try {
    const ctx = globalThis[Symbol.for("@vercel/request-context")];
    return headerValue(ctx?.get?.()?.headers, OIDC_HEADER).trim();
  } catch {
    return "";
  }
}

// Os handlers chamam isto logo no início com o `req` recebido.
function rememberRequestOidc(req) {
  const token = headerValue(req?.headers, OIDC_HEADER).trim();
  if (token) {
    requestOidcToken = token;
    requestOidcSeenAt = Date.now();
  }
  return Boolean(token);
}

function gatewayCredential() {
  const apiKey = String(process.env.AI_GATEWAY_API_KEY || "").trim();
  if (apiKey) return apiKey;
  const fromContext = vercelRequestContextToken();
  if (fromContext) return fromContext;
  // Tokens de Function valem 2h; reaproveitamos o da requisição recente
  // (mesma instância) por no máximo 50 minutos.
  if (requestOidcToken && Date.now() - requestOidcSeenAt < 50 * 60 * 1000) return requestOidcToken;
  return String(process.env.VERCEL_OIDC_TOKEN || "").trim();
}

function gatewayCredentialSource() {
  if (String(process.env.AI_GATEWAY_API_KEY || "").trim()) return "api_key";
  if (vercelRequestContextToken()) return "oidc_context";
  if (requestOidcToken && Date.now() - requestOidcSeenAt < 50 * 60 * 1000) return "oidc_request";
  if (String(process.env.VERCEL_OIDC_TOKEN || "").trim()) return "oidc_env";
  return "none";
}

function gatewayModels(providerPreference = "auto") {
  const configured = [
    process.env.AI_GATEWAY_OPENAI_MODEL,
    process.env.AI_GATEWAY_ANTHROPIC_MODEL,
    process.env.AI_GATEWAY_MODEL,
    ...String(process.env.AI_GATEWAY_MODELS || "").split(","),
  ].map((item) => String(item || "").trim()).filter(Boolean);
  const unique = [...new Set(configured)];
  // "auto" começa pelo Claude (Haiku): mais rápido e cerca de 4x mais barato
  // por mensagem; o GPT fica como reserva automática.
  const preferredPrefix = providerPreference === "openai" ? "openai/" : "anthropic/";
  return [...unique.filter((model) => model.startsWith(preferredPrefix)), ...unique.filter((model) => !model.startsWith(preferredPrefix))];
}

function normalizeMessages(messages, userPrompt, maxHistory = 12) {
  const normalized = Array.isArray(messages)
    ? messages
        .filter((message) => ["user", "assistant"].includes(message?.role))
        .map((message) => ({
          role: message.role,
          content: String(message.content || "").trim().slice(0, 2000),
        }))
        .filter((message) => message.content)
        .slice(-maxHistory)
    : [];
  const current = String(userPrompt || "").trim();
  if (current && normalized.at(-1)?.content !== current) normalized.push({ role: "user", content: current });
  return normalized;
}

async function gatewayErrorDetail(response) {
  try {
    const raw = await response.text();
    let body = null;
    try { body = JSON.parse(raw); } catch { body = null; }
    const error = body?.error && typeof body.error === "object" ? body.error : body || {};
    return {
      type: String(error.type || error.code || body?.type || "").slice(0, 80),
      message: String(error.message || body?.message || raw || "").replace(/\s+/g, " ").slice(0, 240),
    };
  } catch {
    return { type: "", message: "" };
  }
}

// Erros que valem para a conta inteira (trocar de modelo não adianta).
function accountWideFailure(result) {
  if (result.status === 401 || result.status === 402) return true;
  return result.status === 403 && /customer_verification_required|payment method|credit card/i.test(`${result.errorType} ${result.errorMessage}`);
}

// Modelo fora do plano (ex.: "Free tier users do not have access to this
// model") ou sem provedor: vale só para ESTE modelo.
const MODEL_UNAVAILABLE_PAUSE_MS = 30 * 60 * 1000;
function modelUnavailable(result) {
  return result.status === 403 && /no_providers_available|do not have access|not available|model_not_found/i.test(`${result.errorType} ${result.errorMessage}`);
}

// GPT-5 mini "pensa" antes de responder e esse raciocínio consome o mesmo
// limite de tokens da resposta. Esforço baixo deixa a conversa rápida e
// evita respostas cortadas (JSON incompleto). Claude Haiku não precisa.
function reasoningFor(model) {
  return /^openai\/(gpt-5|o\d)/.test(model) ? { effort: "low", exclude: true } : null;
}

async function requestModel({ model, token, systemPrompt, userPrompt, messages, userContent, label, timeoutMs, maxTokens = 900, maxHistory = 12, withReasoning = true }) {
  const startedAt = Date.now();
  const reasoning = withReasoning ? reasoningFor(model) : null;
  try {
    const response = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          // userContent: partes prontas (texto + imagem/PDF) para leitura de
          // comprovante; senão, o histórico de texto de sempre.
          ...(Array.isArray(userContent) ? [{ role: "user", content: userContent }] : normalizeMessages(messages, userPrompt, maxHistory)),
        ],
        max_tokens: reasoning ? maxTokens + 1200 : maxTokens,
        ...(reasoning ? { reasoning } : {}),
      }),
    });
    if (!response.ok && response.status === 400 && reasoning) {
      // Se o provedor recusar o parâmetro de raciocínio, tenta de novo sem ele.
      console.warn("ai_gateway_request", { label, status: 400, retry: "without_reasoning", model });
      return requestModel({ model, token, systemPrompt, userPrompt, messages, userContent, label, timeoutMs: Math.max(2500, timeoutMs - (Date.now() - startedAt)), maxTokens, maxHistory, withReasoning: false });
    }
    if (!response.ok) {
      // O corpo do erro diz o motivo exato (cartão não verificado, modelo
      // fora do plano gratuito, sem créditos...). Só metadados vão ao log.
      const detail = await gatewayErrorDetail(response);
      console.warn("ai_gateway_request", { label, status: response.status, durationMs: Date.now() - startedAt, model, errorType: detail.type, errorMessage: detail.message });
      const status = [401, 402, 403, 429].includes(response.status) ? response.status : 502;
      return {
        ok: false, status, errorType: detail.type, errorMessage: detail.message, retryAfterMs: retryAfterMs(response),
        error: response.status === 429 ? "ai_rate_limited" : status === 502 ? "ai_gateway_failed" : status === 402 ? "ai_gateway_no_credits" : "ai_gateway_unauthorized",
      };
    }
    const body = await response.json();
    const content = body.choices?.[0]?.message?.content;
    const text = Array.isArray(content) ? content.map((part) => part?.text || "").join("") : String(content || "");
    let parsed;
    try {
      parsed = extractJson(text);
    } catch {
      parsed = salvageReply(text);
      console.warn("ai_gateway_request", { label, status: response.status, model: body.model || model, error: "invalid_json", salvaged: Boolean(parsed), finish: body.choices?.[0]?.finish_reason || "" });
      if (!parsed) return { ok: false, status: 502, error: "ai_bad_response" };
    }
    console.info("ai_gateway_request", { label, status: response.status, durationMs: Date.now() - startedAt, model: body.model || model });
    return { ok: true, parsed, model: body.model || model, provider: model.split("/")[0] || "gateway" };
  } catch (error) {
    console.warn("ai_gateway_request", { label, error: error?.name === "SyntaxError" ? "invalid_json" : error?.name || "network_error", durationMs: Date.now() - startedAt, model });
    return { ok: false, status: 502, error: "ai_gateway_failed" };
  }
}

async function fetchGatewayJson({ systemPrompt, userPrompt, messages, userContent, label = "assistant", timeoutMs = 15000, totalBudgetMs, providerPreference = "auto", maxTokens = 900, maxHistory = 12 }) {
  const token = gatewayCredential();
  const models = gatewayModels(providerPreference);
  if (!token || !models.length) {
    console.warn("ai_gateway_not_configured", { label, credential: gatewayCredentialSource(), models: models.length });
    return { ok: false, status: 503, error: "ai_gateway_not_configured" };
  }
  // Orçamento total: se o primeiro modelo travar, o segundo ainda tem tempo
  // de responder sem estourar o limite da Function.
  const deadline = Date.now() + (totalBudgetMs || Math.round(timeoutMs * 1.6));
  let last = { ok: false, status: 502, error: "ai_gateway_failed" };
  // Modelos em pausa por limite vão para o fim da fila (sem sair dela).
  const now = Date.now();
  const ordered = [...models.filter((model) => !(rateLimitedUntil.get(model) > now)), ...models.filter((model) => rateLimitedUntil.get(model) > now)];
  const limited = [];
  for (const model of ordered) {
    const remaining = deadline - Date.now();
    if (remaining < 2500) break;
    last = await requestModel({ model, token, systemPrompt, userPrompt, messages, userContent, label, timeoutMs: Math.min(timeoutMs, remaining), maxTokens, maxHistory });
    if (last.ok) {
      rateLimitedUntil.delete(model);
      return last;
    }
    if (last.status === 429) {
      rateLimitedUntil.set(model, Date.now() + (last.retryAfterMs || 20000));
      limited.push(model);
    }
    // 403 por modelo (ex.: fora do plano gratuito) → tenta o próximo modelo
    // e deixa este no fim da fila por 30 min: antes cada mensagem perdia
    // ~250 ms recebendo a mesma recusa.
    if (accountWideFailure(last)) break;
    if (modelUnavailable(last)) rateLimitedUntil.set(model, Date.now() + MODEL_UNAVAILABLE_PAUSE_MS);
  }
  // Todos recusaram por limite: uma nova chance curta, se ainda houver
  // tempo — o limite por minuto costuma liberar em poucos segundos.
  if (!last.ok && last.status === 429 && limited.length) {
    const wait = Math.min(last.retryAfterMs || 2500, 4000);
    if (deadline - Date.now() > wait + 4000) {
      await sleep(wait);
      const model = limited[0];
      const retry = await requestModel({ model, token, systemPrompt, userPrompt, messages, userContent, label: `${label}_retry`, timeoutMs: Math.min(timeoutMs, deadline - Date.now()), maxTokens, maxHistory });
      if (retry.ok) { rateLimitedUntil.delete(model); return retry; }
      last = retry;
    }
  }
  return last;
}

// Pesquisa na internet de QUALQUER assunto pelo próprio AI Gateway: a
// ferramenta "vercel:parallel_search" busca na web, põe os resultados no
// contexto do modelo e devolve a resposta pronta numa chamada só. Com
// mode "fast" definido aqui (e não pelo modelo) a busca é gratuita
// (Vercel, até 31/01/2027); só os tokens do modelo são cobrados.
// Devolve { ok, text, model, provider } — texto livre, não JSON.
async function fetchGatewayWebAnswer({ systemPrompt, prompt, label = "web_search", timeoutMs = 20000, location = "br", maxResults = 8 }) {
  const token = gatewayCredential();
  const models = gatewayModels("openai");
  if (!token || !models.length) return { ok: false, status: 503, error: "ai_gateway_not_configured" };
  const now = Date.now();
  const ordered = [...models.filter((model) => !(rateLimitedUntil.get(model) > now)), ...models.filter((model) => rateLimitedUntil.get(model) > now)];
  const deadline = now + timeoutMs;
  let last = { ok: false, status: 502, error: "ai_gateway_failed" };
  for (const model of ordered.slice(0, 2)) {
    const remaining = deadline - Date.now();
    if (remaining < 3000) break;
    const startedAt = Date.now();
    const reasoning = reasoningFor(model);
    try {
      const response = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(remaining),
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: String(prompt || "").slice(0, 2000) }],
          tools: [{ type: "vercel:parallel_search", config: { mode: "fast", max_results: maxResults, location } }],
          tool_choice: "required",
          max_tokens: reasoning ? 2100 : 900,
          ...(reasoning ? { reasoning } : {}),
        }),
      });
      if (!response.ok) {
        const detail = await gatewayErrorDetail(response);
        console.warn("ai_gateway_web_search", { label, status: response.status, durationMs: Date.now() - startedAt, model, errorType: detail.type, errorMessage: detail.message });
        last = {
          ok: false, status: response.status, errorType: detail.type, errorMessage: detail.message, retryAfterMs: retryAfterMs(response),
          error: response.status === 429 ? "ai_rate_limited" : response.status === 402 ? "ai_gateway_no_credits" : "web_search_failed",
        };
        // Recusa (401/402/403) aqui pode ser da FERRAMENTA de busca, não do
        // modelo: não mexe na fila da conversa normal — só para a busca
        // (quem chama pausa a busca e passa para a próxima camada).
        if ([401, 402, 403].includes(response.status)) break;
        continue;
      }
      const body = await response.json();
      const message = body.choices?.[0]?.message || {};
      const content = message.content;
      const text = (Array.isArray(content) ? content.map((part) => part?.text || "").join("") : String(content || "")).trim();
      const toolCalls = message.provider_metadata?.gateway?.gatewayToolCalls ?? body.provider_metadata?.gateway?.gatewayToolCalls ?? null;
      console.info("ai_gateway_web_search", { label, status: response.status, durationMs: Date.now() - startedAt, model: body.model || model, chars: text.length, finish: body.choices?.[0]?.finish_reason || "", billableSearches: toolCalls });
      if (!text) { last = { ok: false, status: 502, error: "ai_bad_response" }; continue; }
      return { ok: true, text, model: body.model || model, provider: "web-search" };
    } catch (error) {
      console.warn("ai_gateway_web_search", { label, error: error?.name || "network_error", durationMs: Date.now() - startedAt, model });
      last = { ok: false, status: 502, error: "ai_gateway_failed" };
    }
  }
  return last;
}

// Transcrição de áudio pelo AI Gateway (modelos próprios para fala). Reserva
// do Gemini. AI_GATEWAY_TRANSCRIBE_MODEL (opcional) troca o modelo.
const TRANSCRIBE_MODELS = ["openai/gpt-transcribe", "openai/whisper-1"];
async function fetchGatewayTranscript({ audioBase64, mimeType, timeoutMs = 12000, totalBudgetMs = 18000 }) {
  const token = gatewayCredential();
  if (!token) return { ok: false, status: 503, error: "ai_gateway_not_configured" };
  const custom = String(process.env.AI_GATEWAY_TRANSCRIBE_MODEL || "").trim();
  const models = [...new Set([custom, ...TRANSCRIBE_MODELS].filter(Boolean))].slice(0, 3);
  const deadline = Date.now() + totalBudgetMs;
  let last = { ok: false, status: 502, error: "ai_gateway_failed" };
  for (const model of models) {
    const remaining = deadline - Date.now();
    if (remaining < 2000) break;
    const startedAt = Date.now();
    try {
      const response = await fetch("https://ai-gateway.vercel.sh/v4/ai/transcription-model", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "ai-gateway-protocol-version": "0.0.1",
          "ai-transcription-model-specification-version": "4",
          "ai-model-id": model,
        },
        signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)),
        body: JSON.stringify({
          audio: audioBase64,
          mediaType: mimeType,
          ...(model === "openai/gpt-transcribe" ? { providerOptions: { openai: { languages: ["pt"] } } } : {}),
        }),
      });
      if (!response.ok) {
        const detail = await gatewayErrorDetail(response);
        console.warn("ai_gateway_transcription", { status: response.status, durationMs: Date.now() - startedAt, model, errorType: detail.type, errorMessage: detail.message });
        last = { ok: false, status: response.status, errorType: detail.type, errorMessage: detail.message, error: "ai_gateway_failed" };
        if (accountWideFailure(last)) break;
        continue;
      }
      const text = String((await response.json())?.text || "").trim();
      console.info("ai_gateway_transcription", { status: response.status, durationMs: Date.now() - startedAt, model, chars: text.length });
      return { ok: true, text, model };
    } catch (error) {
      console.warn("ai_gateway_transcription", { error: error?.name || "network_error", durationMs: Date.now() - startedAt, model });
      last = { ok: false, status: 502, error: "ai_gateway_failed" };
    }
  }
  return last;
}

module.exports = { fetchGatewayJson, fetchGatewayTranscript, fetchGatewayWebAnswer, gatewayCredential, gatewayCredentialSource, rememberRequestOidc, gatewayModels, normalizeMessages, salvageReply, stripStructuredArtifacts, _rateLimitedUntil: rateLimitedUntil };
