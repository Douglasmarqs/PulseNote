// Lista "16 detalhes": o que é medível no código fica travado aqui.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const css = fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".css")).map((f) => [f, read(`src/${f}`)]);

test("sombra usa a cor do fundo do tema, sem preto puro", () => {
  for (const [file, text] of css) {
    assert.doesNotMatch(text, /box-shadow:[^;}]*rgba\(0, ?0, ?0/, file);
  }
  const themes = read("src/themes.css");
  assert.equal((themes.match(/--pn-sh: \d+ \d+ \d+;/g) || []).length, 3); // Claro, Órbita, Brisa
  assert.match(read("src/console-themes.css"), /--sh:\d+ \d+ \d+;/);
});

test("contorno do teclado: linha cheia na cor do tema, app e painel", () => {
  const themes = read("src/themes.css");
  assert.equal((themes.match(/--pn-ring: #/g) || []).length, 3);
  assert.match(themes, /:focus-visible \{\s*outline: 2px solid var\(--pn-ring\) !important/);
  assert.match(read("src/console.css"), /:focus-visible\{outline:2px solid var\(--brand-ink\)/);
});

test("botões curtos ficam numa linha; nada de letra fina; zero cortado nos códigos", () => {
  assert.match(read("src/finance-v2.css"), /\.bb-link, \.bs-btn, \.bf-ask-chip \{ white-space: nowrap; \}/);
  assert.match(read("src/plan-cards.css"), /\.pc-interval button, \.pc-interval em \{ white-space: nowrap; \}/);
  for (const [file, text] of css) assert.doesNotMatch(text, /font-weight:\s*(?:[123]00|lighter)\b/, file);
  assert.match(read("src/themes.css"), /code, \.settings-code-input \{ font-variant-numeric: slashed-zero; \}/);
});

test("lembrete diz quanto falta, igual no app e no servidor", () => {
  const pick = (file) => {
    const src = read(file);
    const start = src.indexOf("function whenLabel(");
    const code = src.slice(start, src.indexOf("\n}\n", start) + 2);
    return [code, vm.runInNewContext(`(${code})`)];
  };
  const [a, label] = pick("src/notifications.js");
  const [b] = pick("api/send-reminders.js");
  assert.equal(a, b);
  assert.equal(label(14.6, "venceu"), "em 15 min");
  assert.equal(label(0.2, "venceu"), "agora");
  assert.equal(label(-12, "começou"), "começou há 12 min");
  assert.equal(label(120, "venceu"), "em 2 h");
  assert.equal(label(90, "venceu"), "em 1 h 30 min");
  assert.equal(label(1439.8, "venceu"), "em 1 dia");
  for (const file of ["src/notifications.js", "api/send-reminders.js"]) assert.doesNotMatch(read(file), /(Tarefa|Compromisso) em breve/);
});

test("bloqueio por excesso de tentativas informa os minutos", () => {
  const app = read("src/app.js");
  const start = app.indexOf("function pnWaitText(");
  const wait = vm.runInNewContext(`(${app.slice(start, app.indexOf("\n}\n", start) + 2)})`);
  assert.equal(wait({ retryAfter: 40 }), "Muitas tentativas seguidas. Espere 1 minuto e tente de novo.");
  assert.equal(wait({ retryAfter: 400 }), "Muitas tentativas seguidas. Espere 7 minutos e tente de novo.");
  assert.match(app, /retryAfter: Number\(response\.headers/);
  assert.match(read("src/forgot-password.html"), /o link vale por 1 hora/);
});

test("notificações: fundo e painel saem juntos", () => {
  const boards = read("src/boards.css");
  assert.match(boards, /\.bd-notif\.is-leaving \.bd-notif-backdrop \{ animation: bdNotifFade \.19s/);
  assert.match(boards, /\.bd-notif\.is-leaving \.bd-notif-panel \{ animation: bdNotifOut \.19s/);
  assert.match(read("src/app.js"), /panel\.classList\.add\("is-leaving"\)/);
});

test("link compartilhado mostra o que o app faz", () => {
  for (const file of ["src/index.html", "src/login.html"]) {
    assert.match(read(file), /property="og:title" content="PulseNote: tarefas, notas e finanças num só lugar"/, file);
  }
  assert.match(read("src/index.html"), /<title>PulseNote: tarefas, notas e finanças num só lugar<\/title>/);
});

test("sombra dos cartões não é serrada pela tela nem pelo carrossel", () => {
  assert.match(read("src/mobile.css"), /\.view \{ overflow-x: visible; \}/);
  assert.match(read("src/boards.css"), /html, body \{ overflow-x: clip; \}/);
  assert.match(read("src/boards.css"), /\.bd-kpis \{ display: flex; overflow-x: auto; gap: 10px; margin: -6px -16px -24px; padding: 6px 16px 24px;/);
});
