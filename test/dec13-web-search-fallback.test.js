"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const web = require("../api/_lib/webSearch");
const { converse } = require("../api/_lib/pulsinhoBrain");

const now = { today: "2026-12-13", weekday: "domingo", time: "18:52", hour: 18 };
const categories = [{ id: "alimentacao", type: "despesa", label: "Alimentação" }];

test("clima: reconhece a pergunta e acha a cidade (inclusive 'bh')", () => {
  assert.ok(web.isWeatherQuestion("quantos graus está fazendo em belo horizonte hoje pulse ?"));
  assert.ok(web.isWeatherQuestion("vai chover amanhã em sp?"));
  assert.ok(!web.isWeatherQuestion("quando o cruzeiro joga pulse ?"));
  assert.ok(!web.isWeatherQuestion("como está a greve dos ônibus em bh pulse ?"));
  assert.equal(web.weatherPlace("quantos graus está fazendo em belo horizonte hoje pulse ?"), "belo horizonte");
  assert.equal(web.weatherPlace("vai chover amanhã em bh?"), "Belo Horizonte");
  assert.equal(web.weatherPlace("temperatura em Juiz de Fora agora"), "juiz de fora");
  assert.equal(web.weatherPlace("previsão do tempo pra São Paulo amanhã pulse"), "são paulo");
  assert.equal(web.weatherPlace("qual a temperatura de Curitiba"), "curitiba");
});

test("Google Notícias: lê o RSS (título sem o ' - site', fonte e data)", () => {
  const xml = `<rss><channel><item><title>Cruzeiro enfrenta o Atlético no domingo - ge</title><link>https://x</link><pubDate>Sat, 12 Dec 2026 20:00:00 GMT</pubDate><source url="https://ge.globo.com">ge</source></item>
  <item><title><![CDATA[Greve de ônibus em BH: veja linhas &amp; horários - O Tempo]]></title><pubDate>Sun, 13 Dec 2026 10:00:00 GMT</pubDate><source url="https://otempo.com.br">O Tempo</source></item></channel></rss>`;
  const items = web.parseNewsRss(xml);
  assert.deepEqual(items.map((i) => i.titulo), ["Cruzeiro enfrenta o Atlético no domingo", "Greve de ônibus em BH: veja linhas & horários"]);
  assert.deepEqual(items.map((i) => i.fonte), ["ge", "O Tempo"]);
  assert.equal(items[1].publicadoEm, "2026-12-13T10:00:00.000Z");
});

test("clima pelo Open-Meteo: prefere a cidade do Brasil e traz agora/hoje/amanhã", async () => {
  const calls = [];
  const original = global.fetch;
  global.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes("geocoding-api")) return { ok: true, json: async () => ({ results: [{ name: "Belo Horizonte", country: "Estados Unidos", country_code: "US", latitude: 1, longitude: 2 }, { name: "Belo Horizonte", admin1: "Minas Gerais", country: "Brasil", country_code: "BR", latitude: -19.92, longitude: -43.94 }] }) };
    return { ok: true, json: async () => ({ current: { time: "2026-12-13T18:45", temperature_2m: 24.3, apparent_temperature: 25.1, relative_humidity_2m: 70, weather_code: 3, wind_speed_10m: 9 }, daily: { time: ["2026-12-13", "2026-12-14"], temperature_2m_max: [28, 27], temperature_2m_min: [18, 17], precipitation_probability_max: [60, 80], weather_code: [80, 63] } }) };
  };
  try {
    const result = await web.searchWeather("quantos graus está fazendo em belo horizonte hoje?");
    assert.equal(result.local, "Belo Horizonte, Minas Gerais, Brasil");
    assert.equal(result.agora.temperatura, 24.3);
    assert.equal(result.agora.condicao, "nublado");
    assert.equal(result.hoje.chanceDeChuva, 60);
    assert.equal(result.amanha.condicao, "chuva");
    assert.match(calls[1], /latitude=-19\.92&longitude=-43\.94/);
    assert.doesNotMatch(calls.join(" "), /douglas|@/i, "só a cidade sai daqui");
  } finally {
    global.fetch = original;
  }
});

