"use strict";
// Notas trancadas: destrancar com Face ID, digital ou senha do celular, em
// aparelhos com e sem PRF (src/note-vault-bio.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
let loaded = null;
const load = () => {
  if (!loaded) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-bio-"));
    const get = (name) => { const file = path.join(dir, `${name}.mjs`); fs.writeFileSync(file, read(`src/${name}.js`)); return import(pathToFileURL(file).href); };
    loaded = Promise.all([get("note-vault-bio"), get("note-vault")]);
  }
  return loaded;
};

// Aparelho de mentira: guarda a chave residente como o sistema guardaria.
function device({ prf = false, verified = true, handleWithList = true } = {}) {
  const calls = { create: [], get: [] };
  const rawId = crypto.getRandomValues(new Uint8Array(16));
  let handle = null;
  const prfOut = (salt) => ({ prf: { results: { first: new Uint8Array(salt).map((v) => v ^ 0x5a).buffer } } });
  const self = { calls, rawId, verified, credentials: {
    async create({ publicKey }) {
      calls.create.push(publicKey);
      handle = publicKey.user.id;
      return { rawId: rawId.buffer, getClientExtensionResults: () => (prf ? prfOut(publicKey.extensions.prf.eval.first) : {}) };
    },
    async get({ publicKey }) {
      calls.get.push(publicKey);
      const authenticatorData = new Uint8Array(37);
      authenticatorData[32] = self.verified ? 0x05 : 0x01;
      const returns = !publicKey.allowCredentials || handleWithList;
      return {
        rawId: self.rawId.buffer,
        response: { authenticatorData: authenticatorData.buffer, userHandle: returns ? handle.buffer : null },
        getClientExtensionResults: () => (prf && publicKey.extensions ? prfOut(publicKey.extensions.prf.eval.first) : {}),
      };
    },
  } };
  Object.defineProperty(globalThis, "navigator", { value: { credentials: self.credentials }, configurable: true });
  globalThis.location = { hostname: "app.test" };
  return self;
}

for (const prf of [true, false]) {
  test(`ativar e destrancar em aparelho ${prf ? "com" : "sem"} PRF abre a mesma chave`, async () => {
    const [B, V] = await load();
    const phone = device({ prf });
    const { opened } = await V.createVault("abcd", { iterations: 1000 });
    const { record, secret } = await B.createBio();
    assert.equal(record.kind, prf ? "prf" : "handle");
    const box = await V.sealKeyForDevice(opened, secret);
    // O segredo não fica no que vai para o navegador.
    assert.ok(!JSON.stringify({ ...record, box }).includes(Buffer.from(secret).toString("base64")));
    const viaPhone = await V.openKeyForDevice(box, await B.readBioSecret(record));
    assert.deepEqual([...viaPhone.raw], [...opened.raw]);
    // Uma confirmação para ativar, uma para abrir; sempre com verificação.
    assert.equal(phone.calls.create.length, 1);
    assert.equal(phone.calls.get.length, 1);
    assert.equal(phone.calls.get[0].userVerification, "required");
    const select = phone.calls.create[0].authenticatorSelection;
    assert.equal(select.residentKey, "required");
    assert.equal(select.userVerification, "required");
    assert.equal(select.authenticatorAttachment, "platform");
  });
}

test("aparelho que não confirmou a pessoa não libera as notas", async () => {
  const [B] = await load();
  const phone = device();
  const { record } = await B.createBio();
  phone.verified = false;
  await assert.rejects(B.readBioSecret(record), (error) => error.code === "not-verified");
});

test("aparelho que só devolve o segredo sem a lista: pergunta de novo uma vez e lembra", async () => {
  const [B] = await load();
  const phone = device({ handleWithList: false });
  const { record, secret } = await B.createBio();
  let picked = 0;
  assert.deepEqual([...await B.readBioSecret(record, { onPick: () => { picked += 1; } })], [...secret]);
  assert.equal(picked, 1);
  assert.equal(phone.calls.get.length, 2);
  await B.readBioSecret({ ...record, pick: true });
  assert.equal(phone.calls.get.length, 3, "da próxima vez, uma pergunta só");
  phone.rawId = crypto.getRandomValues(new Uint8Array(16));
  await assert.rejects(B.readBioSecret({ ...record, pick: true }), (error) => error.code === "other-key");
});

test("quem já tinha ligado antes (registro sem kind) continua abrindo por PRF", async () => {
  const [B] = await load();
  device({ prf: true });
  const { record, secret } = await B.createBio();
  const { kind, ...old } = record;
  assert.deepEqual([...await B.readBioSecret(old)], [...secret]);
});

test("nomes por aparelho e mensagens claras", async () => {
  const [B] = await load();
  assert.equal(B.bioLabel({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" }), "Face ID ou código do iPhone");
  assert.equal(B.bioLabel({ userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S918B)" }), "digital, rosto ou senha do celular");
  assert.match(B.bioLabel({ userAgent: "Macintosh", maxTouchPoints: 5 }), /iPad/);
  assert.equal(B.bioErrorMessage({ name: "NotAllowedError" }), "", "cancelar ao destrancar não é erro");
  assert.match(B.bioErrorMessage({ name: "NotAllowedError" }, { creating: true }), /tentar de novo/);
  assert.match(B.bioErrorMessage({ name: "NotSupportedError" }), /bloqueio de tela/);
});

test("app: oferta depois da senha, cópia de senha antiga ignorada e limpeza", () => {
  const app = read("src/app.js");
  assert.match(app, /if \(record\?\.vault && record\.vault !== state\.noteVault\?\.createdAt\) return null;/);
  assert.match(app, /await offerVaultBio\(\{ force: forceOffer \}\);/);
  // A oferta vem depois de a nota já estar trancada e salva.
  const lock = app.slice(app.indexOf("async function lockNote("), app.indexOf("async function unlockNoteForGood("));
  assert.ok(lock.indexOf("saveState();") < lock.indexOf("if (creating) await offerVaultBio"));
  assert.match(app, /localStorage\.removeItem\(`pulsenote:vault-bio:\$\{account\.uid\}`\)/);
  assert.match(read("src/index.html"), /<symbol id="i-faceid"/);
  assert.match(read("src/privacy.html"), /nunca recebemos seu rosto, sua digital nem a senha do celular/);
});
