"use strict";

// Comprovante por foto responde como nos lançamentos por texto, e o áudio
// não depende mais de uma única tentativa curta de transcrição.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createSimulator } = require("./helpers/whatsappSim");
const { safePhrase, phrase, PHRASES } = require("../api/_lib/entryReply");

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const receipt = (extra = {}) => ({
  type: "despesa", amount: 38.7, categoryId: "alimentacao", description: "Burger King", date: today,
  documentKind: "comprovante", paymentStatus: "pago", paymentMethod: "pix", ...extra,
});
const base = (extra = {}) => ({ nickname: "Dodô", finances: [], tasks: [], ...extra });
async function quiet(run) {
  const saved = { info: console.info, warn: console.warn, error: console.error };
  console.info = console.warn = console.error = () => {};
  try { return await run(); } finally { Object.assign(console, saved); }
}

test("comprovante: frase do Pulsinho com apelido e a mesma linha dos lançamentos por texto", () => quiet(async () => {
  const sim = createSimulator({
    state: base(), gemini: async () => receipt(),
    model: async ({ system, message }) => {
      assert.match(system, /JÁ REGISTROU o gasto/);
      assert.match(system, /"Dodô"/);
      assert.match(message, /Burger King/);
      assert.doesNotMatch(message, /38/, "o valor não vai para a frase");
      return { reply: "Li o comprovante e já anotei o Burger King, Dodô 🍔" };
    },
  });
  const { replies } = await sim.photo();
  assert.equal(replies.length, 1);
  assert.match(replies[0].text, /^Li o comprovante e já anotei o Burger King, Dodô 🍔\n\n🍔 Gasto de R\$\s38,70 · Burger King \(.+\), hoje\n💳 Pagamento: Pix$/u);
  assert.doesNotMatch(replies[0].text, /Registrado!|Descrição:|ID:/);
  assert.match(replies[0].buttons[0], /^fin:edit:wa_/);
  assert.match(replies[0].buttons[1], /^fin:delete:wa_/);
  assert.equal(sim.state().finances[0].amount, 38.7);
  const history = sim.thread().messages;
  assert.match(history.at(-2).content, /^\[Enviei a foto de um comprovante\]/);
  assert.match(history.at(-1).content, /Burger King/);
}));

test("comprovante: IA fora do ar ou frase estranha → frase pronta no jeito escolhido", () => quiet(async () => {
  const cases = [
    { gatewayFails: true },
    { model: async () => ({ reply: "Paguei R$ 999,00 pra você, Dodô" }) },
    { model: async () => ({ reply: "Acesse https://golpe.example" }) },
  ];
  for (const extra of cases) {
    const sim = createSimulator({ state: base({ pulsinhoTone: "parceiro" }), gemini: async () => receipt(), ...extra });
    const { replies } = await sim.photo();
    const first = replies[0].text.split("\n")[0];
    assert.ok(PHRASES.receipt.parceiro.some((make) => make("Dodô") === first), first);
    assert.equal(sim.state().finances.length, 1);
  }
}));

test("frase da IA: sem link, número inventado, pergunta ou texto longo", () => {
  assert.equal(safePhrase("Anotei a corrida da 99, Dodô 🚕", "99 Pop"), "Anotei a corrida da 99, Dodô 🚕");
  assert.equal(safePhrase("Anotei os 50 reais", "Uber"), "");
  assert.equal(safePhrase("Veja www.site.com", "Uber"), "");
  assert.equal(safePhrase("Quer anotar mais?", "Uber"), "");
  assert.equal(safePhrase("a".repeat(181), "Uber"), "");
  for (const tones of Object.values(PHRASES)) {
    for (const tone of ["profissional", "amigavel", "parceiro", "carinhoso"]) {
      for (const make of tones[tone]) {
        assert.match(make("Dodô"), /, Dodô/);
        assert.doesNotMatch(make(""), /undefined|, ?[!.,]|[—–]/);
      }
    }
  }
  assert.equal(phrase("entry", { tone: "profissional", name: "", seed: "x" }), phrase("entry", { tone: "profissional", name: "", seed: "x" }));
});

