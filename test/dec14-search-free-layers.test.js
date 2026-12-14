"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const web = require("../api/_lib/webSearch");
const gw = require("../api/_lib/aiGatewayFetch");
const { converse } = require("../api/_lib/pulsinhoBrain");

const now = { today: "2026-12-14", weekday: "segunda-feira", time: "10:00", hour: 10 };
const categories = [{ id: "alimentacao", type: "despesa", label: "Alimentação" }];
const KEYS = ["AI_GATEWAY_API_KEY", "AI_GATEWAY_OPENAI_MODEL", "AI_GATEWAY_ANTHROPIC_MODEL", "AI_GATEWAY_MODEL", "AI_GATEWAY_MODELS",
  "GEMINI_API_KEY", "GEMINI_SEARCH_MODEL", "TAVILY_API_KEY", "WEB_SEARCH_FREE_UNTIL", "WEB_SEARCH_PAID"];

function scenario(env, fn) {
  return async () => {
    const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, { AI_GATEWAY_API_KEY: "k", AI_GATEWAY_OPENAI_MODEL: "openai/gpt-5-mini" }, env);
    const original = global.fetch;
    gw._rateLimitedUntil.clear();
    web._resetForTests();
    try { await fn(); } finally {
      global.fetch = original;
      for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
      gw._rateLimitedUntil.clear();
      web._resetForTests();
    }
  };
}

const gatewayOk = { ok: true, status: 200, json: async () => ({ model: "openai/gpt-5-mini", choices: [{ message: { content: "Resposta da web.\nFontes: site" } }] }) };
const geminiOk = { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "Resposta do Google." }] } }] }) };
const gemini429 = { ok: false, status: 429, json: async () => ({ error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } }) };
const tavilyOk = { ok: true, status: 200, json: async () => ({ results: [
  { title: "Mercado Central &amp; horários", url: "https://www.mercadocentral.com.br/horario", content: "Domingo: 7h às 13h.", published_date: "2026-12-01" },
] }) };
const host = (url) => new URL(url).host;

test("a busca do Gateway é grátis até 31/01/2027 e deixa de ser em 01/02/2027", scenario({}, async () => {
  assert.equal(web.gatewaySearchIsFree(Date.parse("2027-01-31T23:59:59Z")), true);
  assert.equal(web.gatewaySearchIsFree(Date.parse("2027-02-01T00:00:00Z")), false);
  process.env.WEB_SEARCH_FREE_UNTIL = "2027-06-01T00:00:00Z";
  assert.equal(web.gatewaySearchIsFree(Date.parse("2027-03-01T00:00:00Z")), true, "data ajustável pela Vercel");
}));

test("enquanto é grátis: o Gateway responde primeiro", scenario({ GEMINI_API_KEY: "g" }, async () => {
  const hosts = [];
  global.fetch = async (url) => { hosts.push(host(url)); return gatewayOk; };
  const found = await web.searchWeb({ query: "q", question: "q?", channel: "app", now });
  assert.equal(found.text, "Resposta da web.\nFontes: site");
  assert.deepEqual(hosts, ["ai-gateway.vercel.sh"]);
}));

test("depois da data: o Gemini (grátis) vem primeiro e o Gateway pago não é chamado nessa camada", scenario({ GEMINI_API_KEY: "g", WEB_SEARCH_FREE_UNTIL: "2020-01-01T00:00:00Z" }, async () => {
  const hosts = [];
  global.fetch = async (url) => { hosts.push(host(url)); return String(url).includes("generativelanguage") ? geminiOk : gatewayOk; };
  const found = await web.searchWeb({ query: "q", question: "q?", channel: "app", now });
  assert.equal(found.text, "Resposta do Google.");
  assert.deepEqual(hosts, ["generativelanguage.googleapis.com"]);
}));

test("Gemini recusado devolve o motivo exato da cota", scenario({ GEMINI_API_KEY: "g", GEMINI_SEARCH_MODEL: "gemini-teste" }, async () => {
  let asked = "";
  global.fetch = async (url) => { asked = String(url); return gemini429; };
  const found = await web.searchWithGemini({ query: "q", question: "q?", channel: "app", now });
  assert.match(asked, /models\/gemini-teste:generateContent/, "GEMINI_SEARCH_MODEL troca o modelo da pesquisa");
  assert.equal(found.status, 429);
  assert.equal(found.detail.quota, "GenerateRequestsPerDayPerProjectPerModel-FreeTier");
}));

test("Tavily: pedido certo e resultados limpos", scenario({ TAVILY_API_KEY: "tvly-x" }, async () => {
  let req = null;
  global.fetch = async (url, init) => { req = { url, init }; return tavilyOk; };
  const found = await web.searchTavily("horário mercado central bh domingo");
  assert.equal(req.url, "https://api.tavily.com/search");
  assert.equal(req.init.headers.Authorization, "Bearer tvly-x");
  const body = JSON.parse(req.init.body);
  assert.equal(body.query, "horário mercado central bh domingo");
  assert.equal(body.search_depth, "basic");
  assert.equal(body.country, "brazil");
  assert.deepEqual(found.result.itens, [{ titulo: "Mercado Central & horários", site: "mercadocentral.com.br", trecho: "Domingo: 7h às 13h.", publicadoEm: "2026-12-01" }]);
}));

