"use strict";

// Novo painel de administração (src/console.html): estrutura, rotas,
// prévia fictícia isolada e ausência de números ou nomes inventados.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const CLASSIC = ["core", "data", "pages", "people", "money", "admin-pages", "actions"];
const html = read("src/console.html");
const scripts = Object.fromEntries(CLASSIC.map((name) => [name, read(`src/console/${name}.js`)]));
const boot = read("src/console/boot.js");
const all = [...Object.values(scripts), boot].join("\n");

test("console.html carrega todos os scripts na ordem certa e eles existem", () => {
  const srcs = [...html.matchAll(/<script[^>]+src="([^"?]+)/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ["/src/console/theme-init.js", ...CLASSIC.map((n) => `/src/console/${n}.js`), "/src/console/boot.js"]);
  for (const src of srcs) assert.ok(fs.existsSync(path.join(root, src)), src);
  assert.match(html, /<script type="module" src="\/src\/console\/boot\.js/);
  // CSP só permite scripts do próprio site: nada de script embutido.
  const openTags = html.match(/<script\b[^>]*>/gi) || [];
  assert.ok(openTags.every((tag) => /\bsrc="/.test(tag)), "todo <script> precisa ter src");
});

test("scripts clássicos dividem o escopo global sem declarações repetidas", () => {
  for (const [name, code] of Object.entries(scripts)) new vm.Script(code, { filename: `${name}.js` });
  // Juntos num único corpo: let/const repetidos no topo dariam SyntaxError.
  assert.doesNotThrow(() => new vm.Script(Object.values(scripts).join("\n;\n")));
  const tops = Object.values(scripts).join("\n").match(/^(?:async )?function [\w$]+|^(?:const|let|var) [\w$]+/gm) || [];
  const names = tops.map((line) => line.split(/\s+/).pop());
  const dupes = names.filter((name, index) => names.indexOf(name) !== index);
  assert.deepEqual(dupes, []);
});

test("todo ícone usado existe no sprite", () => {
  const sprite = new Set([...html.matchAll(/id="i-([\w-]+)"/g)].map((m) => m[1]));
  const used = new Set([...all.matchAll(/\bic\(\s*["']([\w-]+)["']/g)].map((m) => m[1]));
  for (const name of ["copy", "rocket", "mail", "trash", "logout", "command", "pause", "play"]) if (all.includes(`"${name}"`)) used.add(name);
  const missing = [...used].filter((name) => !sprite.has(name));
  assert.deepEqual(missing, []);
});

test("nenhum dado inventado do modelo ficou no painel real", () => {
  const banned = [/Lucas/, /exemplo\.com/, /Tavily 312/, /CITIES/, /R\$ 26,40/, /38% viram/, /Math\.random\(\)\s*\*\s*\d+\s*\)\s*\+\s*\d+.*(?:online|users)/i];
  for (const pattern of banned) assert.doesNotMatch(all + html, pattern, String(pattern));
  // Nenhum e-mail pessoal fixo no cliente.
  assert.doesNotMatch(all + html, /[\w.+-]+@(?:gmail|hotmail|outlook|yahoo)\.com/i);
});

test("prévia fictícia só liga com ?designPreview=1 em localhost ou prévia do projeto", () => {
  const data = scripts.data;
  assert.match(data, /designPreview"\)==="1"/);
  assert.match(data, /localhost\|127\\\.0\\\.0\\\.1/);
  assert.match(data, /if\(PREVIEW\)return AUTH\.previewRequest/);
  assert.match(boot, /if \(PREVIEW\)|PREVIEW\s*\?/);
});

test("rotas: /admin abre o novo painel e /admin/classico o antigo, ambos protegidos", () => {
  const vercel = JSON.parse(read("vercel.json"));
  const rw = (source) => vercel.rewrites.find((r) => r.source === source)?.destination;
  assert.equal(rw("/admin"), "/src/console.html");
  assert.equal(rw("/admin/classico"), "/src/admin.html");
  const catchAll = vercel.rewrites.findIndex((r) => /\(\.\*\)|:path\*/.test(r.source));
  if (catchAll >= 0) assert.ok(vercel.rewrites.findIndex((r) => r.source === "/admin/classico") < catchAll);
  for (const source of ["/admin", "/admin/classico", "/src/console.html", "/src/admin.html"]) {
    const headers = vercel.headers.find((h) => h.source === source)?.headers || [];
    const get = (key) => headers.find((h) => h.key === key)?.value;
    assert.equal(get("X-Frame-Options"), "DENY", source);
    assert.equal(get("Cache-Control"), "no-store", source);
    assert.match(get("X-Robots-Tag") || "", /noindex/, source);
  }
});

test("prévia responde a todas as ações que o novo painel usa", async () => {
  const { previewRequest } = await import(path.join(root, "src/admin-preview.js")).catch(async () => {
    const tmp = path.join(require("node:os").tmpdir(), `admin-preview-${process.pid}.mjs`);
    fs.writeFileSync(tmp, read("src/admin-preview.js"));
    return import(tmp);
  });
  const gets = [...new Set([...all.matchAll(/request\(\s*"([\w-]+)"/g)].map((m) => m[1]))];
  const posts = [...new Set([...all.matchAll(/post\(\s*"([\w-]+)"/g)].map((m) => m[1]))];
  assert.ok(gets.includes("live") && gets.includes("access-stats"));
  for (const action of gets) {
    const result = await previewRequest(action, undefined, action === "user-detail" ? { uid: "demo-002" } : {});
    assert.ok(result && typeof result === "object", action);
  }
  const live = await previewRequest("live", undefined, {});
  assert.equal(live.today.hours.length, 24);
  const stats = await previewRequest("access-stats", undefined, {});
  assert.equal(stats.days.length, 30);
  assert.equal(stats.heat.length, 7);
  const dash = await previewRequest("dashboard", undefined, {});
  assert.equal(dash.revenueByMonth.length, 12);
  assert.ok(dash.mrrHistory.length > 30);
  const dir = await previewRequest("directory", undefined, {});
  assert.equal(dir.users[0].activity14.length, 14);
  const detail = await previewRequest("user-detail", undefined, { uid: dir.users[2].uid });
  assert.ok(Array.isArray(detail.sessions) && detail.activity90 && detail.areaCounts);
  const team = await previewRequest("admins", undefined, {});
  assert.ok(team.roles.owner && team.permissionLabels && team.approvalRuleLabels && team.idleOptions.length);
  // Toda ação de escrita usada pelo painel existe na prévia (corpo mínimo).
  const bodies = {
    "access-apply": { op: "pause", uids: [dir.users[3].uid] }, "charge-bulk": { uids: [dir.users[3].uid], amountCents: 100, dueDate: "2030-01-01" },
    "charge-update": { id: (await previewRequest("charges")).charges[0].id, status: "manual_received" }, "user-update": { uid: dir.users[4].uid, disabled: false },
    "plan-save": { id: "pro", active: true }, "plan-order": { ids: ["gratis", "pro"] }, "config-update": { trial: { enabled: true } },
    "admin-role-set": { email: "novo@teste.invalid", enabled: true, role: "viewer" }, "team-settings": { idleMinutes: 15 },
    "team-member": { uid: "demo-adm-3", op: "suspend" }, "approval-decide": { id: "apr-1", decision: "reject" }, "web-search-check": {},
  };
  for (const action of posts) {
    assert.ok(bodies[action], `sem corpo de teste para ${action}`);
    const result = await previewRequest(action, bodies[action], {});
    assert.ok(result && typeof result === "object", action);
  }
});

test("visual do painel segue o app: fonte Inter, sem fonte monoespaçada nos números", () => {
  const css = read("src/console.css");
  assert.match(css, /--f:Inter,-apple-system/);
  assert.match(css, /--fm:var\(--f\)/, "números usam a mesma fonte do app");
  assert.doesNotMatch(css + html, /Geist/, "fonte antiga removida");
  assert.ok(!fs.existsSync(path.join(root, "src/fonts")), "pasta de fontes antigas removida");
  // Classe .ms é a tela de manutenção (posição absoluta); a linha de serviço não pode usá-la.
  assert.doesNotMatch(scripts.pages, /class="svl"[^`]*class="ms"/);
});

test("celular: barra de baixo com busca no meio e tema/atualizar no menu Mais", () => {
  assert.match(scripts.pages, /class="fab" data-act="pal"/);
  assert.match(scripts.actions, /ACTS\.pal=/);
  assert.match(scripts.actions, /data-act="ttheme"/);
  assert.match(scripts.actions, /data-act="reload"/);
  // Tabelas de recursos e permissões viram cartões no celular com rótulo por célula.
  assert.match(scripts.money, /data-l="\$\{esc\(p\.name\)\}"/);
  assert.match(scripts["admin-pages"], /data-l="\$\{esc\(meta\.label\|\|k\)\}"/);
  // Apagar papel continua possível no celular (cabeçalho da tabela some lá).
  assert.match(scripts["admin-pages"], /class="rchips"[\s\S]*data-act="role-del"/);
});
