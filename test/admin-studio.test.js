"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const data = read("src/console/data.js");

// O módulo da prévia é ESM puro: copia para .mjs temporário e importa.
async function loadPreview() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pn-preview-"));
  const file = path.join(dir, "admin-preview.mjs");
  fs.copyFileSync(path.join(root, "src/admin-preview.js"), file);
  return import(pathToFileURL(file).href);
}

test("prévia local só liga com a flag em localhost ou prévia do projeto", () => {
  const line = data.split("\n").find((l) => l.startsWith("const PREVIEW="));
  assert.ok(line, "PREVIEW definido em console/data.js");
  const expr = line.replace(/^const PREVIEW=/, "").replace(/;\s*$/, "");
  const PREVIEW = (location) => vm.runInNewContext(expr, { location, URLSearchParams });
  assert.equal(PREVIEW({ hostname: "localhost", search: "?designPreview=1" }), true);
  assert.equal(PREVIEW({ hostname: "127.0.0.1", search: "?designPreview=1" }), true);
  assert.equal(PREVIEW({ hostname: "localhost", search: "" }), false);
  assert.equal(PREVIEW({ hostname: "pulsenote.app", search: "?designPreview=1" }), false);
  assert.equal(PREVIEW({ hostname: "pulse-note-5erj.vercel.app", search: "?designPreview=1" }), false);
  assert.equal(PREVIEW({ hostname: "pulsenote.com.br", search: "?designPreview=1" }), false);
  assert.equal(PREVIEW({ hostname: "pulsenote.vercel.app", search: "?designPreview=1" }), false);
  assert.equal(PREVIEW({ hostname: "pulsenote-git-x-douglas-projects-c831a9fc.vercel.app", search: "?designPreview=1" }), true);
  assert.equal(PREVIEW({ hostname: "localhost.evil.com", search: "?designPreview=1" }), false);
});

test("prévia: dados fictícios respondem às leituras e às mudanças de plano", async () => {
  const preview = await loadPreview();
  const { plans } = await preview.previewRequest("plans");
  assert.ok(plans.length >= 3);
  for (const plan of plans) assert.equal(typeof plan.subscribers.active, "number");
  const ids = plans.map((plan) => plan.id).reverse();
  const { order } = await preview.previewRequest("plan-order", { ids });
  assert.deepEqual(order.map((item) => item.id), ids);
  const after = (await preview.previewRequest("plans")).plans.map((plan) => plan.id);
  assert.deepEqual(after, ids);
  const saved = await preview.previewRequest("plan-save", { id: plans[0].id, name: "Novo nome" });
  assert.equal(saved.plan.name, "Novo nome");
  const { events } = await preview.previewRequest("audit");
  assert.equal(events[0].action, "plan_saved");
  for (const user of (await preview.previewRequest("directory")).users) assert.match(user.email, /@exemplo\.com$/);
});

test("servidor: ficha traz o histórico da conta sem exigir índice composto", () => {
  const api = read("api/admin.js");
  const block = api.slice(api.indexOf("async function userDetail"), api.indexOf("function pick("));
  assert.match(block, /collection\("adminAudit"\)\.where\("target", "==", uid\)\.limit\(40\)/);
  assert.doesNotMatch(block, /where\("target"[^;]*orderBy/);
  assert.match(block, /\.catch\(\(\) => \[\]\)/);
});

test("prévia: histórico da ficha registra ações aplicadas", async () => {
  const preview = await loadPreview();
  const { users } = await preview.previewRequest("directory");
  const target = users.find((user) => user.planId) || users[1];
  await preview.previewRequest("access-apply", { op: "extend", uids: [target.uid], days: 30 });
  const detail = await preview.previewRequest("user-detail", undefined, { uid: target.uid });
  assert.ok(detail.history.some((event) => event.action === "access_extend"));
  const again = await preview.previewRequest("user-detail", undefined, { uid: target.uid });
  assert.deepEqual(again.activity, detail.activity, "números estáveis entre recargas");
});

