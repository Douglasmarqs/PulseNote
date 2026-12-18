"use strict";
// Jeito do Pulsinho (nível de intimidade) + vários apelidos, no app e no
// WhatsApp. Antes: "me chama de …" no chat do app não salvava nada (a IA
// dizia "combinado") e a IA só usava o apelido "de vez em quando".
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const T = require("../api/_lib/pulsinhoTone");
const N = require("../api/_lib/nickname");
const { buildSystemPrompt, buildSmallTalkReply, detectSmallTalk, greetingLine } = require("../api/_lib/pulsinhoBrain");
const { askPulsinho } = require("../api/_lib/pulsinhoAssistant");
const hook = require("../api/whatsapp-webhook")._test;

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const now = { today: "2026-12-18", weekday: "sexta-feira", time: "10:00", hour: 10 };
const prompt = (name, tone, altNames = []) => buildSystemPrompt({ name, now, channel: "app", context: {}, categories: [], tone, altNames });

test("comandos de jeito: modo, fala mais…, intimidade; 'modo casal' continua sendo modo financeiro", () => {
  const cases = {
    "modo carinhoso": "carinhoso", "Modo profissional": "profissional", "fala mais formal comigo": "profissional",
    "seja mais parceiro": "parceiro", "quero que você seja mais carinhoso": "carinhoso", "muda o tom pra fofo": "carinhoso",
    "Pulsinho, fala de forma descontraída": "parceiro", "modo normal": "amigavel", "Modo amigável": "amigavel",
  };
  for (const [text, tone] of Object.entries(cases)) assert.deepEqual(T.parseToneCommand(text), { kind: "set", tone }, text);
  for (const text of ["intimidade", "nível de intimidade", "trocar jeito do pulsinho"]) assert.deepEqual(T.parseToneCommand(text), { kind: "ask" }, text);
  assert.deepEqual(T.parseToneCommand("qual seu tom?"), { kind: "show" });
  for (const text of ["modo casal", "modo empresa", "fala sério", "fala comigo", "fala mais baixo", "gastei 30 no almoço"]) assert.equal(T.parseToneCommand(text), null, text);
});

test("vários apelidos: 'me chama de A ou B' guarda o principal e os outros", () => {
  assert.deepEqual(N.parseNicknameCommand("me chama de Dodô ou Doug"), { kind: "set", nickname: "Dodô", alts: ["Doug"] });
  assert.deepEqual(N.parseNicknameCommand("me chama de Dodô, Doug e Chefinho"), { kind: "set", nickname: "Dodô", alts: ["Doug", "Chefinho"] });
  assert.deepEqual(N.parseNicknameCommand("me chama de Dona Maria"), { kind: "set", nickname: "Dona Maria" });
  assert.equal(N.parseNicknameCommand("me chama de http://x"), null);
  assert.deepEqual(N.parseNicknameReply("Dodô ou Doug", "Douglas"), { kind: "set", nickname: "Dodô", alts: ["Doug"] });
  assert.deepEqual(N.nicknameAlts({ nickname: "Dodô", nicknameAlts: ["Doug", "dodô", "x1", "", "Chefe", "Outro"] }), ["Doug", "Chefe"]);
  assert.deepEqual(N.nicknameAlts({ nicknameAlts: ["Doug"] }), [], "sem principal, os outros não valem");
});

test("IA: o jeito escolhido e o apelido entram no prompt com frequência clara", () => {
  const nick = N.callName({ nickname: "Dodô" }, "Douglas Marques");
  const amigavel = prompt(nick, "amigavel");
  assert.match(amigavel, /chamada de "Dodô"/);
  assert.match(amigavel, /Use "Dodô" com frequência: em todo cumprimento/);
  assert.doesNotMatch(amigavel, /de vez em quando e sem exagero/, "a regra antiga deixava a IA quase nunca usar o apelido");
  assert.match(prompt(nick, "carinhoso"), /Carinhoso 💜[^]*"Dodô" em quase toda resposta/);
  assert.match(prompt(nick, "carinhoso"), /nunca termos de gênero/);
  assert.match(prompt(nick, "parceiro"), /Parceiro 🤙/);
  assert.match(prompt(nick, "profissional"), /Sem gírias/);
  assert.match(prompt(nick, "amigavel", ["Doug"]), /também gosta de ser chamada de "Doug"/);
  assert.match(amigavel, /Você não salva isso sozinho[^]*nunca diga que já trocou/);
  assert.match(prompt("Douglas Marques", undefined), /A pessoa se chama Douglas\.[^]*Amigável/);
});

