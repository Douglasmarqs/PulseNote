// Temas Claro, Órbita e Brisa do mar (app, páginas de entrada e painel),
// sem o roxo padrão de antes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const app = appSource();
const html = read("src/index.html");
const themes = read("src/themes.css");

// Matiz (0–360), saturação e luminosidade de um #rrggbb.
function hsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  return { h, s, l };
}

test("app: escolhas Claro, Órbita e Brisa do mar; temas antigos viram Órbita", () => {
  assert.match(app, /THEME_CHOICES = \["light", ?"orbita", ?"brisa"\]/);
  assert.match(app, /aurora|eclipse/, "migração dos nomes antigos continua no app");
  for (const file of ["src/index.html", "src/login.html", "src/forgot-password.html"]) {
    const page = read(file);
    assert.match(page, /(\w+) === "aurora" \|\| \1 === "eclipse" \|\| \1 === "dark"\) \1 = "orbita";/, `${file}: aurora/eclipse/dark migram`);
    assert.match(page, /var resolved = \((\w+) === "light" \|\| \1 === "orbita" \|\| \1 === "brisa"\) \? \1 : \(\w+ \? "orbita" : "light"\);/, file);
  }
  for (const choice of ["light", "orbita", "brisa", "system"]) assert.match(html, new RegExp(`data-theme-choice="${choice}"`));
  assert.doesNotMatch(html, /data-theme-choice="(aurora|eclipse|dark)"/);
});

test("themes.css carrega por último e define a paleta de cada tema", () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.match(links.at(-1), /^\/src\/themes\.css\?v=\d+$/);
  for (const file of ["src/login.html", "src/forgot-password.html"]) assert.match(read(file), /\/src\/themes\.css\?v=\d+/, file);
  assert.match(themes, /:root, :root\[data-theme="light"\] \{[^}]*?--pn-acc: #2b3fd6;\s*--pn-acc-2: #7feaf0;/);
  assert.match(themes, /:root\[data-theme="orbita"\] \{[\s\S]*?--pn-acc: #2b3fd6;\s*--pn-acc-2: #7feaf0;/);
  assert.match(themes, /:root\[data-theme="brisa"\] \{[\s\S]*?--pn-acc: #6b3fd1;\s*--pn-acc-2: #cdebfa;/);
  assert.match(read("src/sw.js"), /"\/src\/themes\.css"/);
});

test("nenhum roxo fixo sobra nas folhas do app (só cores de categoria e de dados)", () => {
  // Ficam de propósito: cor "roxa" das notas e categorias, o plano violeta,
  // a etiqueta antiga de prioridade, as cores por posição dos cartões de
  // resumo e as miniaturas dos temas.
  const keep = /--purple|--note-purple|pc-accent-violet|priority-Alta|st-theme-prev|overview-card/;
  const found = [];
  for (const file of fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".css"))) {
    if (file === "themes.css" || file === "console-themes.css") continue;
    read(`src/${file}`).split("\n").forEach((line, i) => {
      if (keep.test(line)) return;
      for (const [hex] of line.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        const { h, s, l } = hsl(hex);
        if (h >= 245 && h <= 290 && s > 0.55 && l > 0.3 && l < 0.8) found.push(`${file}:${i + 1} ${hex}`);
      }
    });
  }
  assert.deepEqual(found, []);
  assert.doesNotMatch(read("src/web.css") + read("src/boards.css") + read("src/styles.css"), /#5046f7/i);
});

test("painel: mesma paleta, tema salvo 'dark' vira Órbita e Ajustes oferece os quatro", () => {
  const console_ = read("src/console.html");
  const css = read("src/console-themes.css");
  const links = [...console_.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.match(links.at(-1), /^\/src\/console-themes\.css\?v=\d+$/, "temas do painel carregam por último");
  assert.doesNotMatch(console_, /\/src\/themes\.css/, "o painel não usa o themes.css do app (nomes colidem)");
  assert.match(css, /--pn-acc:#2b3fd6;--pn-acc-2:#7feaf0;/);
  assert.match(css, /--pa-t90:color-mix\(in srgb,var\(--pn-acc\) 90%,#fff\)/);
  assert.match(css, /:root,:root\[data-theme=orbita\]\{color-scheme:dark;\s*--bg:#0a0a12;/);
  assert.match(css, /:root\[data-theme=brisa\]\{color-scheme:dark;\s*--pn-acc:#6b3fd1;--pn-acc-2:#cdebfa;\s*--bg:#12122e;/);

  const init = read("src/console/theme-init.js");
  assert.match(init, /if\(t==="dark"\)\{t="orbita"/);
  assert.match(init, /t==="light"\|\|t==="orbita"\|\|t==="brisa"/);
  const core = read("src/console/core.js");
  assert.match(core, /function applyTheme\(t\)\{if\(t==="dark"\)t="orbita";/);
  assert.match(core, /const next=curTheme\(\)==="light"\?darkPick\(\):"light";/);
  assert.doesNotMatch(core, /#7b68ee|#a85fd0/);
  const pages = read("src/console/admin-pages.js");
  assert.match(pages, /\[\["light","Claro"\],\["orbita","Órbita"\],\["brisa","Brisa do mar"\],\["auto","Automático"\]\]/);
  assert.doesNotMatch(pages, /#8b74ff/);
});
