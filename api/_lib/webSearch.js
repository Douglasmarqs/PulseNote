"use strict";

// Pesquisa na internet do Pulsinho, em camadas — sobre QUALQUER assunto.
// Até 31/01/2027 (busca do Gateway grátis):
//   Gateway/Parallel → Gemini/Google → clima → Tavily → Google Notícias.
// A partir de 01/02/2027 a busca do Gateway passa a ser cobrada e vai
// sozinha para o fim:
//   Gemini/Google → clima → Tavily → Gateway (pago; WEB_SEARCH_PAID=off
//   desliga) → Google Notícias.
// Nas camadas de resultados (clima, Tavily, notícias) a IA do PulseNote
// escreve a resposta a partir do que foi encontrado.
// Só a pergunta (e, no clima, o nome da cidade) sai daqui: nenhum dado
// pessoal, como diz a política de privacidade.

const { fetchGeminiGrounded } = require("./geminiFetch");
const { fetchGatewayWebAnswer } = require("./aiGatewayFetch");

// Depois de um 429 do Gemini, a mesma instância não insiste por um tempo:
// cada tentativa custava ~100 ms só para receber "cota esgotada".
const GEMINI_COOLDOWN_MS = 10 * 60 * 1000;
let geminiSearchPausedUntil = 0;
// A busca do Gateway pausa por pouco tempo em 429 e por mais tempo quando
// a conta recusa a ferramenta (403/402) — aí as outras camadas assumem.
let gatewaySearchPausedUntil = 0;

