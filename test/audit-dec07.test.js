// Auditoria de 07/12: exclusão com confirmação, comprovante, validação de
// formulários, navegação de Configurações, layout mobile, acessibilidade dos
// botões, salvamento de notas, Pulsinho e abertura. (O parser financeiro tem
// os próprios testes em finance-natural-parser.test.js.) A varredura no
// navegador, de 320 a 1920 px, está em qa/e2e_audit.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { appSource } = require("./helpers/app-source");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const app = appSource();
const html = read("src/index.html");
const recurring = read("src/app/recurring.js");
const boards = read("src/boards.css");
const web = read("src/web.css");

// Corpo de uma função do app (até a próxima declaração no início da linha).
function body(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `não encontrei ${signature}`);
  const next = source.slice(start + signature.length).search(/\n(?:async )?function |\nconst [A-Z_]+ = |\nlet |\nwindow\./);
  return source.slice(start, next < 0 ? undefined : start + signature.length + next);
}

async function loadValidation() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pn-fv-")), "form-validation.mjs");
  fs.copyFileSync(path.join(root, "src/form-validation.js"), file);
  return import(pathToFileURL(file).href);
}

// Campo de formulário mínimo para testar as regras sem navegador.
function fakeField({ value = "", required = false, type = "text", minLength = -1, min = "", max = "", money = false, label = "", msg = "", visible = true } = {}) {
  return {
    value, required, type, minLength, min, max, disabled: false,
    dataset: { ...(msg ? { pnMsg: msg } : {}), ...(label ? { pnLabel: label } : {}) },
    labels: [],
    matches: (selector) => money && selector.includes("data-pn-money"),
    closest: () => null,
    getClientRects: () => (visible ? [{}] : []),
    getAttribute: () => null,
  };
}

