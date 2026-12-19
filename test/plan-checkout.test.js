"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { appSource } = require("./helpers/app-source");
const { buildPixCode } = require("../api/_lib/pixCode");

const src = (file) => fs.readFileSync(path.join(__dirname, "../src", file), "utf8");

// O projeto é CommonJS e os módulos do app são ES: copia como .mjs,
// trocando os caminhos dos imports pelos arquivos copiados.
let loaded = null;
const load = () => {
  if (!loaded) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-checkout-"));
    fs.writeFileSync(path.join(dir, "qrcode.mjs"), src("vendor/qrcode.js"));
    fs.writeFileSync(path.join(dir, "plan-cards.mjs"), src("plan-cards.js"));
    const checkout = src("plan-checkout.js")
      .replace('from "./vendor/qrcode.js"', 'from "./qrcode.mjs"')
      .replace('from "./plan-cards.js"', 'from "./plan-cards.mjs"');
    fs.writeFileSync(path.join(dir, "plan-checkout.mjs"), checkout);
    loaded = Promise.all([
      import(pathToFileURL(path.join(dir, "plan-checkout.mjs")).href),
      import(pathToFileURL(path.join(dir, "plan-cards.mjs")).href),
      import(pathToFileURL(path.join(dir, "qrcode.mjs")).href),
    ]);
  }
  return loaded;
};

test("QR do Pix: gerado no aparelho, com correção Q e só o código de pagamento", async () => {
  const [{ pixQrSvg }, , { default: qrcode }] = await load();
  const code = buildPixCode({ key: "pagamentos@exemplo.com", name: "PulseNote", city: "Sao Paulo", amountCents: 1990, txid: "PNabc123" });
  const svg = pixQrSvg(code);
  assert.match(svg, /^<svg class="pk-qr-svg" viewBox="-2 -2 (\d+) \1"/);
  assert.match(svg, /role="img" aria-label="QR Code do Pix"/);
  // O desenho tem exatamente os módulos escuros do QR desse código.
  const qr = qrcode(0, "Q");
  qr.addData(code, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let dark = 0;
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) dark += 1;
  assert.equal((svg.match(/h1v1h-1z/g) || []).length, dark);
  assert.ok(svg.includes(`viewBox="-2 -2 ${n + 4} ${n + 4}"`));
  // Nada do código vai como texto para fora: o QR é só desenho.
  assert.ok(!svg.includes("pagamentos@exemplo.com"));
});

test("plano sem preço no cartão continua assinável quando o Pix está ligado", async () => {
  const [, pc] = await load();
  const plan = { id: "pro", name: "Pro", priceCents: 1990, checkoutAvailable: false, checkoutAvailableYear: false };
  assert.match(pc.renderPlanCard(plan, { interval: "month" }), /disabled>Em breve</);
  const html = pc.renderPlanCard(plan, { interval: "month", altPay: true });
  assert.match(html, /data-plan-choose="pro" >Assinar Pro</);
  // Plano gratuito e plano atual seguem desligados.
  assert.match(pc.renderPlanCard({ id: "free", name: "Grátis", priceCents: 0 }, { altPay: true }), /disabled>Plano gratuito</);
  assert.match(pc.renderPlanCard(plan, { currentPlanId: "pro", altPay: true }), /disabled>.*Seu plano atual</);
  assert.match(pc.PLAN_FAQ.map((item) => item.join(" ")).join(" "), /Pix com QR Code/);
});

test("app: assinar abre o fluxo novo (escolher → pagar → Pix → pronto)", () => {
  const app = appSource();
  assert.match(app, /import \{ createPlanCheckout \} from "\.\/plan-checkout\.js\?v=3";/);
  assert.match(app, /const planCheckout = createPlanCheckout\(\{\s*api: billingApi,/);
  // "Assinar" no cartão vai direto à forma de pagamento; o selo do plano abre o passo 1.
  assert.match(app, /function choosePlan\(planId, button\) \{[\s\S]*?openPlanCheckout\(\{ planId, step: "pay" \}\)/);
  assert.match(app, /"#profilePlanChip, \[data-open-plans\]"\)\) \{ openPlanCheckout\(\{ step: "choose" \}\); return; \}/);
  assert.match(app, /closest\?\.\("#billingCompareBtn"\)\) \{ openPlansSheet\(\); return; \}/);
  // A consulta do pagamento vai como parâmetro, não dentro do nome da ação.
  assert.match(app, /async function billingApi\(action, method = "GET", body, query = null\)/);
  assert.match(src("plan-checkout.js"), /api\("charge-status", "GET", null, \{ id: pix\.chargeId \}\)/);
  // Estado vindo do servidor.
  assert.match(app, /methods: data\.payment\?\.methods \|\| \{\}, pendingCheckout: data\.pendingCheckout \|\| null, history: Array\.isArray\(data\.history\)/);
});

test("app: Pix em aberto, renovação, histórico, boleto e aviso de vencimento", () => {
  const app = appSource();
  const html = src("index.html");
  assert.match(html, /<div class="pk-settings pc-scope" id="billingExtras" hidden aria-live="polite"><\/div>/);
  assert.match(html, /href="\/src\/plan-checkout\.css\?v=\d+"/);
  assert.match(app, /function renderBillingExtras\(\) \{/);
  assert.match(app, /Pix aguardando pagamento/);
  assert.match(app, /data-billing-pending>Ver código</);
  // Renovação só para quem pagou por Pix/boleto (cartão renova sozinho) e até 7 dias antes.
  assert.match(app, /sub\.provider !== "stripe" && !sub\.trial && sub\.validUntil/);
  assert.match(app, /left >= 0 && left <= 7 && payable && !pending/);
  assert.match(app, /data-billing-renew="\$\{escapeHtml\(plan\.id\)\}">Renovar agora</);
  assert.match(app, /billing === "boleto"\) showToast\("Boleto gerado! O plano é liberado quando o banco compensar \(até 2 dias úteis\)\."\)/);
  // Clique no aviso de renovação (push) abre Configurações → Plano.
  assert.match(app, /if \(String\(itemId\)\.startsWith\("billing:"\)\) \{\s*openSettingsSection\("plano"\);/);
  // A data do histórico aceita data e hora ISO.
  assert.match(app, /function billingFullDate\(iso\) \{\s*const \[year, month, day\] = String\(iso \|\| ""\)\.slice\(0, 10\)/);
});

test("offline: arquivos do pagamento entram no cache do app", () => {
  const sw = src("sw.js");
  for (const file of ["/src/plan-checkout.css", "/src/plan-checkout.js", "/src/vendor/qrcode.js"]) assert.ok(sw.includes(`"${file}"`), file);
  const vendor = src("vendor/qrcode.js");
  assert.match(vendor, /export default qrcode;\s*$/);
  assert.match(vendor, /MIT/);
});
