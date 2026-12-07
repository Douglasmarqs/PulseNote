const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("Notas: '+ Pasta' só cria a pasta (não abre nota nova)", () => {
  const app = read("src/app.js");
  assert.match(app, /function openNewFolderSheet\(\)/);
  const branch = app.slice(app.indexOf('event.target.closest("[data-new-folder]")'), app.indexOf('const chip = event.target.closest("[data-note-folder]")'));
  assert.match(branch, /openNewFolderSheet\(\);/);
  assert.doesNotMatch(branch, /startNewNote/);
  const sheet = app.slice(app.indexOf("function openNewFolderSheet()"), app.indexOf("// Folha \"Detalhes da nota\""));
  assert.match(sheet, /noteExtraFolders\.push\(name\)/);
  assert.match(sheet, /setNotesFolderFilter\(existing \|\| name\)/);
  assert.doesNotMatch(sheet, /startNewNote|openNoteDetail/);
  // pasta nova aparece já na barra de pastas, vazia
  assert.match(app, /noteExtraFolders\.forEach\(\(name\) => \{ if \(!\(name in counts\)\) counts\[name\] = 0; \}\);/);
  // nome da pasta escapado no estado vazio
  assert.match(app, /title: `A pasta \$\{escapeHtml\(notesFolderFilter\)\} está vazia`/);
});

