// 23/12/2026: login do Google por dentro de pulsenote.com.br.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const conf = JSON.parse(read("vercel.json"));

test("só o domínio próprio usa o login por dentro dele", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-login-"));
  fs.writeFileSync(path.join(dir, "config.mjs"), read("src/firebase-config.js"));
  const { authDomainFor, firebaseConfig } = await import(pathToFileURL(path.join(dir, "config.mjs")).href);
  assert.equal(authDomainFor("pulsenote.com.br", true), "pulsenote.com.br");
  assert.equal(authDomainFor("pulsenote.com.br", false), "pulsenote-f99e2.firebaseapp.com", "desligado até o Google autorizar o endereço");
  for (const host of ["pulse-note-5erj.vercel.app", "www.pulsenote.com.br", "localhost", "pulsenote.com.br.golpe.com", undefined]) {
    assert.equal(authDomainFor(host, true), "pulsenote-f99e2.firebaseapp.com", String(host));
  }
  assert.equal(firebaseConfig.authDomain, "pulsenote-f99e2.firebaseapp.com");
});

test("as páginas de login do Firebase são repassadas antes da regra geral", () => {
  const sources = conf.rewrites.map((r) => r.source);
  const auth = conf.rewrites.find((r) => r.source === "/__/auth/:path*");
  assert.equal(auth.destination, "https://pulsenote-f99e2.firebaseapp.com/__/auth/:path*");
  assert.ok(sources.includes("/__/firebase/init.json"));
  assert.ok(sources.indexOf("/__/auth/:path*") < sources.indexOf("/(.*)"));
});

test("cabeçalhos: o login pode abrir no próprio site e falar com a janela que o abriu", () => {
  const order = conf.headers.map((h) => h.source);
  assert.ok(order.indexOf("/__/auth/(.*)") > order.indexOf("/(.*)"), "a regra específica vem depois e vale");
  const h = Object.fromEntries(conf.headers.find((x) => x.source === "/__/auth/(.*)").headers.map((x) => [x.key, x.value]));
  assert.equal(h["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(h["Cross-Origin-Opener-Policy"], "unsafe-none", "senão a janela do Google parece fechada e o login é cancelado");
  assert.match(h["Content-Security-Policy"], /frame-ancestors 'self'/);
});

test("o cache nunca guarda as páginas de login", () => {
  const handlers = {};
  const self = { location: { origin: "https://pulsenote.com.br" }, addEventListener: (type, fn) => { handlers[type] = fn; } };
  const start = read("src/sw.js").indexOf('self.addEventListener("fetch"');
  const code = read("src/sw.js").slice(start, read("src/sw.js").indexOf("// ── Notificações", start));
  let answered = 0;
  vm.runInNewContext(code, { self, URL, CACHE_NAME: "teste", caches: { open: async () => ({ put() {}, match: async () => null }) }, fetch: async () => ({ status: 200, clone() { return this; } }), Response });
  const ask = (url) => { answered = 0; handlers.fetch({ request: { method: "GET", url, mode: "navigate", destination: "document" }, respondWith: () => { answered += 1; } }); return answered; };
  assert.equal(ask("https://pulsenote.com.br/__/auth/handler?code=segredo"), 0);
  assert.equal(ask("https://pulsenote.com.br/__/auth/iframe"), 0);
  assert.equal(ask("https://pulsenote.com.br/app"), 1);
});
