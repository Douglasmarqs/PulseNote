"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const app = read("src/app.js");
const html = read("src/index.html");
const css = read("src/refine.css");

// Extrai uma função de topo do app.js pelo nome (até o "}" na coluna 0).
function fnSource(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `função ${name} não encontrada`);
  const end = app.indexOf("\n}\n", start);
  return app.slice(start, end + 2);
}

test("balão do Pulsinho: falas palavra por palavra com destaque", () => {
  const escapeHtml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  // eslint-disable-next-line no-new-func
  const words = new Function("escapeHtml", `${fnSource("pulsinhoTeaserWords")}; return pulsinhoTeaserWords;`)(escapeHtml);
  const out = words("Faltam **2 tarefas**, bora?");
  assert.equal(out.count, 5); // "," fica colada em "tarefas" (sem espaço)
  assert.match(out.html, /<strong class="bd-teaser-hl" style="--w:3"><span class="bd-tw" style="--w:1">2<\/span> <span class="bd-tw" style="--w:2">tarefas<\/span><\/strong><span class="bd-tw" style="--w:3">,<\/span>/);
  assert.doesNotMatch(out.html, /\*\*/);
  // Texto do usuário (nome de lista/tarefa) nunca entra como HTML.
  assert.match(words("Lista **“<b>x</b>”**").html, /&lt;b&gt;x&lt;\/b&gt;/);
  // eslint-disable-next-line no-new-func
  const clip = new Function(`${fnSource("pulsinhoTeaserClip")}; return pulsinhoTeaserClip;`)();
  assert.equal(clip("Planejamento do trimestre inteiro"), "Planejamento do trimest…");
  assert.equal(clip("Ler"), "Ler");
});

