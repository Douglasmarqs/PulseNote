// Regressões do relatório de QA de 18/11/2026 + Finanças v2.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = appSource();
const html = read("src/index.html");
const css = read("src/finance-v2.css");

function fn(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} não encontrada`);
  const end = app.indexOf("\n}\n", start);
  assert.ok(end > start, `fim de ${name} não encontrado`);
  return app.slice(start, end + 2);
}

test("P1: painel compara só o gasto das categorias limitadas com a soma dos limites", () => {
  const state = {
    finGoals: [{ categoryId: "teste_qa", limit: 100, workspaceId: "personal" }],
    finances: [
      { type: "despesa", category: "teste_qa", amount: 26, date: "2026-11-10" },
      { type: "despesa", category: "alimentacao", amount: 70, date: "2026-11-11" },
      { type: "receita", category: "salario", amount: 1000, date: "2026-11-01" },
    ],
  };
  const finLimitedSpend = new Function("state", "activeWorkspaceId", `${fn("finLimitedSpend")}; return finLimitedSpend;`)(state, "personal");
  assert.deepEqual(finLimitedSpend("2026-11", "personal"), { limits: 100, spent: 26, count: 1 });
  assert.doesNotMatch(app, /% da meta \(\$\{formatCurrency\(goalTotal\)\}\)/);
});

test("P1: escopo dos filtros aparece acima dos indicadores e no calendário", () => {
  assert.match(html, /id="finScopeBar"[^>]*role="status"/);
  assert.ok(html.indexOf('id="finScopeBar"') < html.indexOf('id="finKpis"'), "barra de escopo vem antes dos indicadores");
  assert.match(html, /id="finCalScopeTag"/);
  assert.match(fn("renderFinScope"), /Filtrado/);
});

test("P1: espaço compartilhado renova o token e mostra erro específico", () => {
  const api = fn("pulseApi");
  assert.match(api, /verified_email_required/);
  assert.match(api, /getIdToken\(retried\)/);
  assert.match(fn("createFinanceSpace"), /financeSpaceErrorMessage\(error/);
});

test("P2: respostas da IA não carregam campos do JSON estruturado", () => {
  const { stripStructuredArtifacts, salvageReply } = require("../api/_lib/aiGatewayFetch");
  assert.equal(stripStructuredArtifacts('Oi! Tudo certo. navigationTarget":"planner"}'), "Oi! Tudo certo.");
  assert.equal(stripStructuredArtifacts('Não consigo ler. Follow-ups":["Ativar"],"navigationTarget":"notes"}'), "Não consigo ler.");
  assert.equal(stripStructuredArtifacts("Seus remindes estão em dia."), "Seus lembretes estão em dia.");
  assert.equal(stripStructuredArtifacts("Gastei 30, tipo: mercado"), "Gastei 30, tipo: mercado");
  assert.equal(salvageReply('Posso ajudar. "followUps":["x"],"navigationTarget":null}').reply, "Posso ajudar.");
  assert.match(app, /pulsinhoCleanReply\(message\.content\)/);
});

test("P2: 'mercado' explícito vence a categoria ampla 'alimentação'", () => {
  const { normalizeActions } = require("../api/_lib/pulsinhoActions");
  const { buildCategoryList } = require("../api/_lib/financeCategories");
  const ctx = { state: {}, categories: buildCategoryList({}), today: "2026-11-18", channel: "app", rawMessage: "Gastei R$ 30 no mercado hoje. Registre como alimentação." };
  const result = normalizeActions([{ type: "add_transaction", amount: 30, transactionType: "despesa", categoryId: "alimentacao", title: "Mercado" }], ctx);
  assert.equal(result.actions[0].record.category, "mercado");
});

test("P2: nomear etapas mantém o progresso numérico", () => {
  const make = new Function("crypto", `${fn("syncGoalFromMilestones")}\n${fn("addNamedGoalMilestone")}; return addNamedGoalMilestone;`);
  let n = 0;
  const add = make({ randomUUID: () => `id${n++}` });
  const goal = { target: 3, current: 1 };
  add(goal, "Validar telas principais");
  assert.equal(goal.target, 3);
  assert.equal(goal.current, 1);
  assert.equal(goal.milestones[1].title, "Validar telas principais");
});

test("P2: plano gratuito, a11y dos temas e do botão flutuante, fechamento confirmado", () => {
  assert.match(app, /Plano gratuito ativo/);
  assert.match(app, /setAttribute\("aria-checked", String\(on\)\)/);
  assert.match(fn("setFinAutoSection"), /rules: "Nova regra"/);
  assert.doesNotMatch(fn("closeMonth"), /confirm\(`Fechar/);
});

