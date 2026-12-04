// O app do navegador é o src/app.js mais os módulos de src/app/ (divididos
// a partir dele). Testes que procuram trechos do app leem tudo junto, na
// ordem: app.js primeiro, depois os módulos em ordem alfabética.
const fs = require("node:fs");
const path = require("node:path");

const SRC = path.join(__dirname, "..", "..", "src");

function appModuleFiles() {
  const dir = path.join(SRC, "app");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith(".js")).sort().map((name) => path.join(dir, name));
}

function appSource() {
  return [path.join(SRC, "app.js"), ...appModuleFiles()].map((file) => fs.readFileSync(file, "utf8")).join("\n");
}

module.exports = { appSource, appModuleFiles };
