// Leitura de comprovante (foto/PDF): folga de resposta, reserva pelo
// GPT/Claude quando o Gemini falha, valores/datas em formato brasileiro e
// fotos compridas que não perdem a legibilidade.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ai = require("../api/_lib/parseTransactionAI");
const { toAmount, toIsoDate, finishEntry } = ai._test;
const { appSource } = require("./helpers/app-source");

const categories = [
  { id: "mercado", type: "despesa", label: "Mercado" },
  { id: "contas", type: "despesa", label: "Contas" },
  { id: "outros", type: "despesa", label: "Outros" },
  { id: "outros_receita", type: "receita", label: "Outros" },
];

async function withFetch(handler, run, env = {}) {
  const saved = { fetch: global.fetch };
  const keys = ["GEMINI_API_KEY", "AI_GATEWAY_API_KEY", "AI_GATEWAY_OPENAI_MODEL", "AI_GATEWAY_ANTHROPIC_MODEL", "AI_GATEWAY_MODEL", "AI_GATEWAY_MODELS", ...Object.keys(env)];
  for (const key of keys) saved[key] = process.env[key];
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, { GEMINI_API_KEY: "test-key", ...env });
  const calls = [];
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url: String(url), body });
    return handler(String(url), body);
  };
  try {
    return await run(calls);
  } finally {
    global.fetch = saved.fetch;
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

const geminiOk = (reply) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) });
const gatewayOk = (reply) => ({ ok: true, status: 200, json: async () => ({ model: "anthropic/test", choices: [{ message: { content: JSON.stringify(reply) } }] }) });
const failure = (status) => ({ ok: false, status, headers: { get: () => null }, json: async () => ({}), text: async () => "" });

test("foto: Gemini recebe folga de resposta e raciocínio baixo (cupom grande não volta cortado)", async () => {
  await withFetch(
    () => geminiOk({ type: "despesa", amount: 143.9, categoryId: "mercado", description: "Supermercado", date: "2026-12-10", documentKind: "cupom", paymentStatus: "pago" }),
    async (calls) => {
      const result = await ai.parseTransactionImage({ imageBase64: "aW1n", mimeType: "image/jpeg", categories, today: "2026-12-11" });
      assert.equal(result.ok, true);
      assert.equal(result.entry.amount, 143.9);
      const config = calls[0].body.generationConfig;
      assert.ok(config.maxOutputTokens >= 1024, "200 tokens cortava a resposta");
      assert.equal(config.thinkingConfig.thinkingLevel, "low");
      assert.equal(calls.length, 1);
    },
  );
});

test("foto: Gemini fora do ar → GPT/Claude pelo gateway lê a mesma imagem", async () => {
  await withFetch(
    (url) => (url.includes("generativelanguage") ? failure(503) : gatewayOk({ type: "despesa", amount: "1.234,56", categoryId: "mercado", description: "Atacadão", date: "09/12/2026", documentKind: "nota_fiscal", paymentStatus: "pago", paymentMethod: "cartao_credito" })),
    async (calls) => {
      const result = await ai.parseTransactionImage({ imageBase64: "aW1n", mimeType: "image/jpeg", categories, today: "2026-12-11" });
      assert.equal(result.ok, true);
      assert.deepEqual(result.entry, { type: "despesa", amount: 1234.56, categoryId: "mercado", description: "Atacadão", date: "2026-12-09" });
      assert.equal(result.mediaAssessment.paymentMethod, "Cartão de crédito");
      const gateway = calls.find((call) => call.url.includes("ai-gateway"));
      assert.ok(gateway, "o gateway foi chamado");
      const parts = gateway.body.messages.at(-1).content;
      assert.equal(parts[1].type, "image_url");
      assert.match(parts[1].image_url.url, /^data:image\/jpeg;base64,aW1n$/);
    },
    { AI_GATEWAY_API_KEY: "gw", AI_GATEWAY_ANTHROPIC_MODEL: "anthropic/test" },
  );
});

