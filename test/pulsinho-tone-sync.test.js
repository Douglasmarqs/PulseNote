// Garante que trocar o "Jeito do Pulsinho" muda de verdade o Pulsinho:
// saudações do app, pergunta do chat e servidor falam no jeito escolhido,
// e o aviso de "salvo" não cobre mais a tela do celular.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const T = require("../api/_lib/pulsinhoTone");
const { greetingLine: serverGreeting } = require("../api/_lib/pulsinhoBrain");

async function loadClient() {
  const tmp = path.join(os.tmpdir(), `pulsinho-tone-sync-${process.pid}.mjs`);
  fs.writeFileSync(tmp, read("src/pulsinho-tone.js"));
  try { return await import(tmp); } finally { fs.rmSync(tmp, { force: true }); }
}

test("saudação do app é igual à do servidor em todos os jeitos e horários", async () => {
  const client = await loadClient();
  const kindOf = (h) => (h < 5 ? "night" : h < 12 ? "morning" : h < 18 ? "afternoon" : "night");
  for (const tone of T.TONE_ORDER) {
    for (let hour = 0; hour < 24; hour += 1) {
      assert.equal(client.greetingLine(hour, "Dodô", tone), serverGreeting(kindOf(hour), "Dodô", "x", tone), `${tone} ${hour}h`);
    }
  }
  assert.equal(client.greetingLine(9, "", "profissional"), "Bom dia.");
  assert.equal(client.greetingLine(21, "Dodô", "carinhoso"), "Boa noite, Dodô! 🌙💜");
  // jeito desconhecido cai no padrão em vez de quebrar
  assert.equal(client.greetingLine(9, "Dodô", "inexistente"), client.greetingLine(9, "Dodô", "amigavel"));
});

test("os quatro jeitos produzem aberturas diferentes (o Pulsinho muda de verdade)", async () => {
  const client = await loadClient();
  const openings = T.TONE_ORDER.map((tone) => `${client.greetingLine(10, "Dodô", tone)} ${client.INTRO_LEAD[tone]}`);
  assert.equal(new Set(openings).size, 4);
  for (const tone of T.TONE_ORDER) assert.ok(client.INTRO_LEAD[tone], tone);
});

