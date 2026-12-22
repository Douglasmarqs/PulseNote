const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
// O projeto é CommonJS e o módulo é ES: copia como .mjs e importa de lá.
let loaded = null;
const loadVault = () => {
  if (!loaded) {
    const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "pulsenote-vault-"));
    const file = path.join(dir, "note-vault.mjs");
    fs.writeFileSync(file, read("src/note-vault.js"));
    loaded = import(pathToFileURL(file).href);
  }
  return loaded;
};
const FAST = { iterations: 1000 }; // PBKDF2 leve só nos testes

const NOTE = {
  id: "n1", title: "Senhas do banco", folder: "Pessoal", priority: "Alta", favorite: true, createdAt: "2026-12-01",
  description: "agência 1234 conta 99999-0", descriptionHtml: "<b>agência</b> 1234 conta 99999-0",
  checklist: [{ id: "c1", text: "trocar senha do app", done: false }], tags: ["banco"], attachments: [], observations: "", goal: "", textColor: "",
};

test("cofre: cria, cifra e abre a nota com a mesma senha", async () => {
  const V = await loadVault();
  const { vault, opened } = await V.createVault("minha senha", { hint: "time do coração", ...FAST });
  assert.ok(V.isVault(vault));
  assert.equal(vault.hint, "time do coração");
  const raw = JSON.stringify(vault);
  assert.doesNotMatch(raw, /minha senha/);

  const sealed = await V.sealContent(opened, NOTE);
  const stored = V.sealedNote({ ...NOTE, _open: true }, sealed);
  const text = JSON.stringify(stored);
  // O que vai para o aparelho/nuvem: título e metadados, nenhum conteúdo.
  assert.equal(stored.title, "Senhas do banco");
  assert.equal(stored.folder, "Pessoal");
  assert.equal(stored.locked, true);
  assert.equal(stored._open, undefined);
  for (const secret of ["1234", "99999", "trocar senha", "banco\"]"]) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(stored.checklist, []);
  assert.equal(stored.description, "");

  // Outro aparelho: abre com a senha e recupera tudo.
  const again = await V.unlockVault(vault, "minha senha");
  const content = await V.openContent(again, stored);
  assert.equal(content.description, NOTE.description);
  assert.equal(content.descriptionHtml, NOTE.descriptionHtml);
  assert.deepEqual(content.checklist, NOTE.checklist);
  assert.deepEqual(content.tags, ["banco"]);
});

test("cofre: senha errada não abre; trocar a senha mantém as notas", async () => {
  const V = await loadVault();
  const { vault, opened } = await V.createVault("abcd", FAST);
  await assert.rejects(V.unlockVault(vault, "abce"), (error) => error.code === "wrong-password");
  const stored = V.sealedNote(NOTE, await V.sealContent(opened, NOTE));

  const next = await V.rewrapVault(vault, opened, "nova-senha", FAST);
  await assert.rejects(V.unlockVault(next, "abcd"), (error) => error.code === "wrong-password");
  const reopened = await V.unlockVault(next, "nova-senha");
  assert.equal((await V.openContent(reopened, stored)).description, NOTE.description);
  assert.equal(next.hint, vault.hint, "dica mantida quando não é trocada");
});

test("cofre: pacote preso à nota (não abre em outra) e senha curta recusada", async () => {
  const V = await loadVault();
  const { opened } = await V.createVault("abcd", FAST);
  const sealed = await V.sealContent(opened, NOTE);
  await assert.rejects(V.openContent(opened, { id: "outra", sealed }));
  await assert.rejects(V.createVault("abc", FAST), /pelo menos 4/);
  assert.equal(V.passwordProblem("abcd", "abce"), "As senhas não são iguais.");
  assert.equal(V.passwordProblem("abcd", "abcd"), "");
});

test("cofre: biometria embrulha a mesma chave com o segredo do aparelho", async () => {
  const V = await loadVault();
  const { opened } = await V.createVault("abcd", FAST);
  const secret = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const box = await V.sealKeyForDevice(opened, secret);
  const viaBio = await V.openKeyForDevice(box, secret);
  const stored = V.sealedNote(NOTE, await V.sealContent(opened, NOTE));
  assert.equal((await V.openContent(viaBio, stored)).description, NOTE.description);
  const other = globalThis.crypto.getRandomValues(new Uint8Array(32));
  await assert.rejects(V.openKeyForDevice(box, other));
});

