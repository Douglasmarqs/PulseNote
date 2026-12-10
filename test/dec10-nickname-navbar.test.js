"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const nickname = require("../api/_lib/nickname");
const { firstName } = require("../api/_lib/pulsinhoBrain");

test("apelido: comandos a qualquer hora", () => {
  const cases = {
    "me chama de Sam": { kind: "set", nickname: "Sam" },
    "Pode me chamar de dona maria!": { kind: "set", nickname: "Dona Maria" },
    "meu apelido é Zé": { kind: "set", nickname: "Zé" },
    "prefiro ser chamado de Chefinho 😎": { kind: "set", nickname: "Chefinho" },
    "me chama de João Pedro por favor": { kind: "set", nickname: "João Pedro" },
    "me chama pelo nome": { kind: "clear" },
    "esquece meu apelido": { kind: "clear" },
    "qual meu apelido?": { kind: "show" },
    "quero mudar meu apelido": { kind: "ask" },
  };
  for (const [text, expected] of Object.entries(cases)) assert.deepEqual(nickname.parseNicknameCommand(text), expected, text);
  for (const text of ["gastei 32 no almoço", "me chama de novo às 10", "me chama de volta amanhã", "me chama de http://x", "me chama de @fulano"]) {
    assert.equal(nickname.parseNicknameCommand(text), null, text);
  }
});

test("apelido: resposta à pergunta das boas-vindas", () => {
  const reply = (text) => nickname.parseNicknameReply(text, "Samir");
  assert.deepEqual(reply("Sam"), { kind: "set", nickname: "Sam" });
  assert.deepEqual(reply("pode ser Sam"), { kind: "set", nickname: "Sam" });
  assert.deepEqual(reply("Dona Maria"), { kind: "set", nickname: "Dona Maria" });
  for (const text of ["não", "pelo nome", "tanto faz", "Samir"]) assert.deepEqual(reply(text), { kind: "decline" }, text);
  assert.deepEqual(reply("sim"), { kind: "ask" });
  for (const text of ["bom dia", "saldo", "ajuda", "gastei 30 no uber", "Big Boss Junior Neto"]) assert.equal(reply(text), null, `${text} segue o fluxo normal`);
});

test("apelido: vale inteiro nas conversas; sem apelido usa o primeiro nome", () => {
  assert.equal(firstName(nickname.callName({ nickname: "dona maria" }, "Samir Silva")), "Dona Maria");
  assert.equal(firstName(nickname.callName({}, "Samir Silva")), "Samir");
  assert.equal(firstName(nickname.callName({ nickname: "<script>" }, "Samir Silva")), "Samir", "apelido inválido é ignorado");
});

test("WhatsApp: boas-vindas pergunta o apelido e o fluxo trata resposta, botão e comandos", () => {
  const src = read("api/whatsapp-webhook.js");
  assert.match(src, /require\("\.\/_lib\/nickname"\)/);
  assert.match(src, /store\.userName = callName\(state, store\.accountName\)/);
  assert.match(src, /state\.whatsappPendingNickname = \{ createdAt/);
  assert.match(src, /\{ id: "nick:keep", title: "Pode ser pelo nome" \}/);
  assert.match(src, /replyId === "nick:keep"/);
  assert.match(src, /const nicknameCommand = parseNicknameCommand\(rawText\);/);
  assert.match(src, /parseNicknameReply\(rawText, accountFirstName\(\)\)/);
  assert.match(src, /await clearPendingNickname\(fb, uid\);/);
  // O comando de apelido vem antes do modo e das outras respostas pendentes.
  assert.ok(src.indexOf("const nicknameCommand = parseNicknameCommand(rawText);") < src.indexOf("const workspaceCommand = parseWorkspaceCommand(rawText);"));
  for (const title of ["Pode ser pelo nome"]) assert.ok(title.length <= 20, "título de botão do WhatsApp até 20 caracteres");
});

test("app: Pulsinho do app e saudação do Início usam o apelido; campo em Configurações", () => {
  assert.match(read("api/pulsinho.js"), /name: callName\(personal\.state,/);
  const app = read("src/app.js");
  assert.match(app, /function bdNickname\(\)/);
  assert.match(app, /return bdNickname\(\) \|\| \(getUser\(\)\?\.name/);
  assert.match(app, /const firstName = bdNickname\(\) \|\| /);
  assert.match(app, /if \(newNick\) state\.nickname = newNick;\n\s+else delete state\.nickname;/);
  const html = read("src/index.html");
  assert.match(html, /<input id="settingsNicknameInput" maxlength="24" autocomplete="nickname"/);
});

test("Android instalado: barra do sistema na cor escura do app, não roxa", () => {
  const manifest = JSON.parse(read("src/manifest.json"));
  assert.equal(manifest.theme_color, "#0a1020");
  assert.equal(manifest.theme_color, manifest.background_color);
  const html = read("src/index.html");
  assert.match(html, /manifest\.json\?v=20261210/);
  assert.match(read("src/login.html"), /manifest\.json\?v=20261210/);
  // Módulos importam o app.js na MESMA versão do <script> (senão o app roda duas vezes).
  const version = html.match(/src="\/src\/app\.js\?v=(\d+)"/)[1];
  for (const file of ["src/app/xlsx-export.js", "src/app/recurring.js", "src/app/profile.js"]) {
    assert.match(read(file), new RegExp(`from "\\.\\./app\\.js\\?v=${version}"`), file);
  }
});
