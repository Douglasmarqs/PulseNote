const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("camada do navegador carrega por último e entra no cache offline", () => {
  const html = read("src/index.html");
  const sw = read("src/sw.js");
  const links = [...html.matchAll(/<link rel="stylesheet" href="\/src\/([^"?]+)/g)].map((m) => m[1]);
  // Depois do web.css só vem o themes.css (apenas cores de cada tema).
  assert.deepEqual(links.slice(-2), ["web.css", "themes.css"], "web.css é a última folha de layout");
  assert.match(html, /<script src="\/src\/web-motion\.js\?v=\d+" defer><\/script>/);
  assert.match(sw, /"\/src\/web\.css"/);
  assert.match(sw, /"\/src\/web-motion\.js"/);
});

test("Finanças no celular: três resumos em grade, sem vão à direita", () => {
  const css = read("src/web.css");
  const mobile = css.slice(css.indexOf("@media (max-width: 760px)"), css.indexOf("COMPUTADOR / TABLET"));
  assert.match(mobile, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(mobile, /margin: 0; padding: 0; overflow: visible/);
  assert.match(mobile, /#financesView \.bf-dots \{ display: none; \}/);
});

test("movimento respeita 'reduzir movimento' e o tema usa revelação circular", () => {
  const css = read("src/web.css");
  const js = read("src/web-motion.js");
  const app = appSource();
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(js, /startViewTransition/);
  assert.match(app, /window\.pnWithThemeTransition\(\(\) => applyTheme\(choice\)\)/);
});

test("indicador da barra não observa a si mesmo (sem laço de mutações)", () => {
  const js = read("src/web-motion.js");
  // Só troca a classe quando o estado muda de fato…
  assert.match(js, /if \(ink\.classList\.contains\("is-off"\) !== off\)/);
  // …e observa apenas os itens da barra, ignorando o próprio indicador.
  assert.match(js, /records\.some\(\(r\) => r\.target !== ink\)/);
  assert.doesNotMatch(js, /\.observe\(nav, \{ attributes: true, subtree: true/);
});

test("atalhos de teclado não disparam enquanto se digita", () => {
  const js = read("src/web-motion.js");
  assert.match(js, /isContentEditable \|\| \/\^\(INPUT\|TEXTAREA\|SELECT\)\$\//);
  for (const key of ["i: \"dashboard\"", "p: \"planner\"", "n: \"notes\"", "f: \"finances\""]) assert.ok(js.includes(key), key);
});

test("divisórias entre itens são traços suaves, não linhas retas de ponta a ponta", () => {
  const css = read("src/web.css");
  assert.match(css, /--pn-divider: linear-gradient\(90deg,/);
  for (const row of [".bf-tx", ".bd-agenda .bd-ag", ".bp-task", ".bf-row", ".bd-res-row"]) assert.ok(css.includes(row), row);
  assert.match(css, /border-top-color: transparent !important;\s*background-image: var\(--pn-divider\)/);
  assert.match(css, /border-bottom-color: transparent !important;\s*background-image: var\(--pn-divider\)/);
});

test("movimento ao passar o mouse, trocar de aba e rolar", () => {
  const js = read("src/web-motion.js");
  // destaque único que desliza entre as linhas de uma lista
  assert.match(js, /pn-row-pill/);
  // pílula deslizante nos seletores de período/espaço
  assert.match(js, /const SEG_SEL = "\.bd-seg, \.bf-ws"/);
  // abas do Planner e de Finanças só esmaecem (sem deslizar com desfoque
  // partindo do zero — a área ficava vazia por alguns quadros)
  assert.doesNotMatch(js, /function slideIn/);
  assert.doesNotMatch(js, /translateX\(\$\{dir \* 26\}px\)/);
  assert.match(read("src/web.css"), /@keyframes pnPanelIn \{ from \{ opacity: \.45; \} to \{ opacity: 1; \} \}/);
  // fio de progresso da rolagem e inclinação 3D das notas
  assert.match(js, /pn-scroll-line/);
  assert.match(js, /perspective\(900px\) rotateX/);
});

test("todos os aparelhos: toque responde, efeitos de mouse só com mouse", () => {
  const css = read("src/web.css");
  const js = read("src/web-motion.js");
  // toque acende a linha / afunda o cartão, e solta ao rolar
  assert.match(js, /e\.pointerType === "mouse"/);
  assert.match(js, /classList\.add\("pn-press"\)/);
  assert.match(css, /\.pn-press \{\s*background-color/);
  // levantar cartão e brilho do botão só onde existe mouse (sem "hover preso" no tablet)
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.bn-card:hover/);
  // topo ao rolar e animação do título valem em qualquer largura
  assert.doesNotMatch(js, /toggle\("pn-scrolled", desktop\.matches/);
  assert.doesNotMatch(js, /if \(!desktop\.matches\) return;\s*replay/);
  assert.match(css, /@media \(max-width: 760px\) \{\s*\.bd-topbar \{ transition/);
});

test("preferência de movimento do app vence o 'reduzir movimento' do sistema quando escolhida", () => {
  const js = read("src/web-motion.js");
  assert.match(js, /const MOTION_KEY = "pulsenote-motion"/);
  // matchMedia e as regras @media de movimento passam a seguir a escolha
  assert.match(js, /window\.matchMedia = \(query\) =>/);
  assert.match(js, /rule\.media\.mediaText = next/);
  // opção nas Configurações → Aparência
  assert.match(js, /data-motion-choice/);
  assert.match(js, /\["full", "Sempre ligado"\]/);
});

test("navegador: colunas do Início batem, Notas com mesma altura e Finanças proporcional", () => {
  const css = read("src/web.css");
  assert.match(css, /\.bd-kpis \{ grid-template-columns: minmax\(0, 1\.35fr\) minmax\(0, 1fr\); \}/);
  // Evolução do saldo: faixa larga e baixa, sem esticar até a altura das categorias
  assert.match(css, /grid-template-areas: "ws ws" "kpis kpis" "evo evo" "todo cats" "result cats";/);
  assert.match(css, /\.bd-evo \.bd-evo-chart \{ flex: none; height: clamp\(176px, 15vw, 232px\);/);
  assert.doesNotMatch(css, /\.bd-row--charts > \*[^{]*\{ height: 100%; \}/);
  assert.match(css, /\.bn-grid:has\(#noteDetailModal:not\(\[hidden\]\)\)/);
  assert.match(css, /height: max\(600px, calc\(100dvh - 118px\)\)/);
  assert.match(css, /#financesView \.bf-launch \{ grid-template-columns: minmax\(0, 1\.22fr\) minmax\(300px, \.92fr\) minmax\(0, 1\.12fr\); align-items: stretch; \}/);
  assert.match(css, /\.bd-main > \.view \{ margin-inline: 0 !important; \}/);
});

test("moldura sem riscas: barra lateral e topo sem linhas, sem letrinhas de atalho", () => {
  const css = read("src/web.css");
  const js = read("src/web-motion.js");
  // topo: sem faixa parada; vidro que se dissolve só ao rolar
  assert.match(css, /\.bd-topbar \{\s*background: transparent !important;/);
  assert.match(css, /body\.pn-scrolled \.bd-topbar::after \{ content: none !important; \}/);
  assert.match(css, /mask-image: linear-gradient\(180deg, #000 0, #000 calc\(100% - 30px\), transparent 100%\)/);
  // barra lateral: sem borda, sem linha e sem desfoque que desenhava degrau
  assert.match(css, /\.bd-sidebar::before \{ content: none !important; \}/);
  assert.match(css, /border-right: 0 !important;/);
  assert.match(css, /backdrop-filter: none !important;/);
  // letrinhas "G N" ao passar o mouse saíram (o atalho continua funcionando)
  assert.doesNotMatch(js, /<kbd>G<\/kbd><kbd>\$\{key\}<\/kbd>/);
  assert.match(js, /aria-keyshortcuts", `G \$\{key\.toUpperCase\(\)\}`/);
});

test("troca de tela sem piscar: título nunca some e só uma animação", () => {
  const app = appSource();
  const js = read("src/web-motion.js");
  // título só clareia (0,55 → 1), sem deslizar
  assert.match(app, /el\.__pnTitleAnim = el\.animate\?\.\(\[\{ opacity: 0\.55 \}, \{ opacity: 1 \}\]/);
  assert.doesNotMatch(js, /replay\(title, "pn-title-in"\)/);
  assert.match(js, /classList\.add\("pn-view-switch"\)/);
});

test("Perfil abre estável: mapa desenhado no mesmo quadro e sem números contando", () => {
  const app = appSource();
  const js = read("src/web-motion.js");
  assert.match(app, /if \(view === "profile"\) pfxRenderHeatmap\(\{ fromView: true \}\);/);
  assert.doesNotMatch(js, /COUNT_SEL = "[^"]*pfx-stat/);
});

test("nota aberta: concluir comemora, ferramentas recolhem e checklist renovado", () => {
  const app = appSource();
  const js = read("src/web-motion.js");
  const css = read("src/web.css");
  assert.match(app, /window\.pnCelebrate\(document\.querySelector\("#ndSaveBtn"\)\);\s*setTimeout\(\(\) => \{ saveNoteDetail\.closing = false; closeNoteDetail\(\); \}, 380\);/);
  assert.match(js, /window\.pnCelebrate = /);
  assert.match(css, /@keyframes pnCheckDraw/);
});

test("gráfico de evolução: leitura ao passar o mouse sem redesenhar e sem brilho pesado", () => {
  const app = appSource();
  const js = read("src/web-motion.js");
  assert.match(app, /function bindBalanceChartHover\(host\)/);
  assert.match(app, /if \(!frame\) frame = requestAnimationFrame\(paint\);/);
  assert.match(app, /class="pn-chart-tip"/);
  assert.match(js, /SPOT_SKIP = "[^"]*\.bd-evo, \.bf-evo/);
});

test("gráfico redondo: fatia ativa não move a área de clique e não pisca", () => {
  const app = appSource();
  const css = read("src/web.css");
  // só o traço visível se desloca; o grupo (com a área de clique) fica parado
  assert.match(css, /\.bd-donut-seg-g\.is-active \{ transform: none !important; \}/);
  assert.match(css, /\.bd-donut-seg-g\.is-active \.bd-donut-seg \{ transform: translate\(var\(--dx\), var\(--dy\)\); \}/);
  // vãos entre fatias esperam antes de voltar ao total
  assert.match(app, /revertTimer = setTimeout\(\(\) => preview\(null\), 180\);/);
  // centro troca sem apagar
  assert.match(app, /\{ opacity: 0\.35, transform: "translateY\(3px\)" \}/);
  // rodapé com altura mínima (o cartão não pula ao passar o mouse) e respiro
  assert.match(read("src/boards.css"), /min-height: 74px !important; margin: 18px 0 0; padding: 16px 0 0; border-top/);
});

test("site sem tremidinha: um movimento só por bloco, sem encolher ao tocar", () => {
  const js = read("src/web-motion.js");
  const css = read("src/web.css");
  const app = appSource();
  // linhas não deslizam mais em sentido contrário à tela
  assert.doesNotMatch(js, /cascadeRows/);
  // revelar ao rolar: sem escala
  assert.doesNotMatch(js, /translateY\(18px\) scale\(\.985\)/);
  // toque: espera mais e cancela se o dedo andar; sem encolher
  assert.match(js, /Math\.hypot\(e\.clientX - pressStart\.x, e\.clientY - pressStart\.y\) > 6/);
  assert.doesNotMatch(css, /\.pn-press \{\s*transform: scale/);
  // troca de tela só esmaece: nenhum bloco desliza, cartões não sobem e
  // números não contam (largura mudando a cada quadro)
  assert.match(css, /@keyframes cardRise \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
  assert.match(css, /@keyframes pfxRise \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
  assert.match(css, /@keyframes wfIn \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
  // e começa já meio visível, todos juntos (sem a tela vazia por um instante)
  assert.match(app, /el\.animate\(\[\{ opacity: 0\.45 \}, \{ opacity: 1 \}\], \{ duration: 160/);
  // telas e abas já vistas não repetem as entradas do CSS ao voltar
  assert.match(app, /function settleReplayedAnimations\(section\)/);
  assert.match(js, /const enteredSections = new WeakSet\(\)/);
  assert.doesNotMatch(app, /translate3d\(\$\{dx\}px, \$\{dy\}px, 0\)/);
  assert.doesNotMatch(js, /function countUp/);
  // colunas das Notas não animam a largura (reorganizava os cartões a cada quadro)
  assert.doesNotMatch(css, /transition: grid-template-columns \.55s/);
});

test("nota aberta (direção A): topo limpo, detalhes numa linha, formatação acima do teclado", () => {
  const js = read("src/web-motion.js");
  const css = read("src/web.css");
  const app = appSource();
  const html = read("src/index.html");
  // topo: status discreto, sem contagem de palavras, sem ícone ao lado do título
  assert.match(css, /\.bn-detail \.bn-nd-count \{ display: none !important; \}/);
  assert.match(css, /\.bn-detail \.bn-nd-hero \.bn-detail-ico \{ display: none !important; \}/);
  // prioridade · pasta · data numa linha que abre a folha de detalhes
  assert.match(app, /class="bn-nd-metaline" data-nd-details/);
  assert.match(app, /function openNoteDetailsSheet\(noteId\)/);
  assert.match(app, /if \(event\.target\.closest\("\[data-nd-details\]"\)\) \{\s*openNoteDetailsSheet\(note\.id\);/);
  // formatação: no celular só ao escrever, presa acima do teclado; rodapé sai
  assert.match(js, /ndDetail\.classList\.add\("is-writing"\)/);
  assert.match(js, /--pn-vvh/);
  assert.match(css, /\.bn-detail:not\(\.is-writing\) #noteDetailToolbar \{ display: none !important; \}/);
  assert.match(css, /\.bn-detail\.is-writing \.bn-detail-foot, \.bn-detail-wrap\.pn-kb-open \.bn-detail-foot \{ display: none !important; \}/);
  // rodapé: Concluir largo, Tarefa compacto
  assert.match(html, /id="ndConvertTaskBtn" aria-label="Virar tarefa"><svg class="i"><use href="#i-bolt"\/><\/svg><span>Tarefa<\/span>/);
  assert.match(css, /\.bn-detail \.bn-detail-foot \{ grid-template-columns: auto minmax\(0, 1fr\) !important; \}/);
});

test("checklist leve e prático", () => {
  const js = read("src/web-motion.js");
  const css = read("src/web.css");
  const html = read("src/index.html");
  // checklist tem campo próprio (aba): a área de texto não é mais encurtada
  assert.doesNotMatch(css, /\.bn-detail-scroll:has\(#ndChecklistSection/);
  // concluídos descem para o fim, sob o grupo "No carrinho"/"Concluídos"
  // (direção B, 10/12: rótulo é um elemento com o botão Limpar)
  assert.match(css, /\.bn-detail \.bn-check-row\.pn-sunk \{ order: 1; \}/);
  assert.match(css, /\.bn-detail \.bn-check-group--done \{ order: 1;/);
  assert.match(js, /flip\(\(\) => row\.classList\.add\("pn-sunk"\)\)/);
  assert.match(html, /placeholder="Adicionar item…"/);
});

test("nota: Anotação e Checklist em abas separadas", () => {
  const html = read("src/index.html");
  const app = appSource();
  const css = read("src/web.css");
  assert.match(html, /id="ndTabs" role="tablist"/);
  assert.match(html, /data-nd-tab="text"/);
  assert.match(html, /data-nd-tab="check"/);
  assert.match(app, /function setNdTab\(tab, \{ focus = false, animate = true \} = \{\}\)/);
  // botão de checklist da barra leva para a aba
  assert.match(app, /if \(cmd === "checklist"\) \{\s*\/\/[^\n]*\n[^\n]*\n\s*setNdTab\("check", \{ focus: true \}\);/);
  // uma aba por vez
  assert.match(css, /\.bn-detail\[data-tab="text"\] #ndChecklistSection \{ display: none !important; \}/);
  assert.match(css, /\.bn-detail\[data-tab="check"\] #ndBody,/);
  assert.match(app, /tabCount\.textContent = items\.length \? `\$\{completed\}\/\$\{items\.length\}` : "";/);
});

test("Pulsinho: abertura e fechamento com coreografia", () => {
  const app = appSource();
  assert.match(app, /function playPulsinhoOpenChoreography\(chat, from, to, \{ backdrop, teaserMascot, mascotFrom \} = \{\}\)/);
  // curta e leve: sem desfoque animado nem brilho extra
  const body = app.slice(app.indexOf("function playPulsinhoOpenChoreography("), app.indexOf("function finishClosePulsinhoConvo("));
  assert.doesNotMatch(body, /filter: "blur|bd-chat-glow|circle\(/);
  assert.match(app, /chat\.querySelector\("\.bd-teaser-mascot"\)\?\.animate\?\./);
  // elemento compartilhado: o Pulsinho voa do balão ao cabeçalho e volta
  assert.match(app, /function pulsinhoFlyMascot\(source, fromRect, toRect/);
  assert.match(app, /pulsinhoFlyMascot\(teaserMascot, mascotFrom, landAt/);
  assert.match(app, /pulsinhoFlyMascot\(headMascot, headMascot\.getBoundingClientRect\(\), mascotTo/);
  // a tela cresce a partir do balão; pulso desenhado ao pousar
  assert.match(app, /\], \{ duration: PULSINHO_MORPH_OPEN_MS, easing: "cubic-bezier\(\.3,\.75,\.12,1\)" \}\);[\s\S]{0,1400}?playPulsinhoOpenChoreography/);
  // O balão fica por baixo (cópia inerte) e a conversa nasce dele: a pele do
  // balão (mesmas cores e a mesma fala) cobre a tela e se desfaz.
  assert.match(app, /placeholder\.classList\.add\("bd-chat-ghost"\)/);
  assert.match(app, /const skin = pulsinhoMorphSkin\(chat, origin, to\);/);
  assert.match(app, /strokeDashoffset: `\$\{len\}`/);
});

test("Pulsinho no Início: coluna proporcional, alinhada aos cartões e com sugestões", () => {
  const css = read("src/web.css");
  const js = read("src/web-motion.js");
  const app = appSource();
  const html = read("src/index.html");
  assert.match(css, /\.bd-dash \{ grid-template-columns: minmax\(0, 1fr\) clamp\(360px, 22vw, 420px\); \}/);
  assert.match(css, /margin-top: var\(--pn-chat-top, 52px\)/);
  assert.match(js, /--pn-chat-h/);
  // sugestões aparecem no computador até a primeira mensagem
  assert.match(app, /box\.hidden = !\(isPulsinhoConvo\(\) \|\| docked\)/);
  // sem emoji nas sugestões
  const suggest = html.slice(html.indexOf('id="bdChatSuggest"'), html.indexOf('id="pulseCommandForm"'));
  assert.doesNotMatch(suggest, /\p{Extended_Pictographic}/u);
});

test("valores em reais contam suave: largura fixa, conta ao abrir e ao mudar o valor", () => {
  const js = read("src/web-motion.js");
  const css = read("src/web.css");
  assert.match(js, /const COUNT_SEL = /);
  assert.match(js, /function countTo\(el, fromText\)/);
  assert.match(js, /countObserver\.observe\(el, \{ childList: true, characterData: true, subtree: true \}\)/);
  assert.match(js, /el\.style\.minWidth = `\$\{Math\.ceil\(width\)\}px`;/, "largura travada no valor final");
  assert.match(css, /font-variant-numeric: tabular-nums;/);
  // o odômetro (colunas de dígitos rolando) saiu por completo
  assert.doesNotMatch(js, /ODO_|odoRoll|pn-odo/);
  assert.doesNotMatch(css, /\.pn-odo/);
});

test("abertura: Pulsinho voa até o logo e a tela se revela em círculo", () => {
  const app = appSource();
  const html = read("src/index.html");
  assert.match(app, /function playSplashExit\(overlay\)/);
  assert.match(app, /if \(reduceMotion \|\| !playSplashExit\(overlay\)\)/);
  assert.match(app, /overlay\.style\.setProperty\("background", "transparent", "important"\)/);
  assert.match(html, /class="app-loading-word" aria-label="PulseNote"><span style="--i:0">P<\/span>/);
  assert.match(html, /class="app-loading-beat"/);
});

test("criar nota = nota em branco na mesma tela (sem formulário)", () => {
  const app = appSource();
  const css = read("src/web.css");
  const html = read("src/index.html");
  assert.match(app, /function startNewNote\(\{ focusTitle = true, openFolders = false \} = \{\}\)/);
  assert.match(app, /function finalizeNoteDraft\(id\)/);
  // vazio é descartado; com conteúdo vira nota (título da 1ª linha se faltar)
  assert.match(app, /return "discarded";/);
  assert.match(app, /const \{ draft, \.\.\.rest \} = n;/);
  // rascunho fora da biblioteca e das contagens
  assert.match(app, /let notes = state\.notes\.filter\(\(note\) => !note\.draft &&/);
  // fecha, volta, troca de nota e "Criar nota" finalizam o rascunho
  assert.match(app, /const draftResult = finalizeNoteDraft\(id\);\s*closeNoteDetailUI\(\);/);
  assert.match(app, /label\.textContent = "Criar nota";/);
  assert.match(app, /if \(ndDraftIsEmpty\(\)\) \{/);
  // formulário antigo escondido; botão na biblioteca
  assert.match(css, /\.bn-grid > \.bn-form-wrap, #noteFormBackdrop \{ display: none !important; \}/);
  assert.match(html, /id="notesNewNote"/);
});

test("tarefa concluída: faíscas na caixinha", () => {
  const js = read("src/web-motion.js");
  assert.match(js, /window\.pnSpark = pnSpark;/);
  assert.match(js, /const check = e\.target\.closest\?\.\("\.bp-check"\);/);
});

test("fluidez: trocar de tela não força recálculo de layout nem anima sem parar", () => {
  const app = appSource();
  const js = read("src/web-motion.js");
  const css = read("src/web.css");
  // abas respondem no toque (pointerdown), sem esperar o clique
  assert.match(app, /button\.addEventListener\("pointerdown"/);
  // título: cancela a animação anterior em vez de consultar getAnimations()
  assert.match(app, /el\.__pnTitleAnim\?\.cancel\(\);/);
  // gráfico e mapa do Perfil: mesmos dados → nada é medido na troca
  assert.match(app, /if \(fromView && host\.dataset\.pnDataSig === dataSig && host\.firstElementChild\) return;/);
  assert.match(app, /if \(fromView && root\.childElementCount && root\.dataset\.pnDataSig === dataSig\) return;/);
  // revelar ao rolar só com IntersectionObserver (sem getBoundingClientRect)
  const reveal = js.slice(js.indexOf("function armReveal"), js.indexOf("function armReveal") + 1500);
  assert.doesNotMatch(reveal, /getBoundingClientRect/);
  // enfeites infinitos param sozinhos; toque sem atraso de duplo toque
  assert.match(css, /\.pn-glyph, \.pn-glyph \* \{ animation-iteration-count: 2 !important; \}/);
  assert.match(css, /touch-action: manipulation;/);
});

test("fluidez: contagem mede tudo antes de começar a escrever", () => {
  const js = read("src/web-motion.js");
  assert.match(js, /function countMeasure\(el\)/);
  assert.match(js, /const measured = ready\.map\(\(el\) => \[el, countMeasure\(el\)\]\); \/\/ só leituras/);
});

test("fluidez: Configurações e janelas abrem e fecham com movimento", () => {
  const app = appSource();
  const css = read("src/web.css");
  // painel das Configurações: sai deslizando e só depois devolve o conteúdo
  assert.match(app, /let stDrawerExit = null;/);
  assert.match(app, /stDrawerExit = \(\) => \{ finish\(\); anims\.forEach\(\(a\) => a\.cancel\(\)\); \};/);
  assert.match(css, /@keyframes stPush \{ from \{ transform: translateX\(100%\); \}/);
  // modais: entrada com @starting-style e saída com display allow-discrete
  assert.match(css, /\.modal-backdrop \{ transition: opacity \.2s ease, display \.2s allow-discrete; \}/);
  assert.match(css, /\.modal-backdrop\[hidden\] \{ opacity: 0; pointer-events: none;/);
  assert.match(css, /@starting-style \{\s*\.modal-backdrop:not\(\[hidden\]\) \{ opacity: 0; \}/);
});

test("abertura lisa: app monta em pedaços antes do voo do Pulsinho", () => {
  const app = appSource();
  const js = read("src/web-motion.js");
  // a montagem roda com a abertura parada; o voo só começa depois
  assert.match(app, /try \{\s*await mountAppAfterSplashData\(\);\s*\} finally \{\s*leaveSplash\(\);\s*\}/);
  assert.match(app, /setTimeout\(leaveSplash, Math\.max\(0, minShow - performance\.now\(\)\) \+ 1500\);/);
  assert.match(app, /if \(!currentUser \|\| !currentUser\.emailVerified\) \{ leaveSplash\(\); return; \}/);
  // voo nasce num quadro livre
  assert.match(app, /requestAnimationFrame\(\(\) => requestAnimationFrame\(resolve\)\)\);\s*overlay\.classList\.add\("is-leaving"\);/);
  // montagem em pedaços, devolvendo o processador entre eles
  assert.match(app, /const yieldToBrowser = \(\) =>/);
  assert.match(app, /async function renderAllInSteps\(\)/);
  assert.match(app, /await renderAllInSteps\(\);/);
  // ajuste do chat do Início só escreve quando a medida muda
  assert.match(js, /if \(key === lastFit\) return;/);
});

test("sem 'voltar' arrastando a tela: trocar de área não cria histórico", () => {
  const app = appSource();
  assert.match(app, /if \(!fromHistory && previousView !== view\) \{\s*history\.replaceState\(\{ \.\.\.\(history\.state \|\| \{\}\), pnView: view, noteDetail: false \}, ""\);/);
  assert.doesNotMatch(app, /history\.pushState\(\{ \.\.\.\(history\.state \|\| \{\}\), pnView: view, noteDetail: false \}/);
  // nota aberta também não cria entrada, em nenhum aparelho
  assert.doesNotMatch(app, /history\.pushState\(/);
});

test("contagem pousa no valor exato e a linha dos cartões se desenha", () => {
  const js = read("src/web-motion.js");
  assert.match(js, /const easeOut = \(t\) => \(t >= 1 \? 1 : 1 - Math\.pow\(2, -10 \* t\)\);/);
  assert.match(js, /else \{\n\s*countFinish\(el, to\);/, "termina escrevendo o texto exato do app");
  assert.match(js, /function sparkEnter\(section\)/);
  assert.match(js, /clipPath: "inset\(0 100% 0 0\)"/);
});

test("CSS sem regras mortas das telas antigas", () => {
  // classes de versões antigas que nenhum HTML/JS cria mais
  for (const [file, dead] of [["src/styles.css", ".toast-mascot"], ["src/web.css", ".pn-kbd"], ["src/web.css", ".pn-tool-toggle"], ["src/refine.css", ".bd-chat-wave"]]) {
    assert.ok(!new RegExp(`${dead.replace(".", "\\.")}(?![\\w-])`).test(read(file)), `${file} ainda tem ${dead}`);
  }
  // a limpeza tirou ~200 KB do que o app baixa e lê na abertura
  const total = ["styles", "auth", "mobile", "premium", "product-system", "experience", "boards", "refine", "finance-v2", "profile-v3", "web"]
    .reduce((sum, f) => sum + read(`src/${f}.css`).length, 0);
  // +~4 KB em dez/2026: os roxos fixos viraram tokens dos temas (var(--pa-…)).
  assert.ok(total < 718000, `CSS do app: ${total} bytes`);
});