test("respostas prontas mudam com o jeito e alternam os apelidos", () => {
  const reply = (tone, text, seed = "s") => buildSmallTalkReply(detectSmallTalk(text, { history: [] }), {
    name: N.callName({ nickname: "Dodô" }, "Douglas"), state: { nickname: "Dodô", pulsinhoTone: tone }, now, channel: "app", seed,
  });
  assert.match(reply("profissional", "oi"), /^Olá, Dodô\./);
  assert.match(reply("parceiro", "obrigado"), /Dodô|tmj|Tamo|nóis|chamar/i);
  assert.match(reply("carinhoso", "oi"), /Dodô! 💜/);
  assert.doesNotMatch(reply("profissional", "valeu"), /[💜😉🤙]/u);
  const names = new Set();
  for (let i = 0; i < 30; i += 1) {
    const text = buildSmallTalkReply(detectSmallTalk("obrigado", { history: [] }), {
      name: N.callName({ nickname: "Dodô" }, "Douglas"), state: { nickname: "Dodô", nicknameAlts: ["Doug"] }, now, channel: "app", seed: `x${i}`,
    });
    if (/Doug\b/.test(text)) names.add("Doug");
    if (/Dodô/.test(text)) names.add("Dodô");
  }
  assert.deepEqual([...names].sort(), ["Dodô", "Doug"]);
  assert.equal(greetingLine("morning", "Dodô", "s", "profissional"), "Bom dia, Dodô.");
  assert.equal(greetingLine("morning", "Dodô", "s", "carinhoso"), "Bom dia, Dodô! 💜");
});

test("chat do app: 'me chama de' e 'modo carinhoso' devolvem o que gravar (antes nada era salvo)", async () => {
  const ask = (question, state = {}) => askPulsinho({ state, question, name: N.callName(state, "Douglas Marques"), accountName: "Douglas Marques", channel: "app", skipBrain: true });
  const nick = await ask("me chama de Dodô ou Doug");
  assert.deepEqual(nick.profile, { nickname: "Dodô", nicknameAlts: ["Doug"] });
  assert.match(nick.reply, /Combinado, Dodô! 💜[^]*às vezes de Doug/);
  assert.deepEqual(nick.followUps, ["Intimidade"], "primeira vez: oferece os níveis");
  const tone = await ask("modo carinhoso", { nickname: "Dodô" });
  assert.deepEqual(tone.profile, { pulsinhoTone: "carinhoso" });
  assert.match(tone.reply, /Ownn, Dodô! 💜[^]*Por exemplo, quando você concluir uma tarefa:/);
  const menu = await ask("intimidade", { pulsinhoTone: "parceiro" });
  assert.match(menu.reply, /Hoje estou no jeito Parceiro 🤙/);
  assert.deepEqual(menu.followUps, ["Modo profissional", "Modo amigável", "Modo parceiro", "Modo carinhoso"]);
  assert.equal(menu.profile, undefined);
  const clear = await ask("me chama pelo nome", { nickname: "Dodô" });
  assert.deepEqual(clear.profile, { nickname: null, nicknameAlts: null });
  assert.match(clear.reply, /de Douglas/);
});