test("Gemini com cota esgotada (429): pausa a busca nesta instância", async () => {
  web._resetForTests();
  const original = global.fetch;
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-key";
  let hits = 0;
  global.fetch = async () => { hits += 1; return { ok: false, status: 429, json: async () => ({ error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for project 123456789", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } }) }; };
  try {
    const first = await web.searchWithGemini({ query: "clima bh", question: "clima bh?", channel: "whatsapp", now });
    const second = await web.searchWithGemini({ query: "clima bh", question: "clima bh?", channel: "whatsapp", now });
    assert.equal(first.error, "ai_rate_limited");
    assert.equal(second.skipped, true);
    assert.equal(hits, 1, "não insiste no Gemini logo depois do 429");
  } finally {
    global.fetch = original;
    if (key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = key;
    web._resetForTests();
  }
});

test("busca do Gemini falhou: a IA responde com os resultados abertos e cita as fontes", async () => {
  const messages = [];
  const result = await converse({
    message: "quando o cruzeiro joga pulse ?", categories, now,
    callModel: async ({ message }) => {
      messages.push(message);
      return messages.length === 1
        ? { ok: true, parsed: { reply: "", lookups: [{ type: "web", query: "próximo jogo do Cruzeiro" }] } }
        : { ok: true, provider: "openai", parsed: { reply: "O próximo jogo do Cruzeiro é domingo contra o Atlético (segundo o ge, notícia de 12/12)." } };
    },
    webSearch: async () => ({ ok: false, error: "ai_rate_limited" }),
    openSearch: async ({ query }) => [{ tipo: "noticias", busca: query, fonte: "Google Notícias", itens: [{ titulo: "Cruzeiro enfrenta o Atlético no domingo", fonte: "ge", publicadoEm: "2026-12-12T20:00:00.000Z" }] }],
  });
  assert.equal(result.source, "web");
  assert.equal(result.provider, "open-web");
  assert.match(messages[1], /RESULTADOS DA PESQUISA NA INTERNET/);
  assert.match(messages[1], /Cruzeiro enfrenta o Atlético/);
  assert.match(result.reply, /próximo jogo do Cruzeiro/);
  assert.match(result.reply, /\n\nFontes: ge$/);
  assert.doesNotMatch(result.reply, /não respondeu/);
});

test("sem nenhuma fonte: a IA responde com o que sabe em vez da mensagem seca", async () => {
  const messages = [];
  const result = await converse({
    message: "quantos graus está fazendo em belo horizonte hoje pulse ?", categories, now,
    callModel: async ({ message }) => {
      messages.push(message);
      return messages.length === 1
        ? { ok: true, parsed: { reply: "", lookups: [{ type: "web", query: "temperatura Belo Horizonte hoje" }] } }
        : { ok: true, parsed: { reply: "Não consegui consultar o clima agora. Em dezembro BH costuma ficar entre 18 °C e 28 °C, com pancadas à tarde." } };
    },
    webSearch: async () => ({ ok: false }),
    openSearch: async () => [],
  });
  assert.match(messages[1], /A PESQUISA NA INTERNET NÃO ESTÁ DISPONÍVEL AGORA/);
  assert.match(result.reply, /Em dezembro BH costuma/);
  assert.doesNotMatch(result.reply, /Fontes:/);
});

test("gateway: modelo fora do plano gratuito vai para o fim da fila por 30 min", async () => {
  const gw = require("../api/_lib/aiGatewayFetch");
  gw._rateLimitedUntil.clear();
  const env = { ...process.env };
  process.env.AI_GATEWAY_API_KEY = "k";
  process.env.AI_GATEWAY_OPENAI_MODEL = "openai/gpt-5-mini";
  process.env.AI_GATEWAY_ANTHROPIC_MODEL = "anthropic/claude-haiku-5.5";
  const original = global.fetch;
  const asked = [];
  global.fetch = async (_url, init) => {
    const model = JSON.parse(init.body).model;
    asked.push(model);
    if (model.startsWith("anthropic/")) return { ok: false, status: 403, headers: { get: () => null }, text: async () => JSON.stringify({ error: { type: "no_providers_available", message: "Free tier users do not have access to this model." } }) };
    return { ok: true, status: 200, json: async () => ({ model, choices: [{ message: { content: "{\"reply\":\"oi\"}" } }] }) };
  };
  try {
    const first = await gw.fetchGatewayJson({ systemPrompt: "s", userPrompt: "oi", label: "t" });
    const second = await gw.fetchGatewayJson({ systemPrompt: "s", userPrompt: "oi", label: "t" });
    assert.ok(first.ok && second.ok);
    assert.deepEqual(asked, ["anthropic/claude-haiku-5.5", "openai/gpt-5-mini", "openai/gpt-5-mini"]);
  } finally {
    global.fetch = original;
    for (const k of ["AI_GATEWAY_API_KEY", "AI_GATEWAY_OPENAI_MODEL", "AI_GATEWAY_ANTHROPIC_MODEL"]) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
    gw._rateLimitedUntil.clear();
  }
});

test("prompt: pesquisa qualquer assunto que possa ter mudado, não só o app", () => {
  const { buildSystemPrompt } = require("../api/_lib/pulsinhoBrain");
  for (const channel of ["whatsapp", "app"]) {
    const prompt = buildSystemPrompt({ name: "Ana", now, channel, context: {}, categories: [], webAvailable: true });
    assert.match(prompt, /QUALQUER assunto, não só o PulseNote/);
    assert.match(prompt, /Na dúvida, pesquise\./);
    assert.match(prompt, /Nunca diga que não tem acesso à internet/);
    assert.match(prompt, /"lookups": \[\{"type":"web"/);
  }
});

test("notícias: títulos viram texto puro, sem nenhuma tag sobrando", () => {
  const xml = `<rss><channel>
    <item><title>Placar &lt;&lt;script&gt;script&gt;alert(1)&lt;/script&gt; final - ge</title><source url="https://ge.globo.com">ge</source></item>
    <item><title><![CDATA[Greve <b>de ônibus</b> &#60;img src=x&#x3E; em BH &amp; região]]></title><source>O Tempo</source></item>
    <item><title>Código &amp;lt;b&amp;gt; explicado</title><source>Blog</source></item>
  </channel></rss>`;
  const items = web.parseNewsRss(xml);
  assert.equal(items.length, 3);
  for (const item of items) assert.doesNotMatch(item.titulo, /[<>]/);
  assert.match(items[0].titulo, /^Placar .*final$/);
  assert.equal(items[1].titulo, "Greve de ônibus img src=x em BH & região");
  // Cada entidade é decodificada uma vez só: &amp;lt; vira o texto "&lt;", não "<".
  assert.equal(items[2].titulo, "Código &lt;b&gt; explicado");
});

function withGatewayEnv(fn) {
  return async () => {
    const gw = require("../api/_lib/aiGatewayFetch");
    gw._rateLimitedUntil.clear();
    web._resetForTests();
    const keys = ["AI_GATEWAY_API_KEY", "AI_GATEWAY_OPENAI_MODEL", "AI_GATEWAY_ANTHROPIC_MODEL", "AI_GATEWAY_MODEL", "AI_GATEWAY_MODELS", "GEMINI_API_KEY"];
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    process.env.AI_GATEWAY_API_KEY = "k";
    process.env.AI_GATEWAY_OPENAI_MODEL = "openai/gpt-5-mini";
    process.env.AI_GATEWAY_ANTHROPIC_MODEL = "anthropic/claude-haiku-5.5";
    const original = global.fetch;
    try { await fn(); } finally {
      global.fetch = original;
      for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
      gw._rateLimitedUntil.clear();
      web._resetForTests();
    }
  };
}

test("busca completa: qualquer assunto vai ao AI Gateway com a busca Parallel gratuita", withGatewayEnv(async () => {
  const bodies = [];
  global.fetch = async (url, init) => {
    assert.equal(url, "https://ai-gateway.vercel.sh/v1/chat/completions");
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ model: "openai/gpt-5-mini", choices: [{ finish_reason: "stop", message: { content: "A loja abre às 9h aos domingos.\nFontes: site da loja, Google Maps" } }] }) };
  };
  const found = await web.searchWeb({ query: "horário loja centro bh domingo", question: "que horas abre a loja X no domingo?", channel: "whatsapp", now });
  assert.equal(found.ok, true);
  assert.match(found.text, /abre às 9h/);
  assert.equal(bodies.length, 1);
  const body = bodies[0];
  assert.equal(body.model, "openai/gpt-5-mini", "começa pelo GPT (o Claude está fora do plano gratuito)");
  assert.deepEqual(body.tools, [{ type: "vercel:parallel_search", config: { mode: "fast", max_results: 8, location: "br" } }]);
  assert.equal(body.tool_choice, "required");
  assert.match(body.messages[1].content, /que horas abre a loja X no domingo\?/);
  // Só a pergunta vai para a busca: nada do contexto pessoal.
  assert.doesNotMatch(JSON.stringify(body), /saldo|lançamento|apelido/i);
}));

test("busca completa recusada (403): pausa e o Gemini assume na hora", withGatewayEnv(async () => {
  process.env.GEMINI_API_KEY = "g";
  const hosts = [];
  global.fetch = async (url) => {
    hosts.push(new URL(url).host);
    if (String(url).includes("ai-gateway")) return { ok: false, status: 403, headers: { get: () => null }, text: async () => JSON.stringify({ error: { type: "forbidden", message: "Free tier users do not have access to this tool." } }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "Resposta do Google." }] }, groundingMetadata: { groundingChunks: [{ web: { title: "g1.globo.com", uri: "https://g1.globo.com" } }] } }] }) };
  };
  const first = await web.searchWeb({ query: "q", question: "q?", channel: "app", now });
  assert.equal(first.ok, true);
  assert.match(first.text, /Resposta do Google/);
  const second = await web.searchWeb({ query: "q", question: "q?", channel: "app", now });
  assert.equal(second.ok, true);
  assert.equal(hosts.filter((h) => h.includes("ai-gateway")).length, 1, "não insiste no Gateway recusado");
  assert.equal(require("../api/_lib/aiGatewayFetch")._rateLimitedUntil.size, 0, "a recusa da busca não tira o GPT da conversa normal");
}));