test("app: toda saída do estado passa pelo selo das notas trancadas", () => {
  const app = read("src/app.js");
  // Nenhum caminho grava o estado cru.
  assert.doesNotMatch(app, /JSON\.stringify\(state\)/);
  assert.doesNotMatch(app, /stripUndefinedDeep\(state\)/);
  assert.doesNotMatch(app, /observedState = cloneState\(state\)/);
  assert.match(app, /const stored = storableState\(state\);/);
  assert.match(app, /mergeDirtyState\(remote, storableState\(state\), dirtyBases\)/);
  assert.match(app, /state = hydrateVaultNotes\(normalizeState\(/);
  // Variáveis do cofre declaradas antes do primeiro uso no carregamento.
  assert.ok(app.indexOf("let vaultOpened = null;") < app.indexOf("observedState = cloneState(storableState(state));\n\n// Ponte"), "vaultOpened antes do uso no topo do módulo");
  // Nota trancada sem a senha: painel com cadeado e nada é salvo dela.
  assert.match(app, /if \(!ndCurrentNoteId \|\| ndLockedView\) return false;/);
  assert.match(app, /setNdLockedView\(note\);/);
  // Busca olha só o título das trancadas; trancar sozinho.
  assert.match(app, /note\.locked \? \["title", "folder"\]/);
  assert.match(app, /const VAULT_IDLE_MS = 5 \* 60 \* 1000;/);
  assert.match(app, /const VAULT_HIDDEN_MS = 60 \* 1000;/);
});

test("app: menu da nota, painel trancado e cadeado da biblioteca existem", () => {
  const html = read("src/index.html");
  for (const id of ["ndLockBtn", "ndVaultBtn", "ndLocked", "ndUnlockBtn", "notesVaultBtn"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /note-vault\.css\?v=\d+/);
  const links = [...html.matchAll(/<link rel="stylesheet" href="\/src\/([^"?]+)/g)].map((m) => m[1]);
  assert.deepEqual(links.slice(-2), ["web.css", "themes.css"]);
  const css = read("src/note-vault.css");
  assert.match(css, /\.bn-detail\.is-locked > :not\(\.bn-detail-head\):not\(\.bn-nd-locked\) \{ display: none !important; \}/);
  assert.match(css, /prefers-reduced-motion/);
});

test("servidor: IA e WhatsApp não leem, não editam e não apagam notas trancadas", () => {
  const { readableNotes, lockedNoteTitles, isLockedNote } = require("../api/_lib/lockedNotes");
  const notes = [
    { id: "a", title: "Mercado", description: "leite", checklist: [{ text: "leite" }] },
    { id: "b", title: "Diário", locked: true, sealed: { iv: "x", ct: "y" }, description: "", checklist: [] },
  ];
  assert.deepEqual(readableNotes(notes).map((n) => n.id), ["a"]);
  assert.deepEqual(lockedNoteTitles(notes), ["Diário"]);
  assert.equal(isLockedNote(notes[1]), true);

  const { _test } = require("../api/_lib/pulsinhoActions");
  const resolve = (_test && _test.resolveTarget) || require("../api/_lib/pulsinhoActions").resolveTarget;
  if (resolve) assert.equal(resolve("note", { query: "Diário" }, { notes }).status, "none");

  const brain = read("api/_lib/pulsinhoBrain.js");
  assert.match(brain, /notasTrancadas: lockedNoteTitles\(state\?\.notes\)/);
  assert.match(brain, /const notes = readableNotes\(state\?\.notes\);/);
  assert.match(brain, /Nunca invente o conteúdo/);
  const webhook = read("api/whatsapp-webhook.js");
  assert.match(webhook, /const notes = readableNotes\(state\.notes\);/);
  assert.match(webhook, /trancada \(abra no app com a senha\)/);
  assert.match(read("api/_lib/checklistActions.js"), /const notes = readableNotes\(state\?\.notes\);/);
  assert.match(read("api/_lib/autopilot.js"), /!note\.locked && !asText\(note\.folder\)/);
});

// Celular: com o cadeado escondido, a margem de 8px entre cadeado e "+" (do
// computador) empurrava o botão "+" 8px para fora e a tela o cortava.
test("celular: margem entre cadeado e + não vale quando a grade já tem folga", () => {
  const css = read("src/note-vault.css");
  const mobile = css.slice(css.indexOf("@media (max-width: 760px)"));
  assert.match(mobile, /\.bn-lib-head \.bn-vault-btn \+ \.bn-new-note \{ margin-left: 0; \}/);
  assert.match(read("src/index.html"), /note-vault\.css\?v=4/);
});