test("sem TAVILY_API_KEY o Tavily nem é chamado", scenario({}, async () => {
  let calls = 0;
  global.fetch = async () => { calls += 1; return tavilyOk; };
  const found = await web.searchTavily("x");
  assert.equal(found.error, "not_configured");
  assert.equal(calls, 0);
}));

test("depois da data: Tavily vem antes da busca paga", scenario({ TAVILY_API_KEY: "t", WEB_SEARCH_FREE_UNTIL: "2020-01-01T00:00:00Z" }, async () => {
  const hosts = [];
  global.fetch = async (url) => { hosts.push(host(url)); return String(url).includes("tavily") ? tavilyOk : gatewayOk; };
  const results = await web.searchOpenSources({ query: "mercado central horário", question: "que horas abre o mercado central?", channel: "app", now });
  assert.equal(results[0].tipo, "web");
  assert.deepEqual(hosts, ["api.tavily.com"], "não gastou com a busca paga");
}));

test("depois da data: sem Tavily, a busca paga entra como última opção e responde", scenario({ WEB_SEARCH_FREE_UNTIL: "2020-01-01T00:00:00Z" }, async () => {
  const hosts = [];
  global.fetch = async (url) => { hosts.push(host(url)); return gatewayOk; };
  const results = await web.searchOpenSources({ query: "q", question: "que horas abre a loja?", channel: "app", now });
  assert.deepEqual(results, [{ tipo: "resposta_pesquisada", texto: "Resposta da web.\nFontes: site", fonte: "pesquisa na web" }]);
  assert.deepEqual(hosts, ["ai-gateway.vercel.sh"]);
}));

test("WEB_SEARCH_PAID=off: nunca usa a busca paga, vai direto às notícias", scenario({ WEB_SEARCH_FREE_UNTIL: "2020-01-01T00:00:00Z", WEB_SEARCH_PAID: "off" }, async () => {
  const hosts = [];
  global.fetch = async (url) => { hosts.push(host(url)); return { ok: true, status: 200, text: async () => "<rss><channel><item><title>Notícia - ge</title><source>ge</source></item></channel></rss>" }; };
  const results = await web.searchOpenSources({ query: "q", question: "q?", channel: "app", now });
  assert.equal(results[0].tipo, "noticias");
  assert.ok(!hosts.includes("ai-gateway.vercel.sh"));
}));

test("o Pulsinho entrega a resposta da busca paga sem gastar outra chamada", async () => {
  let calls = 0;
  const result = await converse({
    message: "que horas abre a loja X?", channel: "whatsapp", categories, now,
    callModel: async () => { calls += 1; return { ok: true, parsed: { reply: "", lookups: [{ type: "web", query: "loja X horário" }] } }; },
    webSearch: async () => ({ ok: false }),
    openSearch: async () => [{ tipo: "resposta_pesquisada", texto: "Abre às 9h.\nFontes: loja", fonte: "pesquisa na web" }],
  });
  assert.equal(result.reply, "Abre às 9h.\nFontes: loja");
  assert.equal(calls, 1);
});

test("resultados do Tavily viram resposta com os sites como fonte", async () => {
  const result = await converse({
    message: "que horas abre o mercado central?", channel: "app", categories, now,
    callModel: async ({ message }) => (message.includes("RESULTADOS DA PESQUISA")
      ? { ok: true, parsed: { reply: "Domingo abre das 7h às 13h." } }
      : { ok: true, parsed: { reply: "", lookups: [{ type: "web", query: "mercado central horário" }] } }),
    webSearch: async () => ({ ok: false }),
    openSearch: async () => [{ tipo: "web", busca: "x", fonte: "Tavily", itens: [{ titulo: "Horários", site: "mercadocentral.com.br", trecho: "Domingo 7h–13h" }] }],
  });
  assert.equal(result.reply, "Domingo abre das 7h às 13h.\n\nFontes: mercadocentral.com.br");
});

test("teste do painel: mostra cada busca, o papel dela e o motivo da recusa do Google", scenario({ GEMINI_API_KEY: "g" }, async () => {
  global.fetch = async (url) => {
    if (String(url).includes("generativelanguage")) return gemini429;
    if (String(url).includes("news.google")) return { ok: true, status: 200, text: async () => "<rss><channel><item><title>x - y</title><source>y</source></item></channel></rss>" };
    return gatewayOk;
  };
  const check = await web.checkSearchProviders({ now });
  assert.equal(check.gatewayFree, true);
  const byId = Object.fromEntries(check.providers.map((p) => [p.id, p]));
  assert.equal(byId.gateway.ok, true);
  assert.equal(byId.gateway.role, "principal · grátis");
  assert.equal(byId.gemini.ok, false);
  assert.equal(byId.gemini.status, 429);
  assert.equal(byId.gemini.reason, "RESOURCE_EXHAUSTED");
  assert.equal(byId.gemini.quota, "GenerateRequestsPerDayPerProjectPerModel-FreeTier");
  assert.equal(byId.tavily.configured, false);
  assert.equal(byId.tavily.error, "not_configured");
  assert.equal(byId.news.ok, true);
  // A pausa do Gemini não impede o próximo teste do painel.
  const again = await web.checkSearchProviders({ now });
  assert.equal(again.providers.find((p) => p.id === "gemini").status, 429);
}));