test("busca completa responde: o Pulsinho entrega a resposta sem duplicar as fontes", async () => {
  const result = await converse({
    message: "qual o preço da gasolina hoje em bh?", channel: "whatsapp", categories, now,
    callModel: async () => ({ ok: true, parsed: { reply: "", lookups: [{ type: "web", query: "preço gasolina bh hoje" }] } }),
    webSearch: async () => ({ ok: true, provider: "web-search", text: "Em média R$ 6,19 o litro hoje.\nFontes: ANP, O Tempo", sources: [] }),
    openSearch: async () => { throw new Error("não deveria usar a reserva"); },
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, "web-search");
  assert.equal((result.reply.match(/Fontes:/g) || []).length, 1);
});

test("pergunta de dado atual: pesquisa mesmo se a IA respondeu de memória", async () => {
  let searched = null;
  const result = await converse({
    message: "que horas abre o Mercado Central de BH hoje?", channel: "whatsapp", categories, now,
    callModel: async () => ({ ok: true, parsed: { reply: "Abre às 7h.", actions: [], lookups: [] } }),
    webSearch: async (input) => { searched = input; return { ok: true, provider: "web-search", text: "Hoje (domingo) abre das 7h às 13h.\nFontes: mercadocentral.com.br" }; },
  });
  assert.equal(searched?.query, "que horas abre o Mercado Central de BH hoje?");
  assert.match(result.reply, /domingo\) abre das 7h às 13h/);
});