test("WhatsApp: jeito salvo vira o tom da mesma mensagem; comandos e lista de opções ligados", async () => {
  const doc = { get: async () => ({ exists: true, data: () => ({ data: { nickname: "Dodô", pulsinhoTone: "parceiro" } }) }) };
  const db = { collection: () => ({ doc: () => doc, where: () => ({ get: async () => ({ docs: [], empty: true }) }) }) };
  const store = { messageId: "m1", userName: "Douglas Marques" };
  await new Promise((resolve, reject) => hook.messageContext.run(store, () => {
    hook.getUserCategoriesAndContext({ firestore: () => db }, "uid-1").then(resolve, reject);
  }));
  assert.equal(store.pulsinhoTone, "parceiro");
  const src = read("api/whatsapp-webhook.js");
  // O comando de jeito vem antes da resposta pendente do apelido: "modo
  // carinhoso" nunca vira apelido "Modo Carinhoso".
  assert.ok(src.indexOf("const toneCommand = parseToneCommand(rawText);") < src.indexOf("if (pendingNickname && pendingIsFresh(pendingNickname"));
  assert.ok(src.indexOf("const toneCommand = parseToneCommand(rawText);") < src.indexOf("const workspaceCommand = parseWorkspaceCommand(rawText);"));
  assert.match(src, /replyId\.startsWith\("tone:"\) && TONES\[replyId\.slice\(5\)\]/);
  assert.match(src, /greetingLine\(small\.greeting, firstName\(turnStore\.userName\), `\$\{today\}\|\$\{rawText\}`, turnStore\.pulsinhoTone\)/);
  assert.match(src, /if \(saved\.offerTone\) await sendToneMenu\(phone, "amigavel"\);/);
  assert.match(src, /"intimidade" — escolhe meu jeito de falar/);
  assert.match(src, /delete state\.nicknameAlts;/);
});

