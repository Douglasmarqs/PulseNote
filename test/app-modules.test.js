const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appModuleFiles } = require("./helpers/app-source");

const SRC = path.join(__dirname, "..", "src");
const read = (file) => fs.readFileSync(path.join(SRC, file), "utf8");

// Os módulos de src/app/ importam do app.js e o app.js importa deles. A URL
// precisa ser idêntica à do index.html (com o mesmo ?v=), senão o navegador
// carrega um SEGUNDO app.js — e com o service worker servindo do cache, um
// módulo antigo com um app.js novo derrubaria o app. Por isso todos usam a
// mesma versão, trocada junto a cada publicação.
test("módulos do app usam a mesma URL versionada do index.html", () => {
  const version = read("index.html").match(/<script type="module" src="\/src\/app\.js\?v=(\d+)"><\/script>/)?.[1];
  assert.ok(version, "index.html carrega o app.js versionado");
  const app = read("app.js");
  const files = appModuleFiles();
  assert.ok(files.length >= 3);
  for (const file of files) {
    const name = path.basename(file);
    const source = fs.readFileSync(file, "utf8");
    const specs = [...source.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1]);
    for (const spec of specs.filter((s) => /app\.js|^\.\/[^/]+\.js/.test(s) && !spec_is_shared(s))) {
      assert.match(spec, new RegExp(`\\?v=${version}$`), `${name} importa ${spec}`);
    }
    assert.ok(specs.includes(`../app.js?v=${version}`) || !/from "\.\.\/app\.js/.test(source), `${name} importa o app.js pela URL do index.html`);
    assert.ok(app.includes(`from "./app/${name}?v=${version}"`), `app.js importa ${name} com ?v=${version}`);
    // Nada roda no carregamento do módulo além de declarações: o app.js
    // ainda não terminou de inicializar nesse momento.
    assert.doesNotMatch(source, /^(?:window\.|document\.|if \(|for \(|await |[A-Za-z_$][\w$]*(?:\.[\w$]+)*\()/m, `${name} tem código solto no topo`);
  }
});

function spec_is_shared(spec) {
  // Módulos compartilhados fora de src/app/ (ex.: ../notification-prefs.js) não entram no ciclo.
  return spec.startsWith("../") && !spec.startsWith("../app.js");
}
