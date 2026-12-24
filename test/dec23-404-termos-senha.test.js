// 23/12/2026: 404 de verdade, /termos e avisos da recuperação de senha.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const conf = JSON.parse(read("vercel.json"));

// Imita a comparação da Vercel (exata, com barra final contando) para os
// formatos usados no vercel.json: ":nome*", ":nome(a|b)" e "(.*)".
function matches(source, url) {
  const pattern = source
    .replace(/[\\.]/g, "\\$&").replace(/\(\\\.\*\)/g, "(.*)")
    .replace(/\/:\w+\*/g, "(?:/(.+))?")
    .replace(/:\w+\(([^)]*)\)/g, "($1)");
  return new RegExp(`^${pattern}$`).test(url);
}
const rewrite = (url) => conf.rewrites.find((r) => matches(r.source, url))?.destination;
// Regras com "has" só valem no host indicado (o endereço antigo).
const OLD_HOST = "pulse-note-5erj.vercel.app";
const redirect = (url, host = "pulsenote.com.br") => conf.redirects
  .find((r) => (r.has || []).every((h) => h.type === "host" && h.value === host) && matches(r.source, url))?.destination;

test("endereço desconhecido não vira a página inicial", () => {
  for (const url of ["/nao-existe", "/app/nao-existe", "/loginn", "/wp-login.php", "/__/outra-coisa"]) {
    assert.equal(rewrite(url), undefined, url);
    assert.equal(redirect(url), undefined, url);
  }
  // A Vercel serve o 404.html da raiz com o código 404.
  assert.equal(conf.outputDirectory, ".");
  const page = read("404.html");
  assert.match(page, /<h1[^>]*>Página não encontrada<\/h1>/);
  assert.match(page, /name="robots" content="noindex/);
  assert.match(page, /href="\/"/);
  assert.doesNotMatch(page, /—/);
  // A página aparece em qualquer profundidade: só caminhos a partir da raiz.
  assert.doesNotMatch(page, /(?:href|src)="(?![/#])/);
});

test("as rotas que o app usa continuam funcionando", () => {
  const routes = {
    "/": "/src/index.html", "/app": "/src/index.html", "/login": "/src/login.html", "/admin": "/src/console.html",
    "/forgot-password": "/src/forgot-password.html", "/privacy": "/src/privacy.html", "/manifest.json": "/src/manifest.json",
    "/sw.js": "/src/sw.js", "/notifications.js": "/src/notifications.js", "/favicon.ico": "/src/favicon.ico",
    "/robots.txt": "/src/robots.txt", "/sitemap.xml": "/src/sitemap.xml", "/llms.txt": "/src/llms.txt",
    "/icons/icon-192.png": "/src/icons/$1",
    "/__/auth/handler": "https://pulsenote-f99e2.firebaseapp.com/__/auth/:path*",
    "/__/firebase/init.json": "https://pulsenote-f99e2.firebaseapp.com/__/firebase/init.json",
    "/api/finance-forecast": "/api/pulsinho?mode=forecast",
  };
  for (const [url, destination] of Object.entries(routes)) {
    assert.equal(rewrite(url), destination, url);
    assert.equal(redirect(url), undefined, url);
    if (destination.startsWith("/src/") && !destination.includes("$")) assert.ok(fs.existsSync(path.join(ROOT, destination)), destination);
  }
  for (const page of ["app", "login", "admin", "forgot-password", "privacy"]) assert.equal(redirect(`/${page}/`), "/:page", page);
  // Webhooks: nenhum redirecionamento, em nenhum formato do endereço.
  for (const url of ["/api/whatsapp-webhook", "/api/stripe-webhook", "/api/send-reminders"]) {
    assert.ok(fs.existsSync(path.join(ROOT, `${url}.js`)), url);
    for (const host of ["pulsenote.com.br", OLD_HOST]) {
      assert.equal(redirect(url, host), undefined, `${host}${url}`);
      assert.equal(redirect(`${url}/`, host), undefined, `${host}${url}/`);
    }
  }
});

test("/api/ que não existe responde 404 em JSON, em qualquer método", async () => {
  for (const url of ["/api", "/api/", "/api/nao-existe", "/api/a/b"]) assert.equal(rewrite(url), "/api/usage-event?mode=not-found", url);
  const handler = require("../api/usage-event");
  for (const method of ["GET", "POST", "DELETE"]) {
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ method, headers: {}, query: { mode: "not-found" } }, res);
    assert.equal(res.code, 404, method);
    assert.deepEqual(res.body, { error: "not_found" });
  }
  // O plano gratuito da Vercel aceita no máximo 12 funções.
  assert.ok(fs.readdirSync(path.join(ROOT, "api")).filter((name) => name.endsWith(".js")).length <= 12);
});

test("/terms e /termos levam aos termos de verdade", () => {
  for (const url of ["/terms", "/termos"]) assert.equal(redirect(url), "/privacy#termos", url);
  assert.equal(redirect("/termos/"), "/:page");
  assert.match(read("src/privacy.html"), /<h2 id="termos">/);
});

// Roda o trecho real de src/auth.js com uma tela de mentira.
async function askReset(code) {
  const source = read("src/auth.js");
  const start = source.indexOf("const RESET_HIDDEN_ERRORS");
  assert.ok(start > 0);
  const els = { forgotEmail: { value: " a@b.com " }, stepEmail: { hidden: false }, stepSuccess: { hidden: true } };
  let submit;
  els.forgotForm = { addEventListener: (_, fn) => { submit = fn; } };
  const out = { error: "", loading: null };
  vm.runInNewContext(source.slice(start), {
    document: { getElementById: (id) => els[id] },
    window: { location: { origin: "https://pulsenote.com.br" } },
    console: { error() {} },
    auth: {},
    markDeviceAsKnown() {},
    hideError() { out.error = ""; },
    showError(_, message) { out.error = message; },
    setLoading(_, on) { out.loading = on; },
    sendPasswordResetEmail: async () => { if (code) throw Object.assign(new Error(code), { code }); },
  });
  await submit({ preventDefault() {} });
  return { ...out, sent: els.stepSuccess.hidden === false, form: els.stepEmail.hidden === false };
}

test("recuperar senha: conta inexistente é igual a envio normal", async () => {
  const ok = await askReset();
  assert.equal(ok.sent, true);
  for (const code of ["auth/user-not-found", "auth/user-disabled"]) assert.deepEqual(await askReset(code), ok, code);
});

test("recuperar senha: quando o e-mail não saiu, a tela diz o motivo e deixa tentar de novo", async () => {
  const cases = {
    "auth/network-request-failed": /Sem conexão/,
    "auth/too-many-requests": /Muitas tentativas/,
    "auth/unauthorized-continue-uri": /Abra pulsenote\.com\.br/,
    "auth/invalid-email": /e-mail válido/,
    "auth/internal-error": /Não foi possível enviar/,
  };
  for (const [code, message] of Object.entries(cases)) {
    const out = await askReset(code);
    assert.match(out.error, message, code);
    assert.doesNotMatch(out.error, /auth\/|—/, code);
    assert.deepEqual([out.sent, out.form, out.loading], [false, true, false], code);
  }
});