test("app: cartão Jeito do Pulsinho, outros apelidos e o chat grava o que o servidor devolve", async () => {
  const html = read("src/index.html");
  const app = read("src/app.js");
  for (const id of T.TONE_ORDER) assert.match(html, new RegExp(`data-tone="${id}"`), id);
  assert.match(html, /data-st="pulsinho"/);
  assert.match(html, /data-st-sec="pulsinho" data-st-spy="pulsinho"/);
  assert.match(html, /id="settingsNicknameAltsInput"/);
  assert.match(app, /function applyPulsinhoProfile\(profile\)/);
  assert.match(app, /function handlePulsinhoPayload\(payload\) \{\n  applyPulsinhoProfile\(payload\?\.profile\);/);
  assert.match(app, /async function setPulsinhoTone\(toneId\) \{[^]*?state\.pulsinhoTone = next;\n  saveState\(\);\n  const work = syncToServer\(\);/);
  assert.match(app, /if \(newAlts\.length\) state\.nicknameAlts = newAlts;/);
  assert.match(app, /const inline = key === "aparencia" \|\| key === "inteligencia" \|\| key === "pulsinho";/);
  assert.match(read("src/boards.css"), /\.st-tone-opt\.active \{/);

  // O espelho do app tem os mesmos jeitos, nomes e exemplos do servidor.
  const tmp = path.join(os.tmpdir(), `pulsinho-tone-${process.pid}.mjs`);
  fs.writeFileSync(tmp, read("src/pulsinho-tone.js"));
  try {
    const client = await import(tmp);
    assert.deepEqual(client.TONE_ORDER, T.TONE_ORDER);
    assert.equal(client.EXAMPLE_INTRO, T.EXAMPLE_INTRO);
    for (const id of T.TONE_ORDER) {
      for (const key of ["label", "emoji", "summary"]) assert.equal(client.TONES[id][key], T.TONES[id][key], `${id}.${key}`);
      assert.equal(client.TONES[id].example("Dodô"), T.TONES[id].example("Dodô"), `${id}.example`);
    }
    assert.deepEqual(client.parseNicknameAlts("Doug, Chefinho, Dodô, Outro", "Dodô"), { alts: ["Doug", "Chefinho"], invalid: [], extra: 1 });
    assert.deepEqual(client.parseNicknameAlts("Doug, x1").invalid, ["x1"]);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

// ── WhatsApp de ponta a ponta com Firestore simulado ─────────────────
// O simulado segue a regra real do set(..., { merge: true }): só os campos
// presentes são gravados e FieldValue.delete() apaga. Antes da correção,
// "me chama pelo nome" deixava o apelido no banco.
const { FieldValue } = require("../api/_lib/firebaseAdmin");
function fakeFirestore(initial) {
  const docs = new Map([["userData/uid-1", { data: { ...initial } }]]);
  const isDelete = (v) => v && typeof v.isEqual === "function" && v.isEqual(FieldValue.delete());
  const mergeInto = (target, patch) => {
    for (const [k, v] of Object.entries(patch)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (isDelete(v)) delete target[k];
      else if (v && typeof v === "object" && !Array.isArray(v) && target[k] && typeof target[k] === "object" && !Array.isArray(target[k])) mergeInto(target[k], v);
      else target[k] = v;
    }
  };
  const ref = (path) => ({ path, get: async () => ({ exists: docs.has(path), data: () => JSON.parse(JSON.stringify(docs.get(path) || null)) }) });
  const db = {
    collection: (c) => ({ doc: (id) => ref(`${c}/${id}`), where: () => ({ get: async () => ({ docs: [], empty: true }) }) }),
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      set: (r, data, opts) => { if (opts?.merge && docs.has(r.path)) mergeInto(docs.get(r.path), data); else docs.set(r.path, JSON.parse(JSON.stringify(data))); },
      create: (r, data) => docs.set(r.path, data),
    }),
  };
  return { fb: { firestore: () => db }, data: () => docs.get("userData/uid-1").data };
}

async function withWhatsApp(run) {
  const sent = [];
  const original = global.fetch;
  const env = { ...process.env };
  process.env.WHATSAPP_ACCESS_TOKEN = "test-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
  global.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, json: async () => ({}) }; };
  try { await run(sent); } finally { global.fetch = original; process.env = env; }
}

test("WhatsApp de ponta a ponta: apelidos, jeito, lista de opções e 'me chama pelo nome' apagando de verdade", async () => {
  await withWhatsApp(async (sent) => {
    const { fb, data } = fakeFirestore({ tasks: [] });
    const store = { messageId: "m-1", userName: "Douglas Marques", accountName: "Douglas Marques" };
    await hook.messageContext.run(store, async () => {
      await hook.handleNicknameAnswer(fb, "uid-1", "5511999999999", N.parseNicknameCommand("me chama de Dodô ou Doug"));
    });
    assert.equal(data().nickname, "Dodô");
    assert.deepEqual(data().nicknameAlts, ["Doug"]);
    assert.match(sent[0].text.body, /Combinado, \*Dodô\*! 💜 Vou te chamar assim \(e às vezes de \*Doug\*\)/);
    // Primeira vez com apelido e sem jeito escolhido: já chega a lista.
    assert.equal(sent[1].type, "interactive");
    assert.equal(sent[1].interactive.type, "list");
    assert.deepEqual(sent[1].interactive.action.sections[0].rows.map((r) => r.id), ["tone:profissional", "tone:amigavel", "tone:parceiro", "tone:carinhoso"]);

    // Toque em "💜 Carinhoso" na lista
    const store2 = { messageId: "m-2", userName: "\u2063Dodô", accountName: "Douglas Marques" };
    await hook.messageContext.run(store2, () => hook.handleToneCommand(fb, "uid-1", "5511999999999", { kind: "set", tone: "carinhoso" }));
    assert.equal(data().pulsinhoTone, "carinhoso");
    assert.match(sent[2].text.body, /^Ownn, Dodô! 💜[^]*Por exemplo, quando você concluir uma tarefa:\n_Que orgulho, Dodô!/);
    assert.match(sent[2].text.body, /mande \*intimidade\*/);

    // "me chama pelo nome" apaga apelido e outros apelidos no banco
    const store3 = { messageId: "m-3", userName: "\u2063Dodô", accountName: "Douglas Marques" };
    await hook.messageContext.run(store3, () => hook.handleNicknameAnswer(fb, "uid-1", "5511999999999", { kind: "clear" }));
    assert.equal("nickname" in data(), false, "apelido apagado de verdade");
    assert.equal("nicknameAlts" in data(), false);
    assert.equal(data().pulsinhoTone, "carinhoso", "o jeito continua");
    assert.match(sent[3].text.body, /Volto a te chamar de \*Douglas\*/);
  });
});

test("withDeletedKeys: só os campos removidos viram FieldValue.delete()", () => {
  const out = hook.withDeletedKeys({ a: 1, b: 2, c: 3 }, { a: 1, c: undefined, d: 4 });
  assert.equal(out.a, 1);
  assert.equal(out.d, 4);
  assert.ok(out.b.isEqual(FieldValue.delete()));
  assert.ok(out.c.isEqual(FieldValue.delete()));
});