test("Nota no celular: moldura segue a área visível; pílula no fim dela; sem dvh", () => {
  const css = read("src/web.css");
  const motion = read("src/web-motion.js");
  // altura real da moldura fixa (o dvh do iPhone fica velho e sobrava faixa embaixo)
  assert.match(css, /\.bn-detail-wrap > \.bn-detail \{ height: 100% !important; min-height: 0 !important; max-height: none !important; \}/);
  // enquanto digita, a moldura acompanha topo e altura da área visível
  assert.match(css, /\.bn-detail-wrap\.pn-vv-follow \{ inset: auto 0 auto 0 !important; top: var\(--pn-vv-top, 0px\) !important; height: var\(--pn-vvh, 100%\) !important; \}/);
  assert.match(css, /\.bn-detail-wrap\.pn-vv-follow::after \{ content: "";/);
  assert.match(css, /\.bn-detail\.is-writing #noteDetailToolbar \{\s*position: absolute !important; top: auto !important;/);
  assert.match(css, /bottom: 10px !important;/);
  assert.match(css, /\.bn-detail-wrap\.pn-kb-open \.bn-detail-foot/);
  assert.doesNotMatch(css, /--pn-vv-top, 0px\) \+ env|pn-kb-moving|--pn-acc/);
  assert.match(motion, /ndWrap\.style\.setProperty\("--pn-vvh"/);
  assert.match(motion, /ndWrap\.classList\.add\("pn-vv-follow"\)/);
  assert.match(motion, /ndWrap\.addEventListener\("focusin"/);
  assert.match(motion, /requestAnimationFrame\(follow\)/);
  assert.match(css, /\.bn-detail \.bn-nd-hero \{ padding-top: 16px !important; \}/);
});

test("Nota no celular: ✓ do teclado não treme nem deixa faixa vazia", () => {
  const css = read("src/web.css");
  const motion = read("src/web-motion.js");
  const app = read("src/app.js");
  // app instalado: página sempre da altura da tela (o iOS 26 não encurta a
  // área desenhada) e a moldura NÃO passa do fim da área (100lvh cortava)
  assert.match(css, /:root\.is-standalone \{ min-height: min\(100lvh, calc\(100% \+ env\(safe-area-inset-top, 0px\)\)\); \}/);
  assert.doesNotMatch(css, /\.bn-detail-wrap:not\(\.pn-vv-follow\) \{[^}]*100lvh/);
  assert.match(css, /html:has\(body\.note-detail-open\) \{ background: color-mix\(in srgb, var\(--bd-card\) 88%, var\(--bd-bg\)\); \}/);
  // foco saindo para lugar nenhum (✓): sai da escrita na hora, sem seguir o teclado descendo
  assert.match(motion, /if \(!e\.relatedTarget && ndWrap\.contains\(e\.target\) && Date\.now\(\) - toolTapAt > 500\) \{/);
  assert.match(motion, /closest\?\.\("#noteDetailToolbar, #ndLinkForm"\)\) toolTapAt = Date\.now\(\)/);
  // nada de rolar a página de trás enquanto a nota (ou o Pulsinho) cobre a tela
  assert.match(app, /function repairViewportAfterOverlay\(\) \{\n[^]*?if \(document\.documentElement\.classList\.contains\("pn-scroll-locked"\)\) return;/);
});

test("Início: bolinhas do carrossel desenhadas num ::before (sem corte no iPhone)", () => {
  const css = read("src/boards.css");
  assert.match(css, /\.bd-dots button::before \{/);
  assert.match(css, /\.bd-dots button \{[^}]*background: none;/);
});

test("Colunas estreitas: nada vaza do cartão (tablet e tela média)", () => {
  const css = read("src/web.css");
  assert.match(css, /\.bd-evo \.bd-card-head \{ flex-wrap: wrap; row-gap: 8px; \}/);
  assert.match(css, /\.bf-recent \{ container: bfrecent \/ inline-size; \}/);
  assert.match(css, /@container bfrecent \(max-width: 420px\)/);
  assert.match(css, /\.bf-auto-sec \{ container: bfauto \/ inline-size; \}/);
  assert.match(css, /@container \(max-width: 290px\) \{\s*\.bd-cats-top \{ grid-template-columns: minmax\(0, 1fr\);/);
});

test("Barra da nota no celular: 10 ícones e o ✓ cabem até em 320px", () => {
  const css = read("src/web.css");
  const motion = read("src/web-motion.js");
  assert.match(css, /#noteDetailToolbar > \.bn-tool-row > button \{ flex: 1 1 0; min-width: 24px;/);
  assert.match(css, /#noteDetailToolbar > \.pn-tool-done \{ grid-row: 1; grid-column: 2; \}/);
  assert.match(css, /@media \(max-width: 374px\) \{\s*\.bn-detail\.is-writing #noteDetailToolbar \{ left: max\(8px/);
  assert.match(css, /\.pn-tool-done \{\s*display: inline-flex !important;[^}]*width: 34px; height: 34px; padding: 0;/);
  assert.match(motion, /done\.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-check"\/><\/svg>';/);
  assert.doesNotMatch(motion, /done\.textContent = "OK"/);
});

test("Toque: prévia do visto só com mouse (no celular o :hover fica preso)", () => {
  const planner = read("src/planner-v2.css");
  const web = read("src/web.css");
  const styles = read("src/styles.css");
  assert.match(planner, /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.pt-check:hover \.pt-ring \{ stroke: var\(--bd-green\); \}\s*\.pt-check:hover:not\(\.is-done\) \.pt-tick/);
  assert.doesNotMatch(planner.replace(/@media \(hover: hover\) and \(pointer: fine\) \{[^@]*?\n\}/g, ""), /\.pt-check:hover/);
  assert.match(web, /@media \(hover: hover\) and \(pointer: fine\) \{ \.bn-detail \.bn-check-toggle:hover \.bn-check-box/);
  assert.match(styles, /@media \(hover: hover\) and \(pointer: fine\) \{ \.task-check:hover/);
});

test("Planner: check rápido, desmarcar sem redesenhar o app e aviso curto", () => {
  const app = read("src/app.js");
  const planner = read("src/planner-v2.css");
  const fin = read("src/finance-v2.css");
  // marcar salva em ~0,2 s; desmarcar esvazia na hora e não chama renderAll
  assert.match(app, /window\.setTimeout\(\(\) => commitTaskStatusSmooth\(id, "Concluida"\), 220\);/);
  assert.match(app, /card\.classList\.add\("is-reopening"\);[^]*?commitTaskStatusSmooth\(id, "Pendente"\), 170\)/);
  assert.match(app, /onAction: \(\) => commitTaskStatusSmooth\(id, previous \|\| "Pendente"\)/);
  // janela da tarefa: mesmo caminho (sem festa em tela cheia)
  assert.match(app, /updateTaskStatus\(task\.id, "Concluida", \{ smooth: true \}\); renderTaskSheet\(\); \}, 220\);/);
  // demais telas uma por vez depois da animação
  assert.match(app, /renderRestLater\(\[renderDashboard, renderTasks, renderCalendar, renderGoals, renderProfile\]\);/);
  // aviso com Desfazer: 3 s; entrada/saída rápidas
  assert.match(app, /options\.actionLabel \? 3000 :/);
  assert.match(fin, /--toast-open: 220ms;\s*--toast-close: 160ms;/);
  assert.match(planner, /\.pt-card\.is-reopening \.pt-fill \{ transition: transform \.16s ease-in; \}/);
  // nenhum :hover do Planner fora de "mouse de verdade" (no toque fica preso)
  const outside = planner
    .replace(/\/\*[^]*?\*\//g, "")
    .replace(/@media \(hover: hover\) and \(pointer: fine\) \{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "");
  assert.doesNotMatch(outside, /:hover/);
});

test("Metas: conclusão nova (anel + visto + faíscas), uma vez só, com Desfazer", () => {
  const app = read("src/app.js");
  const refine = read("src/refine.css");
  const styles = read("src/styles.css");
  const boards = read("src/boards.css");
  // festa antiga em tela cheia (mascote + confete) saiu do app
  assert.doesNotMatch(app, /celebration-burst/);
  assert.doesNotMatch(styles, /celebration-burst|confettiBurst/);
  assert.match(app, /function celebrate\(message\) \{\s*showToast\(message, \{ tone: "success" \}\);\s*\}/);
  // todas as conclusões de meta passam por celebrateGoal (sem aviso duplo nem "concluida")
  assert.doesNotMatch(app, /celebrate\("Meta conclu/);
  assert.match(app, /if \(now - \(goalCelebratedAt\.get\(goalId\) \|\| 0\) < 1500\) return;/);
  assert.match(app, /function celebrateGoal\(goalId, undo = \(\) => stepGoal\(goalId, -1\)\)/);
  assert.match(app, /showToast\("Meta concluída! Medalha desbloqueada\.", \{[^]*?actionLabel: "Desfazer",[^]*?undo\(\)/);
  // Desfazer volta exatamente a etapa tocada; e o foco não pula ao concluir.
  assert.equal((app.match(/celebrateGoal\((?:goalId|id), \(\) => toggleGoalMilestone\((?:goalId|id), msId\)\)/g) || []).length, 2);
  assert.match(app, /const pinFocus = \["toggle-ms", "step", "set-step"\]\.includes\(action\) && plannerFocusIndex === null/);
  // +1 numa meta não redesenha o app inteiro
  assert.match(app, /renderPlannerGoalsStrip\(\);\s*renderGoals\(\);\s*renderRestLater\(\[renderDashboard, renderProfile\]\);/);
  // "Q": a regra do anel não pega mais o ícone do visto
  assert.match(refine, /\.wf-ring > svg \{ position: absolute;/);
  assert.doesNotMatch(refine, /\.wf-ring svg \{/);
  // animação só na hora de concluir (não a cada redesenho)
  assert.match(app, /const justDone = stats\.complete && sameGoal && plannerFocusPainted\.percent < 100;/);
  assert.match(refine, /\.wf\.is-just-done \.wf-ring-label \.i \{ stroke-dasharray: 20; animation: wfTick/);
  assert.match(boards, /\.pf-ring\.is-popping \{ animation: pfPop/);
  assert.doesNotMatch(boards, /\.pf-ring\.is-complete \{ animation/);
});