test("app: abertura do chat e balão do Início leem o jeito; a pergunta leva o jeito", () => {
  const app = read("src/app.js");
  assert.match(app, /const hello = pulsinhoGreetingLine\(hour, bdFirstName\(\), currentPulsinhoTone\(\)\);\n  const introText = `\$\{hello\} \$\{PULSINHO_INTRO_LEAD\[currentPulsinhoTone\(\)\]\}/);
  assert.match(app, /const hello = pulsinhoGreetingLine\(hour, firstName, currentPulsinhoTone\(\)\);/);
  assert.match(app, /\.\.\.\(state\.pulsinhoTone \? \{ pulsinhoTone: currentPulsinhoTone\(\) \} : \{\}\)/);
  // trocar o jeito redesenha conversa e balão na hora
  assert.match(app, /async function setPulsinhoTone[^]*?renderPulsinhoConversation\(\);\n  renderPulsinhoTeaser\(\);/);
});

test("trocar o jeito não usa toast flutuante: o aviso fica dentro do cartão", () => {
  const app = read("src/app.js");
  const fn = app.match(/async function setPulsinhoTone[^]*?\n\}\n/)[0];
  assert.doesNotMatch(fn, /showToast/);
  assert.match(fn, /setToneStatus\("saving"/);
  assert.match(fn, /Promise\.race\(\[work, new Promise\(\(resolve\) => setTimeout\(resolve, 6000\)\)\]\)/);
  assert.match(fn, /setToneStatus\("done"/);
  assert.match(fn, /setToneStatus\("pending"/);
  assert.match(read("src/index.html"), /id="stToneStatus" role="status" aria-live="polite"/);
  const css = read("src/boards.css");
  assert.match(css, /\.st-tone-status \{/);
  // com a gaveta de Configurações aberta (sem barra inferior) o aviso desce
  assert.match(css, /body\.st-drawer-open \.toast\.t-toast \{ bottom: calc\(14px/);
});

test("servidor: o jeito enviado com a pergunta vale já nela; valor inválido é ignorado", async () => {
  const keys = ["../api/_lib/firebaseAdmin", "../api/_lib/financeState", "../api/_lib/aiQuota", "../api/_lib/pulsinhoAssistant", "../api/_lib/aiGatewayFetch", "../api/pulsinho"];
  const resolved = keys.map((key) => require.resolve(key));
  const saved = resolved.map((file) => require.cache[file]);
  const calls = [];
  const stub = (file, exports) => { require.cache[file] = { id: file, filename: file, loaded: true, exports }; };
  try {
    stub(resolved[0], { getFirebaseAdmin: () => ({ auth: () => ({ verifyIdToken: async () => ({ uid: "u1", email: "a@b.c", email_verified: true }) }), firestore: () => ({}) }) });
    stub(resolved[1], { PRIVATE_WORKSPACES: new Set(["personal", "couple", "family", "business"]), loadFinanceState: async () => ({ state: { pulsinhoTone: "profissional" }, shared: false }) });
    stub(resolved[2], { createAiQuota: () => ({}) });
    stub(resolved[3], { askPulsinho: async (args) => { calls.push(args.state.pulsinhoTone); return { ok: true, reply: "ok" }; } });
    stub(resolved[4], { rememberRequestOidc: () => {} });
    delete require.cache[resolved[5]];
    const handler = require("../api/pulsinho");
    const call = async (body) => {
      const res = { headers: {}, setHeader() {}, status(code) { this.code = code; return this; }, json(payload) { this.payload = payload; return this; } };
      await handler({ method: "POST", headers: { authorization: "Bearer t" }, body }, res);
      return res;
    };
    await call({ question: "oi" });
    await call({ question: "oi", pulsinhoTone: "carinhoso" });
    await call({ question: "oi", pulsinhoTone: "__proto__" });
    await call({ question: "oi", pulsinhoTone: 42 });
    assert.deepEqual(calls, ["profissional", "carinhoso", "profissional", "profissional"]);
  } finally {
    resolved.forEach((file, i) => { if (saved[i]) require.cache[file] = saved[i]; else delete require.cache[file]; });
  }
});

// Bug real: o 1º "Jeito do Pulsinho" nunca ia para a nuvem. O campo ainda não
// existia no documento (base undefined) e a cópia das bases por JSON descartava
// a chave; a gravação saía vazia e a tela voltava para "Amigável".
test("sync: campo novo (sem versão anterior) continua contando como alterado", async () => {
  const dir = path.join(os.tmpdir(), `state-sync-${process.pid}.mjs`);
  fs.writeFileSync(dir, read("src/state-sync.js"));
  try {
    const { cloneBases, cloneState, mergeDirtyState, changedStateKeys } = await import(dir);
    const observed = { nickname: "Dodô" };
    const stored = { nickname: "Dodô", pulsinhoTone: "carinhoso" };
    const dirty = {};
    for (const field of changedStateKeys(observed, stored)) dirty[field] = cloneState(observed[field]);
    assert.ok("pulsinhoTone" in dirty);
    // o jeito antigo perdia a chave:
    assert.equal("pulsinhoTone" in cloneState(dirty), false);
    const bases = cloneBases(dirty);
    assert.ok("pulsinhoTone" in bases);
    const remote = { nickname: "Dodô" };
    assert.equal(mergeDirtyState(remote, stored, bases).pulsinhoTone, "carinhoso");
    // guardado no aparelho (JSON) a chave sobrevive como null e o merge segue igual
    const restored = JSON.parse(JSON.stringify(cloneBases(dirty, { forStorage: true })));
    assert.ok("pulsinhoTone" in restored);
    assert.equal(mergeDirtyState(remote, stored, restored).pulsinhoTone, "carinhoso");
    // campos existentes não mudam de comportamento
    assert.deepEqual(cloneBases({ tasks: [{ id: 1 }] }), { tasks: [{ id: 1 }] });
  } finally {
    fs.rmSync(dir, { force: true });
  }
  const app = read("src/app.js");
  assert.match(app, /const basesAtStart = cloneBases\(dirtyBases\);/);
  assert.match(app, /JSON\.stringify\(cloneBases\(dirtyBases, \{ forStorage: true \}\)\)/);
  assert.match(app, /from "\.\/state-sync\.js\?v=2"/);
});
