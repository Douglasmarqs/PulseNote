// 22/12/2026: domínio próprio, pulsenote.com.br.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { OFFICIAL_APP_URL, LEGACY_APP_URL, returnOrigin, createCheckout, createPortal, createBoletoCheckout, createChargeCheckout } = require("../api/_lib/billing");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function fakeFirebase(docs) {
  const doc = (key) => ({
    id: key.split("/")[1],
    get: async () => ({ exists: key in docs, data: () => docs[key] }),
    set: async (value, options) => { docs[key] = options?.merge ? { ...docs[key], ...value } : value; },
    update: async (value) => { docs[key] = { ...docs[key], ...value }; },
  });
  const query = { where: () => query, limit: () => query, get: async () => ({ docs: [], empty: true }) };
  const db = { collection: (name) => ({ doc: (id = "novo_1") => doc(`${name}/${id}`), where: () => query }) };
  return { firestore: () => db };
}

test("páginas públicas apontam só para o domínio novo", () => {
  assert.equal(OFFICIAL_APP_URL, "https://pulsenote.com.br");
  for (const file of ["src/index.html", "src/login.html", "src/privacy.html", "src/forgot-password.html", "src/sitemap.xml", "src/robots.txt", "src/llms.txt"]) {
    const text = read(file);
    assert.doesNotMatch(text, /pulse-note-5erj/, file);
    assert.match(text, /https:\/\/pulsenote\.com\.br\//, file);
  }
});

test("só os dois endereços do PulseNote valem como volta do pagamento", () => {
  assert.equal(returnOrigin({ headers: { origin: OFFICIAL_APP_URL } }), OFFICIAL_APP_URL);
  assert.equal(returnOrigin({ headers: { origin: LEGACY_APP_URL } }), LEGACY_APP_URL);
  for (const origin of ["https://pulsenote.com.br.golpe.com", "http://pulsenote.com.br", "https://golpe.com", "null", "", undefined]) {
    assert.equal(returnOrigin({ headers: { origin } }), OFFICIAL_APP_URL, String(origin));
  }
  assert.equal(returnOrigin({}), OFFICIAL_APP_URL);
});

test("cartão, boleto, cobrança e portal voltam para o endereço de onde a pessoa saiu", async () => {
  const realFetch = global.fetch;
  const realKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_x";
  let body;
  global.fetch = async (url, init) => { body = new URLSearchParams(init.body); return { ok: true, json: async () => ({ id: "cs_1", url: "https://checkout.stripe.com/c/cs_1" }) }; };
  try {
    for (const origin of [OFFICIAL_APP_URL, LEGACY_APP_URL]) {
      const user = { uid: "u1", email: "", returnOrigin: origin };
      const firebase = fakeFirebase({
        "adminPlans/pro": { name: "Pro", active: true, priceCents: 2990, yearlyPriceCents: 29900, currency: "BRL", billingInterval: "month", stripePriceId: "price_1", stripePriceIdYear: "price_2" },
        "billingCustomers/u1": { stripeCustomerId: "cus_1" },
        "adminCharges/cobranca1": { uid: "u1", status: "manual_pending", amountCents: 2990 },
        "systemConfig/global": { payment: { methods: { card: true, boleto: true } } },
      });
      await createCheckout(firebase, user, "pro", "month");
      assert.ok(body.get("success_url").startsWith(`${origin}/app?billing=success`));
      assert.equal(body.get("cancel_url"), `${origin}/app?billing=cancelled`);
      await createBoletoCheckout(firebase, user, "pro");
      assert.equal(body.get("success_url"), `${origin}/app?billing=boleto`);
      await createChargeCheckout(firebase, user, "cobranca1");
      assert.equal(body.get("success_url"), `${origin}/app?billing=charge_success`);
      await createPortal(firebase, user);
      assert.equal(body.get("return_url"), `${origin}/app`);
    }
  } finally {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = realKey;
  }
});

test("a API de cobrança passa o endereço de volta adiante", () => {
  assert.match(read("api/billing.js"), /returnOrigin: returnOrigin\(req\)/);
});
