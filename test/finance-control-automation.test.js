const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("src/index.html");
const app = appSource();
const css = read("src/boards.css");

function block(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, start);
  const to = source.indexOf(end, from);
  assert.notEqual(to, -1, end);
  return source.slice(from, to);
}

test("abas Controle e Automação mantêm todos os campos e botões usados pelo app", () => {
  for (const id of [
    "finGoalsList", "finOpenGoalsModal", "finBudgetsMonth", "finSavingsList", "finOpenSavingsModal",
    // Controle 3.0: plano do mês no topo; "Próximas contas" sem os quadros de resumo.
    "finPlan", "finPlanBody", "finPlanTest", "finPlanTestAmount", "finPlanTestClear", "finPlanTestResult", "finPlanAi",
    "finUpcomingList", "finUpcomingSchedule",
    "finMembersList", "finSpacesManage", "finSpacesManager", "finSpacesManagerClose", "finSharedSpacesList", "finSharedInvites",
    "finCreateSpaceToggle", "finCreateSpaceForm", "finSharedSpaceName", "finSharedSpaceType", "finCreateSpaceCancel",
    "finAutoBoard", "finOpenRecurModal", "finOpenRuleModal", "finReviewSuggestions", "finSuggestActionText",
    "finRecurList", "finRulesList", "finScheduledList", "finOpenSchedModal", "finRecurringSuggestions", "finIngestList",
    "finAutoCloseCard", "finAutoCloseMode", "finClosuresList", "finActivityList", "finAutoFab",
    "finSavingsModal", "finSavingsForm", "savingsId", "savingsName", "savingsTarget", "savingsSaved", "savingsDeposit", "savingsDepositBtn", "savingsDelete",
    "finRuleModal", "finRuleForm", "ruleId", "ruleMatch", "ruleType", "ruleCategory", "ruleName", "ruleDelete",
    "finSchedModal", "finSchedForm", "schedDesc", "schedAmount", "schedDate", "schedType", "schedCategory",
    "finGoalsModal", "goalCategory", "goalLimit", "finSaveGoal", "finDeleteGoal", "finGoalsCurrent",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  for (const key of ["recur", "sched", "suggest", "rules", "ingest", "close", "log"]) {
    assert.match(html, new RegExp(`data-auto-open="${key}"`), `nav ${key}`);
    assert.match(html, new RegExp(`data-auto-sec="${key}"`), `seção ${key}`);
  }
  assert.doesNotMatch(html, /data-sim-slot|finSimulator|finUpcomingSummary|finBudgetCard|finRecentMini|finInsights/);
});

test("cada id usado pelo módulo de Controle/Automação existe na página (exceto telas aposentadas)", () => {
  const module = block(app, "// CONTROLE E AUTOMAÇÃO (quadros 07 e 08)", "// LANÇAMENTOS RECORRENTES");
  const ids = new Set([...module.matchAll(/["'`]#([A-Za-z][\w-]*)/g)].map((m) => m[1]));
  assert.ok(ids.size > 40);
  const dynamic = new Set(["finActionSheet", "finAutoCloseToggle", "bbSheet", "bbLimitInput", "ptSheet", "finPlanSaveInput"]); // folhas criadas pelo próprio módulo
  // Telas de Contas e Cartões aposentadas da aba Controle: as funções que as
  // desenhavam saem cedo quando a lista não existe (dados antigos seguem
  // intactos, e faturas continuam em Automação › Contas agendadas).
  for (const id of ["finAccountsList", "finAccountFormWrap", "finAccountForm", "finAccountId", "finAccountName", "finAccountInstitution", "finAccountType",
    "finAccountWorkspace", "finAccountBalance", "finCardsList", "finCardFormWrap", "finCardForm", "finCardName", "finCardLast4", "finCardNetwork",
    "finCardLimit", "finCardClosingDay", "finCardDueDay", "finCardPreview", "finAddAccount", "finAddCard", "finAccountCancel", "finCardCancel"]) dynamic.add(id);
  for (const id of ids) if (!dynamic.has(id)) assert.match(html, new RegExp(`id="${id}"`), id);
});

test("recorrência pausada não é lançada nem aparece como compromisso", () => {
  const auto = block(app, "function autoApplyRecurrents()", "\nexport {");
  assert.match(auto, /if \(rec\.active === false\) return;/);
  assert.match(app, /if \(item\.active === false \|\| isRecurrentSkipped\(item, monthKey\)\) continue;/);
  assert.match(app, /if \(item\.active === false \|\| isRecurrentSkipped\(item, monthKey\)\) return false;/);
  const projection = read("src/finance-projection.js");
  assert.match(projection, /item\.active === false/);
});

test("regras preenchem tipo e categoria e contam execuções ao registrar", () => {
  assert.match(app, /function finMatchRule\(description\)/);
  assert.match(app, /finApplyRuleToForm\(result\.description\)/);
  assert.match(app, /rule\.hits = \(Number\(rule\.hits\) \|\| 0\) \+ 1;/);
  assert.match(app, /fillExpenseFormFrom\(data, "foto"\)/);
  // Áudio agora é só pelo WhatsApp: o app não grava nem envia áudio.
  assert.doesNotMatch(app, /getUserMedia|finAudioBtn|mode: "audio"/);
});

test("fechamento automático fecha o mês anterior sem pedir confirmação", () => {
  assert.match(app, /function closeMonth\(monthKey, \{ silent = false, confirmed = false \} = \{\}\)/);
  // Fechamento manual pede confirmação no painel do app (não no confirm() nativo).
  assert.match(app, /if \(!silent && !confirmed\) \{\s*const current = monthKey >= todayIso\.slice\(0, 7\);\s*finActionSheet\(/);
  assert.match(app, /autoCloseFinMonths\(\);/);
  assert.match(app, /closeMonth\(previous, \{ silent: true \}\)/);
});

test("novos dados financeiros são normalizados e sincronizados item a item", () => {
  for (const field of ["savingsGoals", "finRules", "finActivity"]) {
    assert.match(app, new RegExp(`if \\(!Array\\.isArray\\(parsed\\.${field}\\)\\) parsed\\.${field} = \\[\\];`), field);
  }
  const sync = read("src/state-sync.js");
  for (const field of ["savingsGoals", "finRules", "finActivity", "scheduledFinances"]) assert.match(sync, new RegExp(`"${field}"`), field);
  assert.match(app, /if \(state\.finActivity\.length > 60\) state\.finActivity\.length = 60;/);
});

test("layout responsivo de Controle e Automação", () => {
  const v2 = read("src/finance-v2.css");
  // Plano do mês ocupa a largura toda; embaixo, duas colunas independentes.
  assert.match(v2, /\.bf-control \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\); gap: 14px; align-items: start; \}/);
  assert.match(v2, /\.bf-control > \.bf-plan \{ grid-column: 1 \/ -1; \}/);
  // Uma coluna (tablet/celular): contas, limites, metas e assinaturas, nessa ordem.
  assert.match(v2, /\.bf-control-col \{ display: contents; \}/);
  assert.match(v2, /\.bf-control \.bf-upcoming \{ order: 1; \} \.bf-control \.bf-budgets \{ order: 2; \}/);
  // O controle antigo saiu por completo do CSS.
  for (const file of ["boards.css", "finance-v2.css", "premium.css", "product-system.css", "experience.css", "styles.css", "web.css"]) {
    assert.doesNotMatch(read(`src/${file}`), /\.bf-ctl\b|fin-simulator|\.bf-sim\b|\.bb-hero|\.bb-gauge|\.bb-group|\.bf-up-box|fin-insight/, file);
  }
  assert.match(css, /\.bf-auto\[data-open\]:not\(\[data-open=""\]\) \.bf-auto-nav \{ display: none; \}/);
  assert.match(css, /#globalPaletteInput, #categoryPickerSearch \{/);
});
