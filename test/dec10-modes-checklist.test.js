// 10/12 (2ª rodada): WhatsApp/IA seguem o modo (Pessoal, Casal, Família,
// Empresa, compartilhado), checklist B e o Pulsinho pousando no logo.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");
const {
  parseWorkspaceCommand, chooseWorkspaceForTarget, resolveWorkspace, workspaceFinances,
  stateForWorkspace, workspaceLine, withSpaceData, isFinanceAction,
} = require("../api/_lib/workspaceMode");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = appSource();
const webhook = read("api/whatsapp-webhook.js");
const html = read("src/index.html");
const webCss = read("src/web.css");

function fn(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} não encontrada`);
  const end = app.indexOf("\n}\n", start);
  return app.slice(start, end + 2);
}

// Firestore de mentira: coleção → doc → dados, com transação simples.
function fakeDb(docs) {
  const ref = (col, id) => ({
    col, id,
    async get() { const data = docs[col]?.[id]; return { exists: Boolean(data), data: () => data, id }; },
  });
  return {
    writes: [],
    collection(col) {
      return {
        doc: (id) => ref(col, id),
        where: (_f, _op, uid) => ({
          limit: () => ({
            async get() {
              const list = Object.entries(docs[col] || {}).filter(([, d]) => (d.memberUids || []).includes(uid));
              return { docs: list.map(([id, d]) => ({ id, data: () => d })) };
            },
          }),
        }),
      };
    },
    async runTransaction(fnTx) {
      const db = this;
      await fnTx({
        get: (r) => r.get(),
        update: (r, patch) => { db.writes.push({ col: r.col, id: r.id, patch }); docs[r.col][r.id] = { ...docs[r.col][r.id], ...patch }; },
        create: (r, data) => { docs[r.col] = docs[r.col] || {}; docs[r.col][r.id] = data; },
      });
    },
  };
}

const space = (role = "editor", extra = {}) => ({
  name: "Casa Lucas e Ana", type: "couple", revision: 3, memberUids: ["u1"],
  members: { u1: { uid: "u1", role } },
  data: { finances: [{ id: "s1", type: "despesa", amount: 50, workspaceId: "sp_couple1" }], finGoals: [], financeAccounts: [], finRecurrents: [], creditCards: [], scheduledFinances: [], monthClosures: [] },
  ...extra,
});

// ---------- comandos ----------
test("modo: entende 'modo casal', 'mudar para família', 'qual modo?'", () => {
  assert.deepEqual(parseWorkspaceCommand("modo casal"), { kind: "set", target: "couple" });
  assert.deepEqual(parseWorkspaceCommand("Mudar para família"), { kind: "set", target: "family" });
  assert.deepEqual(parseWorkspaceCommand("usar empresa"), { kind: "set", target: "business" });
  assert.deepEqual(parseWorkspaceCommand("modo pessoal!"), { kind: "set", target: "personal" });
  assert.deepEqual(parseWorkspaceCommand("qual modo?"), { kind: "show" });
  assert.equal(parseWorkspaceCommand("gastei 50 no mercado"), null);
  assert.equal(parseWorkspaceCommand("modo avião"), null);
});

test("modo casal prefere o espaço compartilhado do casal (se pode editar)", () => {
  const spaces = [{ id: "sp_couple1", name: "Casa Lucas e Ana", type: "couple", canEdit: true }];
  assert.deepEqual(chooseWorkspaceForTarget("couple", spaces), { id: "sp_couple1", label: "Casal · Casa Lucas e Ana", shared: true });
  assert.deepEqual(chooseWorkspaceForTarget("couple", [{ ...spaces[0], canEdit: false }]), { id: "couple", label: "Casal", shared: false });
  assert.deepEqual(chooseWorkspaceForTarget("business", spaces), { id: "business", label: "Empresa", shared: false });
});

// ---------- resolução ----------
test("resolve: modos fixos, compartilhado com permissão, e volta ao Pessoal sem permissão", async () => {
  const db = fakeDb({ financeSpaces: { sp_couple1: space("editor"), sp_view1: space("viewer") } });
  assert.deepEqual(await resolveWorkspace(db, "u1", { preferredWorkspace: "business" }), { id: "business", label: "Empresa", shared: false });
  const shared = await resolveWorkspace(db, "u1", { preferredWorkspace: "sp_couple1" });
  assert.equal(shared.shared, true);
  assert.equal(shared.label, "Casal · Casa Lucas e Ana");
  const viewer = await resolveWorkspace(db, "u1", { preferredWorkspace: "sp_view1" });
  assert.equal(viewer.id, "personal");
  assert.match(viewer.notice, /só pode ver/);
  const gone = await resolveWorkspace(db, "u1", { preferredWorkspace: "sp_missing" });
  assert.equal(gone.id, "personal");
  assert.ok(gone.notice);
});

test("finanças do modo: Pessoal não mistura lançamentos do Casal", () => {
  const state = { finances: [{ id: "a" }, { id: "b", workspaceId: "couple" }, { id: "c", workspaceId: "personal" }] };
  assert.deepEqual(workspaceFinances(state, { id: "personal" }).map((f) => f.id), ["a", "c"]);
  assert.deepEqual(workspaceFinances(state, { id: "couple" }).map((f) => f.id), ["b"]);
  const shared = { id: "sp", shared: true, data: { finances: [{ id: "s1" }] } };
  assert.deepEqual(workspaceFinances(state, shared).map((f) => f.id), ["s1"]);
  const merged = stateForWorkspace({ tasks: [{ id: "t" }], finances: [{ id: "a" }] }, shared);
  assert.deepEqual(merged.finances, [{ id: "s1" }]);
  assert.deepEqual(merged.tasks, [{ id: "t" }], "tarefas continuam as da pessoa");
  assert.equal(workspaceLine({ id: "personal", label: "Pessoal" }), "");
  assert.equal(workspaceLine({ id: "couple", label: "Casal" }), "📂 Espaço: Casal");
});

test("espaço compartilhado: grava no documento do espaço, sobe a revisão e respeita permissão", async () => {
  const docs = { financeSpaces: { sp_couple1: space("editor") } };
  const db = fakeDb(docs);
  const ws = { id: "sp_couple1", shared: true };
  const record = await withSpaceData(db, "u1", ws, (data) => {
    const item = { id: "wa_1", type: "despesa", amount: 30, source: "whatsapp" };
    data.finances.unshift(item);
    return item;
  });
  assert.equal(record.id, "wa_1");
  assert.equal(docs.financeSpaces.sp_couple1.revision, 4);
  assert.equal(docs.financeSpaces.sp_couple1.data.finances[0].workspaceId, "sp_couple1");
  assert.equal(docs.financeSpaces.sp_couple1.data.finances.length, 2);

  const viewerDb = fakeDb({ financeSpaces: { sp_couple1: space("viewer") } });
  await assert.rejects(withSpaceData(viewerDb, "u1", ws, () => ({})), { code: "space_forbidden" });
});

test("ações de finanças são separadas das demais", () => {
  assert.equal(isFinanceAction({ type: "add_transaction" }), true);
  assert.equal(isFinanceAction({ type: "delete_transaction" }), true);
  assert.equal(isFinanceAction({ type: "add_task" }), false);
});

// ---------- WhatsApp ligado ao modo ----------
test("WhatsApp: resolve o modo por mensagem e não grava mais tudo como 'personal'", () => {
  assert.match(webhook, /workspace = await resolveWorkspace\(fb\.firestore\(\), uid, state\)/);
  assert.match(webhook, /async function appendFinanceEntry\(fb, uid, entry, rawMessage\) \{\n  const ownChallenges = [^\n]+\n  return withFinanceData\(/);
  assert.match(webhook, /async function scheduleBillFromWhatsApp\(fb, uid, entry, dueDate\) \{\n  return withFinanceData\(/);
  assert.doesNotMatch(webhook, /status: "scheduled",\n\s*workspaceId: "personal"/);
  for (const name of ["searchFinanceEntries", "buildBalanceSummary", "buildMonthlyReport"]) {
    const start = webhook.indexOf(`async function ${name}(`);
    assert.match(webhook.slice(start, start + 400), /currentFinances\(state\)/, `${name} deveria filtrar pelo modo`);
  }
  assert.match(webhook, /workspaceId: workspace\.id, workspaceName: workspace\.label/);
  assert.match(webhook, /const workspaceCommand = parseWorkspaceCommand\(rawText\)/);
  assert.match(webhook, /"modo casal" · "modo família" · "modo empresa" · "modo pessoal"/);
});

test("app: trocar o modo guarda a escolha (o WhatsApp segue)", () => {
  const set = fn("setActiveFinanceWorkspace");
  assert.match(set, /remember && state\.preferredWorkspace !== activeWorkspaceId/);
  assert.match(set, /saveState\(\{ skipSpaceSync: true \}\)/);
  assert.match(app, /setActiveFinanceWorkspace\(button\.dataset\.workspace, \{ remember: true \}\)/);
  assert.match(app, /pendingWorkspaceRestore = state\.preferredWorkspace/);
});

test("IA sabe em que espaço está", () => {
  const brain = read("api/_lib/pulsinhoBrain.js");
  assert.match(brain, /espaco: workspaceName \|\|/);
  assert.match(brain, /financas\.espaco/);
  assert.match(read("api/pulsinho.js"), /workspaceName: finance\.shared \? finance\.name/);
});

// ---------- checklist B ----------
test("checklist: campo com botão Adicionar no topo, antes da lista", () => {
  const form = html.indexOf('id="ndChecklistAddForm"');
  const items = html.indexOf('id="ndChecklistItems"');
  assert.ok(form > 0 && form < items, "campo de adicionar deve vir antes dos itens");
  assert.match(html, /class="bn-check-addbtn"[^>]*>.*<span>Adicionar<\/span>/);
});

test("checklist: quantidade (− n +), grupos e item marcado verde (sem escurecer)", () => {
  const render = fn("renderNoteDetailChecklist");
  assert.match(render, /data-nd-qty=/);
  assert.match(render, /data-check-group="done"/);
  assert.match(render, /data-nd-check-clear/);
  assert.doesNotMatch(webCss, /\.bn-detail \.bn-check-row\.is-done \{ opacity/);
  assert.match(webCss, /\.bn-detail \.bn-check-row\.is-done \.bn-check-box \{ background: color-mix\(in srgb, var\(--bd-green\)/);
  assert.match(fn("noteChecklistLabels"), /Falta pegar/);
  assert.match(fn("noteChecklistLabels"), /No carrinho/);
});

test("checklist: entende quantidade escrita e mantém a quantidade ao editar/marcar", () => {
  const parse = new Function(`${app.match(/const CHECK_UNIT_RE = [^\n]+/)[0]}\n${fn("parseChecklistQty")}\nreturn parseChecklistQty;`)();
  assert.deepEqual(parse("2 leite"), { qty: 2, text: "Leite" });
  assert.deepEqual(parse("3x pão"), { qty: 3, text: "Pão" });
  assert.deepEqual(parse("detergente x4"), { qty: 4, text: "Detergente" });
  assert.deepEqual(parse("5 kg arroz"), { qty: 1, text: "5 kg arroz" });
  assert.deepEqual(parse("Arroz 5 kg"), { qty: 1, text: "Arroz 5 kg" });
  assert.match(fn("toggleNoteChecklistItem"), /noteChecklistItemWith\(current, \{ done \}\)/);
  assert.doesNotMatch(app, /\+ (?:Café|Banana)|data-nd-suggest/, "sem sugestões prontas");
});

// ---------- Pulsinho pousando no logo ----------
test("abertura: o logo fica vazio até o Pulsinho pousar (nunca dois ao mesmo tempo)", () => {
  const exit = fn("playSplashExit");
  assert.match(exit, /logo\.style\.opacity = "0"/);
  assert.match(exit, /flight\.finished\.then\(\(\) => \{\n\s*showLogo\(\);/);
  assert.match(exit, /\(\) => \{ showLogo\(\); overlay\.remove\(\); \}/);
});