test("PDF: reserva pelo gateway manda o arquivo como anexo", async () => {
  await withFetch(
    (url) => (url.includes("generativelanguage") ? geminiOk({ type: "despesa", amount: 0, categoryId: "contas", description: "", date: "2026-12-11", documentKind: "outro", paymentStatus: "desconhecido" })
      : gatewayOk({ type: "despesa", amount: 89.9, categoryId: "contas", description: "Conta de luz", date: "2026-12-11", documentKind: "boleto", paymentStatus: "pendente", dueDate: "20/12/2026" })),
    async (calls) => {
      const result = await ai.parseTransactionImage({ imageBase64: "cGRm", mimeType: "application/pdf", categories, today: "2026-12-11" });
      assert.equal(result.ok, true, "Gemini sem valor legível → tenta o gateway");
      assert.equal(result.entry.amount, 89.9);
      assert.equal(result.mediaAssessment.dueDate, "2026-12-20");
      const part = calls.find((call) => call.url.includes("ai-gateway")).body.messages.at(-1).content[1];
      assert.deepEqual(part, { type: "file", file: { data: "cGRm", media_type: "application/pdf", filename: "comprovante.pdf" } });
    },
    { AI_GATEWAY_API_KEY: "gw", AI_GATEWAY_ANTHROPIC_MODEL: "anthropic/test" },
  );
});

test("sem gateway configurado, a falha do Gemini chega ao app como antes", async () => {
  await withFetch(() => failure(429), async () => {
    const result = await ai.parseTransactionImage({ imageBase64: "aW1n", mimeType: "image/jpeg", categories, today: "2026-12-11" });
    assert.equal(result.ok, false);
    assert.equal(result.error, "ai_rate_limited");
  });
});

test("valores e datas em formato brasileiro", () => {
  assert.equal(toAmount("R$ 1.234,56"), 1234.56);
  assert.equal(toAmount("89,90"), 89.9);
  assert.equal(toAmount("1,234.56"), 1234.56);
  assert.equal(toAmount("1.500"), 1500);
  assert.equal(toAmount(32.5), 32.5);
  assert.equal(toIsoDate("09/12/2026"), "2026-12-09");
  assert.equal(toIsoDate("9/1/26"), "2026-01-09");
  assert.equal(toIsoDate("2026-12-09"), "2026-12-09");
  assert.equal(toIsoDate("ontem"), "");
});

test("comprovante não fica com data no futuro (ano/mês lido trocado)", () => {
  const result = finishEntry({ type: "despesa", amount: 20, categoryId: "mercado", description: "Padaria", date: "2027-12-01" }, { categories, todayIso: "2026-12-11", sourceText: "", mediaMode: true });
  assert.equal(result.entry.date, "2026-12-11");
});

test("app: foto comprida mantém resolução; resposta sem JSON vira mensagem clara", () => {
  const app = appSource();
  assert.match(app, /FIN_RECEIPT_MAX_PIXELS = 3_200_000/);
  assert.doesNotMatch(app, /1600 \/ Math\.max\(bitmap\.width, bitmap\.height\)/);
  assert.match(app, /response\.status === 504 \? "timeout"/);
  // A conta de escala: cupom 1000×4000 continua com 800px de largura (antes 400).
  const scale = Math.min(1, 3200 / 4000, Math.sqrt(3_200_000 / (1000 * 4000)));
  assert.ok(1000 * scale >= 800);
  const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8"));
  assert.equal(vercel.functions["api/parse-transaction.js"].maxDuration, 60);
});

test("texto (Lançar com IA): Gemini com raciocínio baixo e folga — '200' cortava o JSON", async () => {
  await withFetch(
    () => geminiOk({ type: "despesa", amount: 32, categoryId: "mercado", description: "Almoço", date: "2026-12-10" }),
    async (calls) => {
      const result = await ai.parseTransactionText({ text: "almoço 32 ontem", categories, today: "2026-12-11" });
      assert.equal(result.ok, true);
      assert.equal(result.entry.amount, 32);
      const config = calls[0].body.generationConfig;
      assert.ok(config.maxOutputTokens >= 1024);
      assert.equal(config.thinkingConfig.thinkingLevel, "low");
    },
  );
});
