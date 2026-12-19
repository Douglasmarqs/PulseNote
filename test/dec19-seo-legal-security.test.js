// 19/12/2026: listas de SEO, jurídico e segurança — só o que faltava.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { hitRateLimit } = require("../api/_lib/rateLimit");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const DOMAIN = "https://pulse-note-5erj.vercel.app";

function fakeDb() {
  const docs = new Map();
  return {
    docs,
    collection: (name) => ({ doc: (id) => ({ key: `${name}/${id}` }) }),
    runTransaction: async (fn) => fn({
      get: async (ref) => ({ exists: docs.has(ref.key), data: () => docs.get(ref.key) }),
      set: (ref, value) => docs.set(ref.key, value),
    }),
  };
}

test("limite de frequência: bloqueia depois do teto e libera na janela seguinte", async () => {
  const db = fakeDb();
  const opts = { limit: 3, windowMs: 60_000 };
  for (let i = 0; i < 3; i += 1) assert.equal((await hitRateLimit(db, "billing_u1", { ...opts, now: 1_000 + i })).ok, true);
  const blocked = await hitRateLimit(db, "billing_u1", { ...opts, now: 2_000 });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfter >= 1 && blocked.retryAfter <= 60);
  // Outra conta não é afetada.
  assert.equal((await hitRateLimit(db, "billing_u2", { ...opts, now: 2_000 })).ok, true);
  // Janela nova: libera.
  assert.equal((await hitRateLimit(db, "billing_u1", { ...opts, now: 61_500 })).ok, true);
  // Chave com caracteres estranhos vira id seguro.
  await hitRateLimit(db, "x/../y", { ...opts, now: 1 });
  assert.ok([...db.docs.keys()].includes("rateLimits/x____y"));
});

test("limite de frequência: se o banco falhar, o pedido segue", async () => {
  const db = { collection: () => ({ doc: () => ({}) }), runTransaction: async () => { throw new Error("down"); } };
  const original = console.error; console.error = () => {};
  try { assert.equal((await hitRateLimit(db, "k", { limit: 1, windowMs: 1000 })).ok, true); }
  finally { console.error = original; }
});

test("cobrança e espaços compartilhados usam o limite (429 com texto amigável no app)", () => {
  const billing = read("api/billing.js");
  assert.match(billing, /hitRateLimit\(firebase\.firestore\(\), `billing_\$\{user\.uid\}`/);
  const spaces = read("api/finance-spaces.js");
  assert.match(spaces, /`fsinvite_\$\{decoded\.uid\}`/);
  assert.match(read("src/app.js"), /too_many_requests: "Muitas tentativas seguidas/);
  assert.match(read("src/plan-checkout.js"), /code === "too_many_requests"/);
});

test("robots, sitemap e llms.txt existem e são servidos na raiz", () => {
  const robots = read("src/robots.txt");
  assert.match(robots, new RegExp(`Sitemap: ${DOMAIN}/sitemap.xml`));
  assert.match(robots, /Disallow: \/api\//);
  assert.match(robots, /Disallow: \/admin/);
  assert.doesNotMatch(robots, /Disallow: \/src\//); // CSS/JS precisam ser lidos para renderizar
  const sitemap = read("src/sitemap.xml");
  for (const page of ["/", "/login", "/privacy"]) assert.ok(sitemap.includes(`<loc>${DOMAIN}${page}</loc>`), page);
  assert.match(read("src/llms.txt"), /^# PulseNote/);
  const vercel = JSON.parse(read("vercel.json"));
  for (const file of ["robots.txt", "sitemap.xml", "llms.txt"]) {
    assert.ok(vercel.rewrites.some((r) => r.source === `/${file}` && r.destination === `/src/${file}`), file);
  }
  // As regras específicas vêm antes do "tudo vai para o app".
  const catchAll = vercel.rewrites.findIndex((r) => r.source === "/(.*)");
  assert.ok(vercel.rewrites.findIndex((r) => r.source === "/robots.txt") < catchAll);
});

test("páginas públicas: descrição, canonical, Open Graph, um único H1", () => {
  for (const [file, pathName] of [["src/index.html", "/"], ["src/login.html", "/login"], ["src/privacy.html", "/privacy"]]) {
    const html = read(file);
    assert.ok(html.includes(`<link rel="canonical" href="${DOMAIN}${pathName}"/>`), file);
    assert.match(html, /<meta name="description" content="[^"]{60,}"\/>/, file);
    assert.match(html, /<meta property="og:image" content="https:\/\/pulse-note-5erj\.vercel\.app\/icons\/og-image\.jpg"\/>/, file);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image"\/>/, file);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, file);
  }
  for (const file of ["src/index.html", "src/login.html"]) {
    const ld = read(file).match(/<script type="application\/ld\+json">(.+?)<\/script>/);
    assert.ok(ld, file);
    const data = JSON.parse(ld[1]);
    assert.equal(data["@type"], "WebApplication");
    assert.equal(data.aggregateRating, undefined); // nada de avaliação inventada
  }
  assert.match(read("src/forgot-password.html"), /<meta name="robots" content="noindex, follow"\/>/);
  assert.equal((read("src/forgot-password.html").match(/<h1[\s>]/g) || []).length, 1);
  const og = fs.statSync(path.join(__dirname, "../src/icons/og-image.jpg"));
  assert.ok(og.size < 120_000, "imagem de compartilhamento comprimida");
});

test("privacidade: cancelamento/reembolso (CDC art. 49), cookies e bases legais", () => {
  const html = read("src/privacy.html");
  assert.match(html, /<h2 id="reembolso">Cancelamento e reembolso<\/h2>/);
  assert.match(html, /art\. 49 do Código de Defesa do Consumidor/);
  assert.match(html, /Configurações → Plano e cobrança → <em>Gerenciar pagamento e assinatura<\/em>/);
  assert.match(html, /<h2 id="cookies">Cookies e armazenamento no aparelho<\/h2>/);
  assert.match(html, /não usa cookies de publicidade/);
  assert.match(html, /execução do contrato/);
  assert.match(html, /ANPD/);
  assert.match(html, /<a href="#reembolso">/);
  assert.match(html, /<a href="#cookies">/);
});

test("nenhum script de rastreamento de terceiros nas páginas", () => {
  for (const file of ["src/index.html", "src/login.html", "src/privacy.html", "src/forgot-password.html"]) {
    assert.doesNotMatch(read(file), /googletagmanager|google-analytics|gtag\(|fbq\(|hotjar|clarity\.ms/, file);
  }
});