test("perguntas sobre os próprios dados ou conhecimento estável não forçam pesquisa", async () => {
  for (const message of ["quanto gastei hoje?", "o que é fotossíntese?", "minhas tarefas de hoje"]) {
    let searched = false;
    const result = await converse({
      message, channel: "app", categories, now,
      callModel: async () => ({ ok: true, parsed: { reply: "Resposta direta.", actions: [], lookups: [] } }),
      webSearch: async () => { searched = true; return { ok: true, text: "x" }; },
    });
    assert.equal(searched, false, message);
    assert.equal(result.reply, "Resposta direta.");
  }
  assert.ok(web.needsLiveInfo("quanto está o dólar agora?"));
  assert.ok(web.needsLiveInfo("quem é o atual técnico do flamengo?"));
  assert.ok(web.needsLiveInfo("vai ter greve de ônibus amanhã em bh?"));
  assert.ok(!web.needsLiveInfo("qual meu saldo?"));
});

test("pedido de ação com assunto atual não é trocado por pesquisa", async () => {
  let searched = false;
  await converse({
    message: "me lembra do jogo do cruzeiro amanhã às 16h", channel: "app", categories, now,
    callModel: async () => ({ ok: true, parsed: { reply: "Lembrete criado!", actions: [{ type: "create_task", title: "Jogo do Cruzeiro", date: "2026-12-14", time: "16:00" }], lookups: [] } }),
    webSearch: async () => { searched = true; return { ok: true, text: "x" }; },
  });
  assert.equal(searched, false);
});