test("P2/P3: e-mails em pt-BR e reenvio com contagem regressiva", () => {
  const init = read("src/firebase-init.js");
  assert.match(init, /auth\.languageCode = "pt-BR"/);
  assert.match(app, /Reenviar em \$\{left\}s/);
});

test("Finanças v2: cartões, categorias e toast sem emoji", () => {
  assert.match(fn("renderCreditCards"), /finCardArtHtml\(card\)/);
  assert.match(fn("syncCategoryTrigger"), /bdIcon\(finCategoryIconAny/);
  const picker = fn("openCategoryPicker");
  assert.doesNotMatch(picker, /🗑️|✓|✕|➕/u);
  assert.match(html, /class="toast t-toast"/);
  assert.doesNotMatch(html, /toast-mascot/);
  for (const t of ["t-toast", "t-success-check", "t-tilt-glare", "bf-tab-pill", "prefers-reduced-motion"]) assert.match(css, new RegExp(t));
  assert.match(html, /href="\/src\/finance-v2\.css\?v=\d+"/);
  assert.match(read("src/sw.js"), /"\/src\/finance-v2\.css"/);
});

test("Instalação: banner e instruções no visual novo, sem emojis, com o ícone do app", () => {
  const pwa = read("src/pwa-install.js");
  assert.doesNotMatch(pwa, /⚡|◻️|✕|⋮|↑/u);
  assert.match(pwa, /pwa-banner/);
  assert.match(pwa, /const APP_ICON = "icons\/icon-192\.png/);
  assert.match(pwa, /navigator\.maxTouchPoints > 1/); // iPadOS
  const manifest = JSON.parse(read("src/manifest.json"));
  assert.ok(manifest.icons.every((icon) => /\?v=20261119$/.test(icon.src)), "ícones com versão nova (cache)");
});

test("Resto do app: sem emojis na interface e aviso de erro sem alarme falso", () => {
  for (const glyph of ["💸 Gastei", "📅 O que tenho", "📊 Meus gastos", ">✕</button>"]) assert.ok(!html.includes(glyph), glyph);
  assert.doesNotMatch(read("src/notifications.js"), /"[📋📅🎯💸💰🔔]/u);
  assert.match(app, /const BENIGN_RUNTIME_ERRORS = \/ResizeObserver loop/);
  assert.match(app, /banner\.className = "rt-error"/);
  assert.match(css, /\.bn-nd-status\[data-state="saved"\] i::after/);
});

test("Notas: como no iPhone — nada grava durante a edição; salva ao sair ou em Salvar", () => {
  const status = fn("setNdStatus");
  assert.match(status, /if \(el\.dataset\.state === state\) return;/, "não repinta a cada tecla");
  // "Nova nota" é o estado de uma nota recém-criada, ainda sem texto.
  assert.match(app, /const ND_STATUS_LABELS = \{ new: "Nova nota", editing: "Não salvo", saving: "Salvando…", saved: "Salvo", local: "Salvo no aparelho", error: "Erro ao salvar" \}/);
  // Sem timer de salvamento automático: digitar/formatar só marca "Não salvo".
  assert.doesNotMatch(app, /scheduleNdAutosave|commitNdAutosave|ndFirstPendingAt/);
  const bind = fn("bindNoteDetail");
  assert.match(bind, /const onNdInput = \(\) => \{ updateNdCount\(\); markNdDirty\(\); \};/);
  assert.match(bind, /if \(beforeHtml !== body\.innerHTML\) markNdDirty\(\);/, "formatação não grava na hora");
  // Salva ao sair: fechar, trocar de nota e antes de a página sumir.
  assert.match(fn("closeNoteDetail"), /flushNoteDetailSave\(\)/);
  // Trocar de nota salva a anterior (e finaliza se ela era uma nota nova).
  assert.match(fn("openNoteDetail"), /if \(ndCurrentNoteId && ndCurrentNoteId !== id\) \{\s*const savedId = ndCurrentNoteId;\s*ndRememberPosition\(savedId\);\s*const flushed = flushNoteDetailSave\(\);\s*const draftResult = finalizeNoteDraft\(savedId\);/);
  assert.match(app, /window\.addEventListener\("pagehide", flushOpenNoteOnLeave\);/);
  assert.match(app, /document\.addEventListener\("visibilitychange", \(\) => \{ if \(document\.hidden\) flushOpenNoteOnLeave\(\); \}\);/);
  // Checklist editado sem mudar o texto também é salvo.
  assert.match(fn("flushNoteDetailSave"), /if \(wasDirty\) \{/);
  assert.match(app, /window\.addEventListener\("pulsenote:synced"/);
  assert.match(app, /renderAllUnlessEditingNote\(\); \/\/ re-renderiza/, "não redesenha durante a edição");
});

test("Notas (iPhone): formatar com o cursor parado não quebra quando o execCommand dispara 'input'", () => {
  const body = fn("noteApplyCommand");
  for (const cmd of ["bold", "italic", "color"]) {
    const run = new Function("cmd", `
      let notePending = null;
      const editor = {};
      const range = { collapsed: true, startContainer: {}, startOffset: 3 };
      const noteSelectionIn = () => range;
      const noteFormatState = () => ({ bold: false, italic: false });
      const noteCaretOffset = () => 3;
      const noteColorHex = (v) => v;
      const notePendingMatches = (ed, r) => Boolean(notePending && notePending.editor === ed && r && r.collapsed);
      const noteToggleHighlight = () => {};
      // Simula o Safari: o execCommand dispara "input", que zera notePending.
      const document = { execCommand: () => { notePending = null; return true; } };
      ${body}
      notePending = { editor, offset: 3, values: { italic: true } };
      noteApplyCommand(editor, cmd, "#ff375f");
      return notePending;`);
    let result;
    assert.doesNotThrow(() => { result = run(cmd); }, `${cmd} não pode lançar TypeError`);
    assert.equal(result.values.italic, true, `${cmd}: mantém o estilo pendente anterior`);
  }
});

test("Notas: salvar ao sair grava texto, formatação e checklist (simulação)", () => {
  const body = fn("flushNoteDetailSave");
  const make = new Function("ctx", `
    let { state, ndCurrentNoteId, ndDirty, ndSavedAt, notePersistQueued } = ctx;
    const document = ctx.document; const sanitizeNoteHtml = (h) => h; const noteHtmlToPlainText = (h) => h.replace(/<[^>]+>/g, "");
    const saveState = () => { ctx.saved++; }; const queueNotePersist = () => { ctx.queued++; };
    ${body}
    return { run: (opts) => { ctx.ndDirty = ndDirty; const r = flushNoteDetailSave(opts); ctx.state = state; return r; }, setDirty: (v) => { ndDirty = v; } };`);
  const ctx = {
    state: { notes: [{ id: "n1", title: "A", description: "x", descriptionHtml: "x", checklist: [] }] },
    ndCurrentNoteId: "n1", ndDirty: false, ndSavedAt: null, notePersistQueued: false, saved: 0, queued: 0,
    document: { querySelector: (sel) => (sel === "#ndTitle" ? { value: "A" } : { innerHTML: "<b>x</b>" }) },
  };
  const api = make(ctx);
  assert.equal(api.run({ persist: "now" }), true, "texto formatado diferente → salva");
  assert.equal(ctx.saved, 1);
  ctx.document.querySelector = (sel) => (sel === "#ndTitle" ? { value: "A" } : { innerHTML: "<b>x</b>" });
  assert.equal(api.run(), false, "nada mudou e nada pendente → não grava");
  api.setDirty(true); // ex.: item do checklist editado
  assert.equal(api.run(), true, "checklist pendente → grava mesmo com o texto igual");
  assert.equal(ctx.queued, 1);
});

test("Finanças: formulário com borda vermelha em Despesa e verde em Receita", () => {
  assert.match(css, /#financesView \.bf-form\.fin-form-card:not\(\.is-receita\) \{ border-color: color-mix\(in srgb, var\(--bd-red\)/);
  assert.match(css, /#financesView \.bf-form\.fin-form-card\.is-receita \{ border-color: var\(--bd-green-line\); \}/);
});

test("Finanças v2: todo ícone novo usado existe como símbolo", () => {
  const symbols = new Set([...html.matchAll(/<symbol id="i-([a-z0-9-]+)"/g)].map((m) => m[1]));
  const catalog = app.slice(app.indexOf("const NEW_CATEGORY_ICON_GROUPS = ["), app.indexOf("const NEW_CATEGORY_ICON_FLAT"));
  const emojiMap = app.slice(app.indexOf("const FIN_EMOJI_SVG = {"), app.indexOf("};", app.indexOf("const FIN_EMOJI_SVG = {")));
  const used = new Set([
    ...[...catalog.matchAll(/\["([a-z0-9-]+)", "/g)].map((m) => m[1]),
    ...[...emojiMap.matchAll(/:"([a-z0-9-]+)"/g)].map((m) => m[1]),
    "contactless",
  ]);
  assert.deepEqual([...used].filter((name) => !symbols.has(name)), []);
});