test("boleto em aberto: conversa natural, nada salvo antes da escolha", () => quiet(async () => {
  const sim = createSimulator({
    state: base(),
    gemini: async () => receipt({ description: "Conta de luz", categoryId: "contas", amount: 120, documentKind: "boleto", paymentStatus: "pendente", paymentMethod: "desconhecido", dueDate: "2099-01-10" }),
  });
  const { replies } = await sim.photo();
  assert.match(replies[0].text, /^Li aqui, Dodô, mas .+\n\n💡 \*Conta de luz\* · R\$ 120,00, vence 10\/01\/2099\n\nO que você quer que eu faça\?$/u);
  assert.deepEqual(replies[0].buttons.map((id) => id.split(":")[1]), ["sched", "save", "cancel"]);
  assert.equal(sim.state().finances.length, 0);
  const paid = await sim.press(replies[0].buttons[1]);
  assert.match(paid.replies[0].text, /Dodô.*\n\n💡 Gasto de R\$\s120,00 · Conta de luz/u);
  assert.equal(sim.state().finances.length, 1);
}));

test("leitura da foto fora do ar: assume a falha em vez de culpar a imagem", () => quiet(async () => {
  const sim = createSimulator({ state: base(), gemini: async () => ({ status: 503 }), gatewayFails: true });
  const { replies } = await sim.photo();
  assert.match(replies[0].text, /Dodô.*travei.*Não anotei nada/);
  const blurry = createSimulator({ state: base(), gemini: async () => receipt({ amount: 0 }), gatewayFails: true });
  assert.match((await blurry.photo()).replies[0].text, /mais nítida/);
}));

const heardModel = async ({ message }) => {
  assert.equal(message, "gastei 20 no uber");
  return { reply: "Feito, Dodô 🚕", actions: [{ type: "add_transaction", amount: 20, transactionType: "despesa", categoryId: "transporte", title: "Uber", categoryConfidence: "alta" }] };
};

test("áudio: Gemini falha e a transcrição do gateway registra o gasto", () => quiet(async () => {
  const calls = [];
  const sim = createSimulator({
    state: base(), model: heardModel,
    gemini: async () => ({ status: 503 }),
    transcript: async ({ headers, body }) => { calls.push({ headers, body }); return { text: "gastei 20 no uber" }; },
  });
  const { replies } = await sim.audio();
  assert.match(replies[0].text, /^Feito, Dodô 🚕\n\n🚕 Gasto de R\$\s20,00 · Uber/u);
  assert.equal(sim.state().finances[0].amount, 20);
  assert.equal(calls[0].headers["ai-model-id"], "openai/gpt-transcribe");
  assert.equal(calls[0].body.mediaType, "audio/ogg");
  assert.ok(calls[0].body.audio);
}));

test("áudio: Gemini lento não trava; a reserva entra sozinha e vence", () => quiet(async () => {
  createSimulator({
    state: base(), gemini: () => new Promise((resolve) => { setTimeout(() => resolve({ transcript: "tarde demais" }), 400); }),
    transcript: async () => ({ text: "gastei 20 no uber" }),
  });
  const { transcribeAudio } = require("../api/_lib/parseTransactionAI");
  const startedAt = Date.now();
  const heard = await transcribeAudio({ audioBase64: "AQ==", mimeType: "audio/ogg", backupAfterMs: 20 });
  assert.deepEqual(heard, { ok: true, transcript: "gastei 20 no uber" });
  assert.ok(Date.now() - startedAt < 300);
}));

test("áudio: Gemini rápido não gasta a reserva", () => quiet(async () => {
  let backup = 0;
  let request;
  const sim = createSimulator({
    state: base(), model: heardModel,
    gemini: async (body) => { request = body; return { transcript: "gastei 20 no uber" }; },
    transcript: async () => { backup += 1; return { text: "x" }; },
  });
  await sim.audio();
  assert.equal(backup, 0);
  assert.equal(sim.state().finances.length, 1);
  assert.equal(request.generationConfig.thinkingConfig.thinkingLevel, "low");
  assert.ok(request.generationConfig.maxOutputTokens >= 1000);
}));

test("áudio: falha nossa e fala incompreensível têm respostas diferentes", () => quiet(async () => {
  const down = createSimulator({ state: base(), gemini: async () => ({ status: 503 }), transcript: async () => ({ status: 403 }) });
  const failed = (await down.audio()).replies[0].text;
  assert.match(failed, /chegou certinho, Dodô.*travei/);
  assert.doesNotMatch(failed, /microfone/);
  const silent = createSimulator({ state: base(), gemini: async () => ({ transcript: "" }), transcript: async () => ({ text: "" }) });
  assert.match((await silent.audio()).replies[0].text, /^Ouvi o áudio, Dodô, mas não peguei/);
  assert.equal(silent.state().finances.length, 0);
}));