function plain(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

async function fetchWithTimeout(url, { timeoutMs = 6000, headers = {} } = {}) {
  return fetch(url, { headers: { "User-Agent": "PulseNote/1.0 (+assistente)", ...headers }, signal: AbortSignal.timeout(timeoutMs) });
}

// ── Clima (Open-Meteo) ──────────────────────────────────────────
const WEATHER_RE = /\b(clima|tempo (?:hoje|amanha|agora|em|no|na|para|pra)|previsao do tempo|temperatura|graus|vai chover|chovendo|chuva|calor|frio|umidade|sol hoje|esta fazendo (?:frio|calor|sol))\b/;
const WEATHER_WORDS = /\b(qual|quantos?|quanto|como|que|esta|ta|estao|vai|fazer|fazendo|faz|graus?|grau|temperatura|clima|tempo|previsao|do|da|de|dos|das|em|no|na|nos|nas|para|pra|hoje|amanha|agora|neste|nesse|momento|chover|chovendo|chuva|calor|frio|umidade|sol|vento|ai|la|aqui|a|o|e|pulse|pulsinho|cidade|atual|atualmente|celsius|c)\b/g;

function isWeatherQuestion(text) {
  return WEATHER_RE.test(plain(text));
}

// "temperatura em Belo Horizonte hoje" → "belo horizonte". Siglas comuns
// de capitais viram o nome completo (o geocoder não entende "bh").
const CITY_ALIASES = { bh: "Belo Horizonte", sp: "São Paulo", sampa: "São Paulo", rj: "Rio de Janeiro", poa: "Porto Alegre", bsb: "Brasília", cwb: "Curitiba", ssa: "Salvador", rec: "Recife", fortal: "Fortaleza" };
const TRAILING_FILLER = /(?:\s+(?:hoje|amanha|amanhã|agora|neste momento|nesse momento|de manha|de manhã|a tarde|à tarde|a noite|à noite|pulse|pulsinho|por favor|pfv|atualmente|ai|aí|la|lá))+$/i;
function weatherPlace(text) {
  const lower = String(text || "").toLowerCase().replace(/[?!.,;:()"]/g, " ").replace(/\s+/g, " ").trim();
  const alias = plain(lower).split(" ").find((word) => CITY_ALIASES[word]);
  if (alias) return CITY_ALIASES[alias];
  // "… em Belo Horizonte hoje" / "… no Rio de Janeiro" / "… para Juiz de Fora"
  const after = lower.match(/\b(?:em|no|na|para|pra)\s+(.+)$/);
  if (after) {
    const place = after[1].replace(TRAILING_FILLER, "").trim();
    if (place && !WEATHER_RE.test(plain(place))) return place.split(" ").slice(0, 5).join(" ");
  }
  const rest = plain(lower).replace(WEATHER_WORDS, " ").replace(/\s+/g, " ").trim();
  return rest.split(" ").slice(0, 4).join(" ");
}

const WEATHER_CODES = {
  0: "céu limpo", 1: "poucas nuvens", 2: "parcialmente nublado", 3: "nublado", 45: "neblina", 48: "neblina",
  51: "garoa fraca", 53: "garoa", 55: "garoa forte", 61: "chuva fraca", 63: "chuva", 65: "chuva forte",
  71: "neve fraca", 73: "neve", 75: "neve forte", 80: "pancadas de chuva fracas", 81: "pancadas de chuva", 82: "pancadas de chuva fortes",
  95: "trovoadas", 96: "trovoadas com granizo", 99: "trovoadas com granizo",
};

async function searchWeather(question, { timeoutMs = 6000 } = {}) {
  const place = weatherPlace(question);
  if (!place) return null;
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=5&language=pt&format=json`;
  const geoRes = await fetchWithTimeout(geoUrl, { timeoutMs });
  if (!geoRes.ok) return null;
  const geo = await geoRes.json();
  const options = Array.isArray(geo?.results) ? geo.results : [];
  // Prefere o Brasil quando há cidades com o mesmo nome.
  const city = options.find((item) => item.country_code === "BR") || options[0];
  if (!city) return null;
  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}`
    + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m"
    + "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&forecast_days=2&timezone=auto";
  const res = await fetchWithTimeout(forecastUrl, { timeoutMs });
  if (!res.ok) return null;
  const data = await res.json();
  const cur = data?.current || {};
  const daily = data?.daily || {};
  const day = (i) => ({
    data: daily.time?.[i] || "",
    maxima: daily.temperature_2m_max?.[i], minima: daily.temperature_2m_min?.[i],
    chanceDeChuva: daily.precipitation_probability_max?.[i], condicao: WEATHER_CODES[daily.weather_code?.[i]] || "",
  });
  return {
    tipo: "clima",
    local: [city.name, city.admin1, city.country].filter(Boolean).join(", "),
    agora: {
      horario: cur.time || "", temperatura: cur.temperature_2m, sensacao: cur.apparent_temperature,
      umidade: cur.relative_humidity_2m, vento: cur.wind_speed_10m, condicao: WEATHER_CODES[cur.weather_code] || "",
    },
    hoje: day(0), amanha: day(1),
    fonte: "Open-Meteo",
  };
}

// ── Notícias e assuntos atuais (Google Notícias, RSS) ──────────
const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

function decodeXml(text) {
  return String(text || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    // Uma passada só: cada entidade é decodificada uma vez (sem desescape duplo).
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, ent) => {
      if (ent[0] === "#") {
        const code = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : Number(ent.slice(1));
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
      }
      return XML_ENTITIES[ent.toLowerCase()] ?? m;
    })
    // Texto puro: nenhum < ou > sobra (nem vindo de &lt; / &gt; nem de &#60;).
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseNewsRss(xml, limit = 8) {
  const items = [];
  for (const match of String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = match[1];
    const pick = (tag) => decodeXml((block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)) || [])[1] || "");
    const source = pick("source");
    let title = pick("title");
    // O Google Notícias termina o título com " - Nome do site".
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    if (!title) continue;
    const published = pick("pubDate");
    const date = published ? new Date(published) : null;
    items.push({
      titulo: title.slice(0, 220),
      fonte: source.slice(0, 60),
      publicadoEm: date && !Number.isNaN(date.getTime()) ? date.toISOString() : "",
    });
    if (items.length >= limit) break;
  }
  return items;
}

async function searchNews(query, { timeoutMs = 6000 } = {}) {
  const q = String(query || "").trim().slice(0, 160);
  if (!q) return null;
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:30d`)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
  const res = await fetchWithTimeout(url, { timeoutMs, headers: { Accept: "application/rss+xml, application/xml, text/xml" } });
  if (!res.ok) return null;
  const items = parseNewsRss(await res.text());
  return items.length ? { tipo: "noticias", busca: q, itens: items, fonte: "Google Notícias" } : null;
}

// ── Quando a busca do Gateway é grátis ───────────────────────────
// A Vercel não cobra a busca Parallel no modo "fast" até 31/01/2027.
// A partir de 01/02/2027 ela vai sozinha para o FIM da fila: as camadas
// grátis respondem primeiro e a paga (US$ 0,005/busca) só entra quando
// todas falharem — ou nunca, com WEB_SEARCH_PAID=off na Vercel.
// WEB_SEARCH_FREE_UNTIL (data ISO) ajusta a data se a Vercel mudar.
const DEFAULT_FREE_UNTIL = "2027-02-01T00:00:00Z";
function gatewaySearchIsFree(at = Date.now()) {
  const until = Date.parse(String(process.env.WEB_SEARCH_FREE_UNTIL || "").trim() || DEFAULT_FREE_UNTIL);
  return Number.isFinite(until) ? at < until : at < Date.parse(DEFAULT_FREE_UNTIL);
}
function paidSearchAllowed() {
  return !/^(off|false|0|nao|não)$/i.test(String(process.env.WEB_SEARCH_PAID || "").trim());
}

// ── Pesquisa geral com plano gratuito (Tavily) ──────────────────
// Ativa só com TAVILY_API_KEY na Vercel. Devolve resultados (título, site,
// trecho) e a IA do PulseNote escreve a resposta a partir deles.
function siteName(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
async function searchTavily(query, { timeoutMs = 8000 } = {}) {
  const apiKey = String(process.env.TAVILY_API_KEY || "").trim();
  if (!apiKey) return { ok: false, error: "not_configured" };
  const q = String(query || "").trim().slice(0, 300);
  if (!q) return { ok: false, error: "empty_query" };
  const startedAt = Date.now();
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({ query: q, search_depth: "basic", topic: "general", max_results: 6, include_answer: false, country: "brazil" }),
    });
    if (!res.ok) {
      let message = "";
      try { const body = await res.json(); message = String(body?.detail?.error || body?.error || body?.message || "").replace(/\s+/g, " ").slice(0, 160); } catch { /* sem corpo */ }
      console.warn("tavily_search", { status: res.status, durationMs: Date.now() - startedAt, message });
      return { ok: false, status: res.status, error: res.status === 429 || res.status === 432 || res.status === 433 ? "quota_exceeded" : res.status === 401 ? "invalid_key" : "search_failed", message };
    }
    const body = await res.json();
    const itens = (Array.isArray(body?.results) ? body.results : []).map((item) => ({
      titulo: decodeXml(item?.title).slice(0, 200),
      site: siteName(item?.url),
      trecho: decodeXml(item?.content).slice(0, 600),
      ...(item?.published_date ? { publicadoEm: String(item.published_date).slice(0, 40) } : {}),
    })).filter((item) => item.titulo || item.trecho);
    console.info("tavily_search", { status: res.status, durationMs: Date.now() - startedAt, results: itens.length });
    return itens.length ? { ok: true, result: { tipo: "web", busca: q, itens, fonte: "Tavily" } } : { ok: false, error: "no_results" };
  } catch (error) {
    console.warn("tavily_search", { error: error?.name || "network_error", durationMs: Date.now() - startedAt });
    return { ok: false, status: 504, error: error?.name === "TimeoutError" ? "timeout" : "network_error" };
  }
}

function searchPrompt({ channel, now }) {
  return `Você é o Pulsinho, assistente simpático do PulseNote. Responda em português do Brasil, de forma natural e direta${channel === "whatsapp" ? " (mensagem de WhatsApp: curta, sem markdown de títulos)" : ""}. Use a pesquisa na internet para trazer informação atual e correta sobre qualquer assunto; diga a data/hora de referência quando o dado muda rápido (cotação, placar, clima). Se as fontes divergirem ou não houver resultado confiável, diga isso com franqueza. Hoje é ${now.weekday}, ${now.today}, ${now.time} (Brasília).`;
}

// Busca na web pelo AI Gateway (Parallel): qualquer assunto, resposta pronta.
async function searchWithGateway({ query, question, channel, now, force = false }) {
  if (!force && Date.now() < gatewaySearchPausedUntil) return { ok: false, error: "web_search_paused", skipped: true };
  const found = await fetchGatewayWebAnswer({
    label: "pulsinho_web",
    systemPrompt: `${searchPrompt({ channel, now })} No fim, em uma linha separada, escreva "Fontes:" e o nome de até 3 sites que você usou (só o nome, sem link).`,
    prompt: `Pergunta da pessoa: ${question}\nBusca sugerida: ${query}`,
  });
  if (!found.ok) {
    const pause = found.status === 429 ? Math.max(found.retryAfterMs || 0, 2 * 60 * 1000)
      : [401, 402, 403].includes(found.status) ? 30 * 60 * 1000 : 0;
    if (pause) gatewaySearchPausedUntil = Date.now() + pause;
  }
  return found;
}

// Gemini com Google Search. Devolve { ok, text, sources } ou
// { ok:false, error, detail }. Em 429 pausa por alguns minutos nesta instância.
async function searchWithGemini({ query, question, channel, now, force = false }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { ok: false, error: "web_unavailable" };
  if (!force && Date.now() < geminiSearchPausedUntil) return { ok: false, error: "ai_rate_limited", skipped: true };
  const found = await fetchGeminiGrounded({
    apiKey,
    label: "pulsinho_web",
    systemPrompt: searchPrompt({ channel, now }),
    prompt: `Pergunta da pessoa: ${question}\nBusca sugerida: ${query}`,
  });
  if (!found.ok && found.error === "ai_rate_limited") geminiSearchPausedUntil = Date.now() + GEMINI_COOLDOWN_MS;
  return found;
}

// Camadas que devolvem a RESPOSTA pronta:
//   até 31/01/2027: Gateway (grátis) → Gemini;
//   depois:         Gemini (o Gateway pago fica para o fim, em searchOpenSources).
async function searchWeb(input) {
  const free = gatewaySearchIsFree();
  const viaGateway = free ? await searchWithGateway(input) : null;
  if (viaGateway?.ok && viaGateway.text) return viaGateway;
  const viaGemini = await searchWithGemini(input);
  if (viaGemini?.ok && viaGemini.text) return viaGemini;
  return { ok: false, error: viaGemini?.error || viaGateway?.error || "web_unavailable" };
}

// Camadas que devolvem RESULTADOS (a IA escreve a resposta), nesta ordem:
//   clima (Open-Meteo) → pesquisa geral grátis (Tavily, se configurada) →
//   Gateway pago (só depois de 31/01/2027 e se WEB_SEARCH_PAID não for off;
//   vem como resposta pronta) → notícias (Google Notícias).
async function searchOpenSources({ query, question, channel = "app", now = null }) {
  const found = [];
  const startedAt = Date.now();
  try {
    if (isWeatherQuestion(question) || isWeatherQuestion(query)) {
      const weather = await searchWeather(`${question} ${query}`).catch(() => null);
      if (weather) found.push(weather);
    }
    if (!found.length) {
      const tavily = await searchTavily(query || question).catch(() => null);
      if (tavily?.ok) found.push(tavily.result);
    }
    if (!found.length && now && !gatewaySearchIsFree() && paidSearchAllowed()) {
      const paid = await searchWithGateway({ query, question, channel, now }).catch(() => null);
      if (paid?.ok && paid.text) found.push({ tipo: "resposta_pesquisada", texto: paid.text, fonte: "pesquisa na web" });
    }
    if (!found.length) {
      const news = await searchNews(query || question).catch(() => null);
      if (news) found.push(news);
    }
  } finally {
    console.info("open_web_search", { kinds: found.map((item) => item.tipo), durationMs: Date.now() - startedAt });
  }
  return found;
}

// Pergunta que depende de dado atual do mundo (não do PulseNote). Se a
// IA responder de memória uma pergunta assim, a busca é feita mesmo
// assim — o modelo sabe coisas só até 2024 e às vezes não pede busca.
const LIVE_TOPIC_RE = new RegExp([
  "cotac(?:ao|oes)", "dolar", "euro", "bitcoin", "cripto", "bolsa", "ibovespa", "selic", "inflacao", "ipca",
  "clima", "temperatura", "graus", "chover", "chovendo", "previsao do tempo",
  "jogo", "jogos", "placar", "partida", "campeonato", "brasileirao", "libertadores", "copa do", "escalacao", "rodada", "tabela do",
  "noticias?", "aconteceu", "ultimas",
  "preco", "precos", "quanto custa", "quanto ta", "quanto esta", "valor d[oa]",
  "horario", "que horas (?:abre|fecha|comeca|termina)", "abre", "fecha", "funcionamento", "aberto", "aberta",
  "greve", "transito", "show", "evento", "lancamento", "estreia", "ingresso",
  "quem (?:e|eh|ganhou|venceu|foi eleito) (?:o |a )?(?:atual|presidente|tecnico|treinador|prefeito|governador|ministro|ceo|campeao|dono)",
  "quem ganhou", "quem venceu", "resultado d[oa]", "lei ", "regra nova", "20(?:2[5-9])",
].map((part) => `\\b${part}\\b`).join("|"));
const PERSONAL_RE = /\b(gastei|gasto|gastos|paguei|recebi|lancei|lanca|minhas?|meus?|tenho|preciso|tarefas?|notas?|lembretes?|saldo|orcamentos?|habitos?|faturas?|contas? a pagar|despesas?|receitas? (?:do|deste) mes|agenda|compromissos?|pulsenote|lista de compras|checklist)\b/;
function needsLiveInfo(text) {
  const t = plain(text);
  return LIVE_TOPIC_RE.test(t) && !PERSONAL_RE.test(t);
}

// Teste do painel de administração: roda cada camada com uma pergunta
// fixa (sem dado de ninguém), ignorando as pausas, e devolve o estado de
// cada uma — inclusive o motivo exato de uma recusa do Google.
async function checkSearchProviders({ now }) {
  const question = "Qual a previsão do tempo para Belo Horizonte hoje?";
  const query = "previsão do tempo Belo Horizonte hoje";
  const timed = async (fn) => { const t = Date.now(); const r = await fn().catch((e) => ({ ok: false, error: e?.name || "error" })); return { r, ms: Date.now() - t }; };
  const free = gatewaySearchIsFree();
  const freeUntil = String(process.env.WEB_SEARCH_FREE_UNTIL || "").trim() || DEFAULT_FREE_UNTIL;
  const [gw, gm, tv, nw] = await Promise.all([
    timed(() => searchWithGateway({ query, question, channel: "app", now, force: true })),
    process.env.GEMINI_API_KEY ? timed(() => searchWithGemini({ query, question, channel: "app", now, force: true })) : null,
    process.env.TAVILY_API_KEY ? timed(() => searchTavily(query)) : null,
    timed(async () => { const n = await searchNews(query); return n ? { ok: true } : { ok: false, error: "no_results" }; }),
  ]);
  const row = (id, label, role, configured, t, extra = {}) => ({
    id, label, role, configured,
    ok: Boolean(t?.r?.ok), durationMs: t ? t.ms : null,
    status: t?.r?.status || (t?.r?.ok ? 200 : null), error: t?.r?.ok ? "" : String(t?.r?.error || (configured ? "" : "not_configured")).slice(0, 60),
    reason: String(t?.r?.detail?.reason || t?.r?.errorType || "").slice(0, 60),
    quota: String(t?.r?.detail?.quota || "").slice(0, 120),
    message: String(t?.r?.detail?.message || t?.r?.errorMessage || t?.r?.message || "").slice(0, 200),
    model: String(t?.r?.model || "").slice(0, 60),
    ...extra,
  });
  return {
    checkedAt: new Date().toISOString(),
    gatewayFree: free, freeUntil, paidAllowed: paidSearchAllowed(),
    providers: [
      row("gateway", "Vercel AI Gateway (Parallel)", free ? "principal · grátis" : (paidSearchAllowed() ? "última opção · paga" : "desligada (WEB_SEARCH_PAID=off)"), true, gw),
      row("gemini", "Google Search (Gemini)", free ? "reserva 1" : "principal · grátis", Boolean(process.env.GEMINI_API_KEY), gm),
      row("tavily", "Tavily", "reserva · grátis até a franquia", Boolean(process.env.TAVILY_API_KEY), tv),
      row("news", "Google Notícias", "última reserva · grátis", true, nw),
    ],
  };
}

function _resetForTests() { geminiSearchPausedUntil = 0; gatewaySearchPausedUntil = 0; }

module.exports = {
  searchWeb, searchWithGateway, searchWithGemini, searchOpenSources, searchWeather, searchNews, searchTavily,
  checkSearchProviders, gatewaySearchIsFree, paidSearchAllowed,
  needsLiveInfo, isWeatherQuestion, weatherPlace, parseNewsRss, _resetForTests,
};
