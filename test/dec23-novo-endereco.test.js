// 23/12/2026: convite discreto para pulsenote.com.br no endereço antigo.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { OFFICIAL_APP_URL, LEGACY_APP_URL } = require("../api/_lib/billing");

const src = (file) => fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
let loaded = null;
const load = () => {
  if (!loaded) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-endereco-"));
    fs.writeFileSync(path.join(dir, "new-address.mjs"), src("new-address.js"));
    loaded = import(pathToFileURL(path.join(dir, "new-address.mjs")).href);
  }
  return loaded;
};

// Um Início de mentira: só guarda se a faixa do teste e a do endereço estão lá.
function fakeHome({ trial = false } = {}) {
  const home = { trial, move: null, inserts: 0 };
  home.box = {
    querySelector: (selector) => {
      if (selector === ".tn-move") return home.move;
      if (selector === ".tn:not(.tn-move)") return home.trial ? {} : null;
      return null;
    },
    insertAdjacentHTML: () => {
      home.inserts += 1;
      const button = { addEventListener: (_, fn) => { home.close = fn; } };
      home.move = { remove: () => { home.move = null; }, querySelector: () => button };
    },
  };
  return home;
}
const memory = () => { const data = {}; return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } }; };

test("o convite só aparece no endereço antigo", async () => {
  const { createNewAddressNotice, LEGACY_HOST, NEW_APP_URL } = await load();
  assert.equal(`https://${LEGACY_HOST}`, LEGACY_APP_URL);
  assert.equal(NEW_APP_URL, `${OFFICIAL_APP_URL}/app`);
  for (const [hostname, shown] of [[LEGACY_HOST, true], ["pulsenote.com.br", false], ["www.pulsenote.com.br", false], ["localhost", false], [`x.${LEGACY_HOST}`, false]]) {
    const home = fakeHome();
    assert.equal(createNewAddressNotice({ host: () => home.box, hostname, storage: memory(), reduced: () => true }).update(), shown, hostname);
    assert.equal(Boolean(home.move), shown, hostname);
  }
});

test("fechou uma vez, não volta mais, nem ao abrir o app de novo", async () => {
  const { createNewAddressNotice, LEGACY_HOST } = await load();
  const storage = memory();
  const home = fakeHome();
  const notice = createNewAddressNotice({ host: () => home.box, hostname: LEGACY_HOST, storage, reduced: () => true });
  notice.update();
  notice.update();
  assert.equal(home.inserts, 1, "atualizar não recria a faixa");
  home.close();
  assert.equal(home.move, null);
  assert.equal(notice.update(), false);
  const again = fakeHome();
  assert.equal(createNewAddressNotice({ host: () => again.box, hostname: LEGACY_HOST, storage, reduced: () => true }).update(), false);
});

test("sem armazenamento, fechar ainda vale até sair do app", async () => {
  const { createNewAddressNotice, LEGACY_HOST } = await load();
  const blocked = { getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("bloqueado"); } };
  const home = fakeHome();
  const notice = createNewAddressNotice({ host: () => home.box, hostname: LEGACY_HOST, storage: blocked, reduced: () => true });
  assert.equal(notice.update(), true);
  home.close();
  assert.equal(notice.update(), false);
});

test("a faixa do teste grátis tem a vez", async () => {
  const { createNewAddressNotice, LEGACY_HOST } = await load();
  const home = fakeHome({ trial: true });
  const notice = createNewAddressNotice({ host: () => home.box, hostname: LEGACY_HOST, storage: memory(), reduced: () => true });
  assert.equal(notice.update(), false);
  home.trial = false;
  assert.equal(notice.update(), true);
  home.trial = true;
  notice.update();
  assert.equal(home.move, null);
  assert.match(src("trial-notice.js"), /const TRIAL_STRIP = "\.tn:not\(\.tn-move\)";/);
  assert.doesNotMatch(src("trial-notice.js"), /querySelector\("\.tn"\)/);
});

test("texto curto, link certo e ligação com o app", async () => {
  const { newAddressHtml } = await load();
  const html = newAddressHtml();
  assert.match(html, /href="https:\/\/pulsenote\.com\.br\/app"/);
  assert.match(html, /aria-label="Fechar e não mostrar mais"/);
  assert.doesNotMatch(html, /[—–]/);
  assert.match(src("app.js"), /from "\.\/new-address\.js\?v=1";/);
  assert.equal(src("app.js").match(/newAddressNotice\.update\(\);/g).length, 2);
  assert.match(src("app.js"), /force: isLocalDesignPreview && /);
  assert.match(src("sw.js"), /"\/src\/new-address\.js",/);
});
