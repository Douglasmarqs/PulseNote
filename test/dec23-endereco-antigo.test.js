// 23/12/2026: quem abre o endereço antigo cai em pulsenote.com.br.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { redirects } = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8"));
const legacy = redirects.filter((r) => r.has);

test("as páginas do endereço antigo vão para o domínio novo", () => {
  assert.equal(legacy.length, 3);
  for (const rule of legacy) {
    assert.deepEqual(rule.has, [{ type: "host", value: "pulse-note-5erj.vercel.app" }]);
    assert.ok(rule.destination.startsWith("https://pulsenote.com.br/"));
    assert.equal(rule.permanent, false); // dá para voltar atrás
  }
});

test("as integrações do endereço antigo não são redirecionadas", () => {
  // WhatsApp, Stripe e QStash não seguem redirecionamento.
  for (const rule of legacy) assert.doesNotMatch(rule.source, /api|\(\.\*\)|:path\*|__/);
});