test("balão do Pulsinho: tópicos, novidade de hábitos e atalhos que navegam", () => {
  const calls = fnSource("pulsinhoTeaserCalls");
  for (const topic of ["overdue", "event", "tasks", "habits", "news", "spend", "lists", "tip"]) assert.match(calls, new RegExp(`topic: "${topic}"`));
  assert.match(calls, /Agora tem \*\*Hábitos\*\*/);
  assert.match(calls, /go: "habits"/);
  const run = fnSource("runPulsinhoTeaserAction");
  assert.match(run, /setPlannerTab\("habits"\)/);
  assert.match(run, /openSettingsSection\("integracoes"\)/);
  // Deslizar troca a fala; o toque continua abrindo a conversa.
  const bind = fnSource("bindPulsinhoTeaser");
  assert.match(bind, /goToPulsinhoTeaser\(pulsinhoTeaserIndex \+ \(dx < 0 \? 1 : -1\)/);
  assert.match(bind, /swallowClick/);
  // Ao terminar de entrar, a fala vira texto parado (iPhone).
  assert.match(fnSource("setPulsinhoTeaserActive"), /is-settled/);
  assert.match(css, /\.bd-teaser-slide\.is-settled \.bd-tw/);
  assert.match(css, /prefers-reduced-motion[\s\S]*\.bd-tw/);
});

test("apresentação para quem chega: 6 dicas, só para conta nova, marcada como vista", () => {
  const tour = fnSource("pulsinhoTourCalls");
  assert.equal((tour.match(/topic: "/g) || []).length, 6);
  for (const topic of ["welcome", "spend", "habits", "reminders", "lists", "whatsapp"]) assert.match(tour, new RegExp(`topic: "${topic}"`));
  assert.match(tour, /finish: true/);
  assert.match(tour, /go: "whatsapp"/);
  // Conta nova começa com a apresentação; conta antiga com dados não vê.
  assert.match(app, /pulsinhoTourDone: false,\n\s+preferredWorkspace/);
  assert.match(app, /if \(typeof parsed\.pulsinhoTourDone !== "boolean"\) parsed\.pulsinhoTourDone = hasUserData\(parsed\);/);
  assert.match(fnSource("finishPulsinhoTour"), /state\.pulsinhoTourDone = true;\n\s+saveState\(\);/);
  assert.match(fnSource("setPulsinhoTeaserActive"), /index === pulsinhoTeaserCallsCache\.length - 1\) finishPulsinhoTour\(\)/);
});

test("conversa: sugestão 'O que você sabe fazer?' e hábitos na apresentação", () => {
  const suggest = html.slice(html.indexOf('id="bdChatSuggest"'), html.indexOf("</div>", html.indexOf('id="bdChatSuggest"')));
  const first = suggest.match(/data-chat-suggest="([^"]+)"/)[1];
  assert.equal(first, "O que você sabe fazer?");
  assert.match(suggest, /Criar hábito beber 8 copos de água por dia/);
  assert.match(app, /acompanho seus hábitos \(“bebi 2 copos”\)/);
  const { HELP_RE } = (() => {
    const src = read("api/_lib/pulsinhoBrain.js");
    const m = src.match(/const HELP_RE = (\/.+\/);/);
    // eslint-disable-next-line no-new-func
    return { HELP_RE: new Function(`return ${m[1]};`)() };
  })();
  assert.ok(HELP_RE.test("o que voce sabe fazer ?") || HELP_RE.test("o que voce sabe fazer"));
});

test("versões de cache (temas Órbita e Brisa do mar)", () => {
  assert.match(html, /\/src\/app\.js\?v=123/);
  assert.match(html, /\/src\/planner-v2\.css\?v=12/);
  assert.match(html, /\/src\/push-notifications\.js\?v=36/);
  assert.match(html, /\/src\/refine\.css\?v=17/);
  assert.match(read("src/sw.js"), /const CACHE_NAME = "pulsenote-v145";/);
  for (const file of ["src/app/profile.js", "src/app/recurring.js", "src/app/xlsx-export.js"]) assert.match(read(file), /app\.js\?v=123/);
});

test("balão no visual do site: vidro índigo, borda em degradê, rabinho e batimento", () => {
  // Rabinho preso na parte reta da borda: o fundo cobre a borda e o traço só faz os dois lados.
  assert.match(html, /<svg class="bd-teaser-tail" viewBox="0 0 30 40" aria-hidden="true"><path class="bd-tail-paper" d="M26 21 L20 21 [^"]+Z"\/><path class="bd-tail-ink" d="M20\.75 21 [^"]+ 20\.75 37"\/><\/svg>/);
  assert.match(html, /<svg class="bd-teaser-ecg" viewBox="0 0 62 18" aria-hidden="true"><path class="bd-ecg-base" [^>]+><path class="bd-ecg-beat" pathLength="100" [^>]+><\/svg>/);
  assert.match(html, /<span class="bd-teaser-body">\s*<span class="bd-teaser-name">/);
  assert.doesNotMatch(css, /comic/);
  assert.match(css, /\.bd-teaser-bubble \{[^}]*border: 1\.5px solid transparent;[^}]*linear-gradient\(145deg, var\(--pb-a\) 0%, var\(--pb-a\) 15%[^}]*padding-box,[^}]*var\(--pb-edge\) 15%[^}]*border-box;[^}]*filter: drop-shadow\(0 12px 20px var\(--pb-glow\)\);/);
  assert.match(css, /\.bd-teaser-tail \{ position: absolute; left: -21\.5px; top: -1\.5px;/);
  assert.match(css, /\.bd-tail-paper \{ fill: var\(--pb-a\); \}/);
  // Tema escuro: cor de destaque do tema misturada à cor do cartão (manual e pelo sistema).
  assert.match(css, /:root\[data-theme="dark"\] :is\(\.bd-chat-teaser, \.bd-chat-skin\), :root\[data-theme="brisa"\] :is\(\.bd-chat-teaser, \.bd-chat-skin\), :root\[data-theme="orbita"\] :is\(\.bd-chat-teaser, \.bd-chat-skin\) \{\s*--pb-a: color-mix\(in srgb, var\(--pa-t90\) 30%, var\(--bd-card\)\);/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\) :is\(\.bd-chat-teaser, \.bd-chat-skin\) \{\s*--pb-a: color-mix/);
  assert.match(css, /\.bd-teaser-topic\.tone-amber \{ --tc: #9a5600; \}/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\) \.bd-teaser-topic\.tone-amber \{ --tc: #ffc86b; \}/);
  // Pulso de luz no batimento enquanto ele fala.
  assert.match(css, /\.bd-chat-teaser\.is-talking \.bd-teaser-ecg \.bd-ecg-beat \{ animation: pnEcg/);
  assert.match(css, /\.bd-teaser-ecg \.bd-ecg-beat \{ animation: none !important; \}/);
  // Boquinha mexe só enquanto as palavras chegam; para com movimento reduzido.
  assert.match(css, /\.bd-chat-teaser\.is-talking \.bd-teaser-mascot \.bd-mascot__pulse \{ animation: pnMouth/);
  assert.match(css, /prefers-reduced-motion[\s\S]*\.bd-teaser-chip, \.bd-teaser-mascot \.bd-mascot__pulse, \.bd-teaser-ecg \.bd-ecg-beat \{ animation: none !important; \}/);
  const active = fnSource("setPulsinhoTeaserActive");
  assert.match(active, /teaser\.classList\.add\("is-talking"\)/);
  assert.match(active, /pulsinhoTeaserTalkTimer = setTimeout\(\(\) => teaser\.classList\.remove\("is-talking"\)/);
});

test("Configurações: WhatsApp conectado mostra só o status, sem o número", () => {
  const app = read("src/app.js");
  assert.match(app, /setText\("stQuickWaSub", linked \? "Conectado" : "Anote gastos e tarefas por mensagem"\);/);
  assert.match(app, /set\("stWaStatus", linked \? "Conectado" : "Desconectado"\);/);
  assert.doesNotMatch(app, /Conectado • \+\$\{state\.whatsappLinkedPhone\}/);
});

test("letras do balão mais leves: destaque discreto (tom lilás e traço fino)", () => {
  assert.match(css, /\.bd-teaser-text \{ font-size: 15px; line-height: 1\.46; font-weight: 500;/);
  const hl = css.slice(css.indexOf("  .bd-teaser-hl {"), css.indexOf("}", css.indexOf("  .bd-teaser-hl {")));
  assert.match(hl, /font-weight: 620;/);
  assert.match(hl, /background-position: 0 100%; background-size: 100% 1\.5px;/);
  assert.doesNotMatch(hl, /font-weight: 800|\.4em/, "nada de negrito pesado nem marca-texto grosso");
  assert.match(css, /@keyframes pnHl \{ from \{ background-size: 0% 1\.5px; \} \}/);
  // Escuro: tom claro da cor do tema em vez de branco puro.
  assert.match(css, /--pb-text: var\(--pa-t12\); --pb-hl: var\(--pa-t30\);/);
  // A sombra do atalho principal não é cortada pela faixa rolável.
  assert.match(css, /padding: 4px 14px 14px 8px; margin: -4px 0 -14px -8px;/);
});

test("transição balão ↔ conversa: a tela nasce do balão de fala e volta para ele", () => {
  const app = read("src/app.js");
  assert.match(app, /function pulsinhoMorphSkin\(chat, bubbleRect, box\)/);
  assert.match(app, /const bubbleFrom = teaser \? chat\.querySelector\("#bdChatTeaser \.bd-teaser-bubble"\)\?\.getBoundingClientRect\(\) : null;/);
  assert.match(app, /clipPath: pulsinhoClipFor\(landing, box, 20\)/, "fecha no balão de fala, não no cartão inteiro");
  // Mensagens surgem com o mesmo "pop" da conversa, a partir do rabinho de quem falou.
  assert.match(app, /pulsinhoVisibleItems\(chat\)\.reverse\(\)\.forEach/);
  assert.match(app, /transform: "translateY\(12px\) scale\(\.92\)", transformOrigin: origin/);
  // O Pulsinho pousa depois do recolhimento: nunca falta no balão.
  assert.match(app, /duration: PULSINHO_MORPH_CLOSE_MS \+ 30, back: true/);
  assert.match(css, /\.bd-chat-skin \{[^}]*position: absolute; inset: 0;[^}]*pointer-events: none;/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\) :is\(\.bd-chat-teaser, \.bd-chat-skin\)/);
});