// ── 1. Confirmação antes de excluir ───────────────────────────────
test("exclusão: janela de confirmação própria, acessível e com foco seguro", () => {
  const confirm = body(app, "function confirmAction(");
  assert.match(confirm, /role", "alertdialog"|role="alertdialog"/);
  assert.match(confirm, /aria-modal/);
  assert.match(confirm, /Escape/);
  assert.match(confirm, /Tab/); // foco preso entre os botões
  assert.match(confirm, /\.focus\(/);
  assert.match(app, /function confirmDelete\(what, name = "", message = "Essa ação não pode ser desfeita\."\)/);
});

test("exclusão: todo dado permanente pede confirmação antes de sumir", () => {
  for (const signature of [
    "async function deleteTask(", "async function deleteEvent(",
    "async function deleteFinance(", "async function deleteCustomCategory(", "async function deleteFinGoal(",
    "async function deleteFinSavings(", "async function deleteFinRule(", "async function deleteSubtask(",
    "async function cancelFinScheduled(",
    "async function archiveFinanceAccount(", "async function archiveCreditCard(",
  ]) {
    const fn = body(app, signature);
    const ask = fn.search(/await confirm(?:Delete|Action)\(/);
    assert.ok(ask > 0, `${signature} sem confirmação`);
    const write = fn.search(/saveState\(|\.splice\(|state\.\w+ = state\.\w+\.filter/);
    if (write > 0) assert.ok(ask < write, `${signature} altera antes de confirmar`);
  }
  assert.match(body(recurring, "async function deleteRecurrent("), /await confirmAction\(/);
  // Nota: o botão Excluir pergunta antes; não sobrou a exclusão sem pergunta.
  assert.match(app, /if \(!\(await confirmDelete\("a nota"/);
  assert.doesNotMatch(app, /window\.deleteNote = /);
  // Nenhum confirm() nativo (ignorado no app instalado do iPhone).
  assert.doesNotMatch(app.replace(/\/\/.*$/gm, ""), /[^\w.]confirm\(/);
});

// ── 2. Comprovante (foto/PDF) ─────────────────────────────────────
test("comprovante: seletor abre no mesmo toque e mostra carregando/sucesso/erro", () => {
  const picker = body(app, "function openFinReceiptPicker(");
  assert.match(picker, /input\.click\(\)/);
  assert.doesNotMatch(picker, /requestAnimationFrame|setTimeout|await /); // Safari exige o clique síncrono
  assert.match(html, /<p class="bf-receipt-status bf-wide" id="finReceiptStatus" role="status" aria-live="polite" hidden>/);
  assert.match(html, /id="finReceiptBtn"[^>]*aria-describedby="finReceiptStatus"/);
  assert.match(html, /id="finReceiptInput"[^>]*class="pn-file-input"|class="pn-file-input"[^>]*id="finReceiptInput"/);
  const status = body(app, "function setFinReceiptStatus(");
  for (const state of ["loading", "success", "error"]) assert.ok(status.includes(state) || app.includes(`setFinReceiptStatus("${state}"`), state);
  assert.match(status, /data-receipt-retry/);
  for (const code of ["timeout", "offline", "network", "unreadable"]) assert.match(app, new RegExp(`${code}:`));
  assert.match(boards, /#finReceiptBtn\.is-busy span::after \{ content: "Lendo…"; \}/);
});

// ── 3. Formulários: criação e validação ───────────────────────────
test("validação: regras de campo (vazio, e-mail, valor, número, tamanho)", async () => {
  const { pnFieldProblem } = await loadValidation();
  assert.equal(pnFieldProblem(fakeField({ required: true, label: "Título" })), "Preencha “Título”.");
  assert.equal(pnFieldProblem(fakeField({ required: true, msg: "Dê um título antes de salvar." })), "Dê um título antes de salvar.");
  assert.equal(pnFieldProblem(fakeField({ required: true, value: "Comprar pão" })), "");
  assert.equal(pnFieldProblem(fakeField({ type: "email", value: "abc" })), "Informe um e-mail válido.");
  assert.equal(pnFieldProblem(fakeField({ type: "email", value: "a@b.co" })), "");
  assert.equal(pnFieldProblem(fakeField({ money: true, value: "0" })), "Informe um valor maior que zero.");
  assert.equal(pnFieldProblem(fakeField({ money: true, value: "abc" })), "Use só números (ex.: 32,50).");
  assert.equal(pnFieldProblem(fakeField({ money: true, value: "1.234,50" })), "");
  assert.equal(pnFieldProblem(fakeField({ type: "number", min: "1", max: "31", value: "40" })), "Use um número entre 1 e 31.");
  assert.equal(pnFieldProblem(fakeField({ minLength: 8, value: "abc" })), "Use pelo menos 8 caracteres.");
  assert.equal(pnFieldProblem(fakeField({ type: "date", required: true })), "Escolha a data.");
  // Campo fora da tela (outra aba do formulário) não bloqueia o envio.
  assert.equal(pnFieldProblem(fakeField({ required: true, visible: false })), "");
});

test("dinheiro: ponto de milhar não vira centavos", async () => {
  const { pnParseMoney } = await loadValidation();
  const cases = { "1.500": 1500, "25.000": 25000, "1.234.567": 1234567, "1.234,56": 1234.56, "32,5": 32.5, "32.5": 32.5, "32.50": 32.5, "0.500": 0.5, "R$ 1.500": 1500, "-1.500": -1500, "0,99": 0.99 };
  for (const [typed, value] of Object.entries(cases)) assert.equal(pnParseMoney(typed), value, typed);
  for (const typed of ["", "abc", "1.2.3"]) assert.ok(Number.isNaN(pnParseMoney(typed)), typed);
  // Todo campo de dinheiro usa a mesma leitura (type="number" quebrava 1.234,56).
  for (const id of ["goalLimit", "recurAmount"]) assert.match(html, new RegExp(`id="${id}" type="text" inputmode="decimal"`), id);
  assert.match(read("src/app/recurring.js"), /pnParseMoney\(document\.querySelector\("#recurAmount"\)/);
});

test("validação: mensagem fixa sob o campo, aria-invalid e foco no primeiro erro", () => {
  const fv = read("src/form-validation.js");
  assert.match(fv, /setAttribute\("role", "alert"\)/);
  assert.match(fv, /setAttribute\("aria-invalid", "true"\)/);
  assert.match(fv, /aria-describedby/);
  assert.match(fv, /first\.focus\(/);
  assert.match(fv, /form\.noValidate = true/); // sem os balões nativos efêmeros
  assert.match(fv, /event\.stopImmediatePropagation\(\)/); // o envio não segue com erro
  assert.match(fv, /document\.addEventListener\("submit", [\s\S]*?, true\)/);
  assert.match(boards, /\.pn-field-error \{/);
  assert.match(boards, /\[aria-invalid="true"\]/);
});

test("validação: ligada no app, no login e em cada formulário obrigatório", () => {
  assert.match(app, /import \{ installFormValidation, pnFlagFields \} from "\.\/form-validation\.js\?v=\d+";/);
  assert.match(app, /\ninstallFormValidation\(\);/);
  assert.match(read("src/auth.js"), /installFormValidation\(\);/);
  for (const id of ["expenseAmount", "savingsTarget", "schedAmount", "finCardPurchaseAmount"]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*required[^>]*data-pn-money`), id);
  }
  assert.match(html, /<form id="pulseCommandForm" class="bd-chat-form" data-pn-validate="off">/);
  // Checagens que eram aviso genérico agora marcam o campo certo.
  for (const field of ["#finSharedSpaceName", "#finAccountName", "#finCardName", "#finCardLimit", "#finCardPurchaseDescription",
    "#expenseAmount", "#bbLimitInput", "#goalCategory", "#goalLimit", "#savingsName", "#savingsTarget", "#savingsDeposit",
    "#schedDesc", "#schedAmount", "#schedDate", "#ruleMatch", "#ruleCategory", "#pqaEventEndTime"]) {
    assert.match(app, new RegExp(`\\["${field}", `), field);
  }
  assert.match(recurring, /pnFlagFields\(\[/);
  assert.doesNotMatch(app, /Preencha descrição, valor e vencimento|Revise o nome, o limite e as datas do cartão|Informe o nome e o valor da meta/);
});

// ── 4. Configurações: seção ativa ─────────────────────────────────
test("configurações: o destaque acompanha a rolagem e volta certo ao fechar o painel", () => {
  const navKeys = [...html.matchAll(/class="st-nav-item[^"]*" data-st="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(navKeys, ["conta", "aparencia", "plano", "integracoes", "inteligencia", "pulsinho", "notificacoes", "seguranca"]);
  const spyKeys = [...html.matchAll(/data-st-spy="([a-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(spyKeys, [...navKeys].sort(), "cada item do menu tem a sua seção na página");
  assert.match(html, /data-st="conta" aria-current="true"/);
  const spy = body(app, "function stSyncNavToScroll(");
  assert.match(spy, /stOpenKey/); // painel aberto: não mexe
  assert.match(spy, /atEnd/); // fim da página → última seção
  assert.match(spy, /scrollTop <= 4 \? cards\[0\]/); // topo → Conta
  assert.match(app, /document\.addEventListener\("scroll", stQueueNavSync, \{ passive: true, capture: true \}\);/);
  assert.match(app, /else stSetActiveNav\(stNavBeforeDrawer \|\| "conta"\);/);
  assert.doesNotMatch(app, /stSetActiveNav\(stIsMobile\(\) \? "" : "conta"\);\s*\n\s*stOpenKey = "";/);
});

// ── 5. Layout mobile ──────────────────────────────────────────────
test("layout mobile: Nova nota não cobre os chips de pastas em 320 px", () => {
  assert.match(boards, /\.bn-library[^{]*\{[^}]*grid-template-columns: minmax\(0, ?1fr\) 40px/);
  assert.match(boards, /\.bn-chips-row[^{]*\{[^}]*overflow-x: clip/);
  assert.match(html, /id="notesNewNote"[^>]*aria-label="Nova nota"[^>]*title="Nova nota"|aria-label="Nova nota" title="Nova nota"[^>]*id="notesNewNote"/);
  assert.match(web, /\.pn-confirm/); // confirmação vira folha inferior no celular
  assert.match(web, /@media \(max-width: 760px\)[\s\S]*?\.pn-confirm/);
});

// ── 6. Acessibilidade dos botões ──────────────────────────────────
test("acessibilidade: todo botão tem nome acessível (texto, aria-label ou title)", () => {
  const sources = { "src/index.html": html, "src/app.js": app, "src/app/recurring.js": recurring };
  for (const [file, source] of Object.entries(sources)) {
    for (const match of source.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
      const [, attrs, inner] = match;
      if (inner.length > 600) continue;
      const text = inner
        .replace(/<svg[\s\S]*?<\/svg>/g, "")
        .replace(/\$\{(?:bdIcon|icon)\([^}]*\)\}/g, "");
      // Texto visível: tudo o que fica fora de <...> (sem regex de tags).
      let visible = "";
      let depth = 0;
      for (const ch of text) {
        if (ch === "<") depth += 1;
        else if (ch === ">" && depth) depth -= 1;
        else if (!depth) visible += ch;
      }
      visible = visible.trim();
      const line = source.slice(0, match.index).split("\n").length;
      assert.ok(visible || /aria-label(?:ledby)?=/.test(attrs) || /\btitle=/.test(attrs), `${file}:${line} botão sem nome`);
    }
  }
});

test("acessibilidade: navegação lateral e barra inferior com nome, title e página atual", () => {
  for (const [view, label] of [["dashboard", "Início"], ["planner", "Planner"], ["notes", "Notas"], ["finances", "Finanças"]]) {
    assert.match(html, new RegExp(`data-nav data-view="${view}" aria-label="${label}" title="${label}"`), `lateral: ${label}`);
    assert.match(html, new RegExp(`data-bnav[^>]*data-view="${view}"[^>]*aria-label="${label}"|aria-label="${label}"[^>]*data-bnav[^>]*data-view="${view}"|data-view="${view}"[^>]*data-bnav[^>]*aria-label="${label}"`), `barra: ${label}`);
  }
  assert.match(html, /data-nav data-view="dashboard" aria-label="Início" title="Início" aria-current="page"/);
  assert.match(app, /setAttribute\("aria-current", "page"\)/);
  assert.match(app, /id="profileBtn"[^>]*aria-label="Menu da conta/);
  assert.match(app, /setAttribute\("aria-expanded", "true"\)/);
});

// ── Salvamento das notas ──────────────────────────────────────────
test("notas: selo salvando / salvo / erro ao salvar, com nova tentativa", () => {
  assert.match(app, /error: "Erro ao salvar"/);
  const listener = app.slice(app.indexOf('window.addEventListener("pulsenote:synced"'), app.indexOf("function ndArmSyncFallback"));
  assert.match(listener, /detail\.willRetry/);
  assert.match(listener, /setNdStatus\("error"\)/);
  assert.match(listener, /detail\.offline\) \{ setNdStatus\("local"\)/);
  assert.match(app, /willRetry: navigator\.onLine && _syncRetries < 3/);
  assert.match(app, /const retrying = document\.querySelector\("#ndStatus"\)\?\.dataset\.state === "error";/);
  assert.match(app, /ndArmSyncFallback\(\);/); // "Salvando…" nunca fica para sempre
  assert.match(web, /\.bn-nd-status\[data-state="error"\]/);
});

// ── Pulsinho ──────────────────────────────────────────────────────
test("Pulsinho: uma pergunta por vez, etapas de carregamento, limite de tempo e 'Tentar de novo'", () => {
  const ask = body(app, "async function askPulsinhoFromDashboard(");
  assert.match(ask, /if \(pulsinhoBusy\) return;/);
  assert.match(ask, /signal: controller\.signal/);
  assert.match(ask, /PULSINHO_TIMEOUT_MS/);
  assert.match(ask, /stopStages\(\)/);
  assert.match(ask, /aria-busy/);
  assert.match(app, /"Lendo seus dados…"/);
  assert.match(app, /data-pulsinho-retry/);
  assert.match(app, /function retryPulsinhoQuestion\(\)/);
  assert.match(read("api/pulsinho.js"), /await Promise\.all\(\[/);
});

test("Pulsinho: lançamento claro responde na hora, sem esperar a IA", async () => {
  const { askPulsinho } = require("../api/_lib/pulsinhoAssistant");
  let calls = 0;
  const result = await askPulsinho({
    state: {}, question: "gastei 32 reais no ifood", channel: "app",
    callModel: async () => { calls += 1; return { ok: false }; },
  });
  assert.equal(calls, 0);
  assert.equal(result.fast, true);
  assert.equal(result.actions[0]?.type, "add_transaction");
  assert.equal(result.actions[0]?.record.amount, 32);
});

// ── Autopilot removido e abertura mais rápida ─────────────────────
test("Autopilot fora do app e abertura um pouco mais rápida", () => {
  assert.equal(fs.existsSync(path.join(root, "src/autopilot-ui.js")), false);
  assert.equal(fs.existsSync(path.join(root, "api/autopilot.js")), false);
  assert.doesNotMatch(html, /autopilotConfirmModal|bdChatSteps|sg-slot/);
  assert.doesNotMatch(app, /autopilot-ui\.js/);
  assert.match(app, /const minShow = reduceMotion \? 700 : 950;/);
  assert.match(html, /animation: pnSplashEnter \.55s/);
});
