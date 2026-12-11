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

test("versões de cache do balão novo", () => {
  assert.match(html, /\/src\/app\.js\?v=108/);
  assert.match(html, /\/src\/refine\.css\?v=12/);
  assert.match(read("src/sw.js"), /const CACHE_NAME = "pulsenote-v120";/);
  for (const file of ["src/app/profile.js", "src/app/recurring.js", "src/app/xlsx-export.js"]) assert.match(read(file), /app\.js\?v=108/);
});

test("balão de quadrinhos: rabinho, contorno de tinta e boquinha falando", () => {
  // Rabinho preso na parte reta da borda: papel cobre a borda e a tinta só faz os dois lados.
  assert.match(html, /<svg class="bd-teaser-tail" viewBox="0 0 30 40" aria-hidden="true"><path class="bd-tail-paper" d="M29 21 L20 21 [^"]+Z"\/><path class="bd-tail-ink" d="M21\.2 21 [^"]+ 21\.2 37"\/><\/svg>/);
  assert.match(html, /<span class="bd-teaser-body">\s*<span class="bd-teaser-name">/);
  assert.match(css, /\.bd-teaser-bubble \{[^}]*border: 2\.5px solid var\(--comic-ink\);[^}]*filter: drop-shadow\(3px 4px 0 var\(--comic-shadow\)\);/);
  assert.match(css, /\.bd-teaser-tail \{ position: absolute; left: -22\.5px; top: -2\.5px;/);
  // Papel claro também no tema escuro; tópicos com cores fortes no papel.
  assert.match(css, /:root\[data-theme="aurora"\] \.bd-chat-teaser, :root\[data-theme="eclipse"\] \.bd-chat-teaser \{\s*--comic-paper: #f7f5ff;/);
  assert.match(css, /\.bd-teaser-bubble \.bd-teaser-topic\.tone-amber \{ color: #9a5600;/);
  // Boquinha mexe só enquanto as palavras chegam; para com movimento reduzido.
  assert.match(css, /\.bd-chat-teaser\.is-talking \.bd-teaser-mascot \.bd-mascot__pulse \{ animation: pnMouth/);
  assert.match(css, /prefers-reduced-motion[\s\S]*\.bd-teaser-mascot \.bd-mascot__pulse \{ animation: none !important; \}|\.bd-teaser-chip, \.bd-teaser-mascot \.bd-mascot__pulse \{ animation: none !important; \}/);
  const active = fnSource("setPulsinhoTeaserActive");
  assert.match(active, /teaser\.classList\.add\("is-talking"\)/);
  assert.match(active, /pulsinhoTeaserTalkTimer = setTimeout\(\(\) => teaser\.classList\.remove\("is-talking"\)/);
});
