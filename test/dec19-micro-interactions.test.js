// 19/12/2026: microinterações das listas de UX que cabiam e faltavam.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { appSource } = require("./helpers/app-source");

const app = appSource();
const motion = fs.readFileSync(path.join(__dirname, "../src/web-motion.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "../src/web.css"), "utf8");

test("excluir que recolhe: tarefas, séries, lançamentos e notas", () => {
  assert.match(app, /async function pnRemoveSmooth\(selector, mutate\)/);
  assert.match(app, /prefersReducedMotion\(\) \|\| typeof targets\[0\]\.animate !== "function"\) \{ mutate\(\); return; \}/);
  assert.match(app, /await pnRemoveSmooth\(`\[data-task-id="\$\{CSS\.escape\(id\)\}"\]`/);
  assert.match(app, /await pnRemoveSmooth\(rowSelector,/);
  assert.match(app, /await pnRemoveSmooth\(`\[data-fin-id="\$\{CSS\.escape\(id\)\}"\]`/);
  assert.match(app, /await pnRemoveSmooth\(`#notesList \[data-note-id="\$\{CSS\.escape\(id\)\}"\]`/);
  // A folha da tarefa fecha logo depois de confirmar.
  assert.match(app, /deleteTask\(task\.id, \{ onConfirmed: \(\) => closeTaskSheet\(true\) \}\)/);
  assert.match(css, /body\.pn-quiet-render :is\(\.pt-card/);
});

test("deslizar da borda fecha a nota sem segunda animação", () => {
  assert.match(motion, /if \(t\.clientX > 24\) return;/);
  assert.match(motion, /dx > width \* 0\.33 \|\| v > 0\.55/);
  assert.match(motion, /ndWrap\.dataset\.swipedOut = "1"/);
  assert.match(motion, /ndDetail\.classList\.contains\("is-writing"\)/);
  assert.match(app, /!modal\.dataset\.swipedOut && !notesPanelMode\(\)/);
});

test("interruptor que estica e estrela que pulsa", () => {
  assert.match(css, /\.st-switch:active:not\(:disabled\) i \{ width: 24px; \}/);
  assert.match(css, /\.st-switch\[aria-checked="true"\]:active:not\(:disabled\) i \{ transform: translateX\(12px\); \}/);
  assert.match(css, /@keyframes pnStarPop/);
  assert.match(app, /star\.classList\.add\(star\.classList\.contains\("is-on"\) \? "pn-pop" : "pn-unpop"\)/);
});
