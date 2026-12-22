"use strict";
// Trilha do dia: o Pulsinho acompanha as tarefas de hoje no Início.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = read("src/app.js");
const css = read("src/day-sky.css");
function load() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-trilha-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const name of ["day-sky", "day-props", "day-trail"]) fs.writeFileSync(path.join(dir, `${name}.js`), read(`src/${name}.js`));
  return import(pathToFileURL(path.join(dir, "day-trail.js")).href);
}
const at = (hm) => new Date(2026, 11, 22, Number(hm.slice(0, 2)), Number(hm.slice(3)));
const task = (id, time = "", more = {}) => ({ kind: "task", key: `task:${id}`, title: id, time, ...more });

test("a ordem é a do dia: atrasadas, com hora, sem hora e contas; concluir não troca ninguém de lugar", async () => {
  const { trailModel } = await load();
  const items = [
    { kind: "bill", key: "bill:luz", title: "Luz" }, task("tarde", "15:00"), task("livre"), task("cedo", "08:00"),
    { kind: "overdue", key: "task:velha", title: "velha", date: "2026-12-20" }, { kind: "event", key: "event:r", title: "r", time: "09:00", past: true },
  ];
  const order = ["task:velha", "task:cedo", "event:r", "task:tarde", "task:livre", "bill:luz"];
  const model = trailModel(items, at("10:00"));
  assert.deepEqual(model.stops.map((stop) => stop.key), order);
  assert.equal(model.current, 0);
  assert.equal(model.doneCount, 1, "compromisso que já terminou conta como passado");
  const after = trailModel(items.map((item) => item.key === "task:velha" ? { ...item, done: true, wasLate: true } : item.key === "task:tarde" ? { ...item, done: true } : item), at("10:00"));
  assert.deepEqual(after.stops.map((stop) => stop.key), order);
  assert.equal(after.stops[after.current].key, "task:cedo");
  assert.equal(trailModel([task("a", "", { done: true })], at("10:00")).allDone, true);
  assert.equal(trailModel([], at("10:00")).allDone, false);
});

test("dia inteiro não trava a trilha; com hora marcada longe, ele adianta o que não tem hora", async () => {
  const { trailModel, stopLine, doneLine } = await load();
  const day = { kind: "event", key: "event:a", title: "Aniversário da Ana", time: "" };
  const now = (items, hm = "10:00") => { const model = trailModel(items, at(hm)); return model.stops[model.current]?.key; };
  assert.equal(now([day, task("a"), task("b")]), "task:a");
  assert.equal(now([day, task("a", "", { done: true }), task("b")]), "task:b");
  const end = trailModel([day, task("a", "", { done: true })], at("10:00"));
  assert.equal(end.allDone, true);
  assert.equal(doneLine(end), "Tudo feito por hoje!");
  const only = trailModel([day], at("10:00"));
  assert.equal(only.allDone, false);
  assert.equal(stopLine(only.stops[0]), "Hoje: Aniversário da Ana");
  const night = { kind: "event", key: "event:n", title: "Jantar", time: "19:00" };
  assert.equal(now([night, task("a")]), "task:a");
  assert.equal(now([night, task("a")], "18:10"), "event:n");
  assert.equal(stopLine(trailModel([{ ...night, time: "09:30" }], at("10:00")).stops[0]), "Agora: Jantar");
  assert.equal(stopLine(trailModel([{ kind: "bill", key: "b", title: "Salário", income: true }], at("10:00")).stops[0]), "Entra hoje: Salário");
});

test("tarefa que repete: a próxima leva a hora e o lembrete, e o desfazer a retira", () => {
  assert.match(app, /createTask\(task\.title, "Pendente", task\.priority, dueDate, "", task\.dueTime \|\| "", task\.reminder \?\? 15\)/);
  assert.match(app, /task\.repeatOf === id && task\.status === "Pendente"/);
  for (const file of ["src/planner-v2.css", "src/finance-v2.css", "src/boards.css"]) assert.doesNotMatch(read(file), /3px var\(--bd-focus\)/, "anel de foco válido");
});

test("cabem 5 bandeiras e a próxima está sempre à vista, dentro da cena", async () => {
  const { trailModel, trailWindow, MAX_STOPS, ridge, path: road } = await load();
  for (let total = 1; total <= 14; total += 1) for (let done = 0; done <= total; done += 1) {
    const model = trailModel(Array.from({ length: total }, (_, i) => task(String.fromCharCode(97 + i), "", { done: i < done })), at("10:00"));
    const shown = trailWindow(model);
    assert.equal(shown.length, Math.min(total, MAX_STOPS));
    assert.equal(shown.some((stop) => stop.current), done < total);
    for (const [i, stop] of shown.entries()) {
      assert.ok(stop.x >= 0.18 && stop.x <= 0.86, `${total}/${done}: ${stop.x}`);
      if (i) assert.ok(stop.x - shown[i - 1].x > 0.15);
      assert.ok(ridge(stop.x) > road(stop.x) + 8, "a bandeira fica atrás dele");
    }
  }
});

test("frases: o que vem agora, quanto falta e o jeito escolhido", async () => {
  const { trailModel, stopLine, doneLine, countLine } = await load();
  const line = (item, hm = "10:00") => stopLine(trailModel([item], at(hm)).stops[0]);
  assert.equal(line(task("Remédio", "10:20")), "Em 20 min: Remédio");
  assert.equal(line(task("Remédio", "10:00")), "É agora: Remédio");
  assert.equal(line(task("Remédio", "14:00")), "Às 14:00: Remédio");
  assert.equal(line(task("Remédio", "08:00")), "Era às 08:00: Remédio");
  assert.equal(line(task("Remédio")), "Ainda hoje: Remédio");
  assert.equal(line({ kind: "bill", key: "b", title: "Luz" }), "Vence hoje: Luz");
  assert.equal(line({ kind: "overdue", key: "t", title: "Luz", date: "2026-12-01" }), "Atrasada: Luz");
  const model = trailModel([task("a", "", { done: true }), task("b"), task("c")], at("10:00"));
  assert.equal(doneLine(model, "parceiro"), "Aí sim! Ainda hoje: b");
  assert.equal(countLine(model), "Faltam 2 hoje, 1 já foi.");
  const end = trailModel([task("a", "", { done: true })], at("10:00"));
  for (const tone of ["profissional", "amigavel", "parceiro", "carinhoso", "outro"]) assert.ok(doneLine(end, tone).length > 8);
  assert.equal(countLine(end), "");
});

test("Início: concluir na própria lista, com desfazer, sem botão dentro de botão", () => {
  assert.match(app, /data-agenda-check="\$\{escapeHtml\(item\.id\)\}" aria-pressed=/);
  assert.match(app, /aria-label="Concluir: \$\{title\}"/);
  const row = app.slice(app.indexOf('return `<li class="bd-ag'), app.indexOf("</li>`;", app.indexOf('return `<li class="bd-ag')));
  assert.doesNotMatch(row, /<li[^>]*role="button"/);
  assert.match(app, /updateTaskStatus\(id, status, \{ home: true \}\);/);
  assert.match(app, /actionLabel: "Desfazer", onAction: \(\) => \{\s*if \(state\.tasks\.find/);
  assert.match(app, /t\.status === "Concluida" && t\.completedAt === todayIso/, "atrasada concluída hoje continua na lista");
  assert.match(app, /item\.repeatOf === task\.id\)\) return "";/, "reabrir e concluir de novo não duplica a próxima");
  assert.match(read("src/index.html"), /id="bdTrail" hidden/);
});

test("título da pessoa nunca vira HTML na cena e movimento reduzido é respeitado", () => {
  const trail = read("src/day-trail.js");
  assert.match(trail, /firstElementChild\.textContent = text/);
  assert.doesNotMatch(trail, /innerHTML = [^;]*title/);
  assert.match(trail, /prefers-reduced-motion/);
  assert.match(css, /\.bd-sky \*, \.bd-sky::before, \.sky-say/);
  const sw = read("src/sw.js");
  for (const file of ["day-trail", "day-props", "day-leisure"]) assert.match(sw, new RegExp(`"/src/${file}\\.js"`));
});

test("a lista não foge do dedo: espera a pessoa parar e ignora toque logo após mudar", () => {
  assert.match(app, /BD_AGENDA_HOLD = 1800/);
  assert.match(app, /event\.detail && performance\.now\(\) - bdAgendaMovedAt < BD_AGENDA_GUARD/);
  assert.match(app, /if \(previousView !== view\) flushHomeRest\(\);/, "trocar de tela não mostra dado velho");
});

test("próxima repetição: nunca nasce atrasada e respeita o fim do mês", () => {
  const src = app.match(/function nextRecurringDate[\s\S]*?\n}/)[0];
  const next = (todayIso, dueDate, recurrence) => new Function("todayIso", "toLocalIso", `${src}; return nextRecurringDate(${JSON.stringify({ dueDate, recurrence })});`)(
    todayIso, (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  assert.equal(next("2026-12-22", "2026-12-22", "diaria"), "2026-12-23");
  assert.equal(next("2026-12-22", "2026-12-19", "diaria"), "2026-12-22");
  assert.equal(next("2026-12-22", "2026-12-25", "diaria"), "2026-12-26");
  assert.equal(next("2026-12-22", "2026-12-01", "semanal"), "2026-12-22");
  assert.equal(next("2027-01-31", "2027-01-31", "mensal"), "2027-02-28");
  assert.equal(next("2026-12-22", "2026-08-31", "mensal"), "2026-12-31");
  assert.equal(next("2026-12-22", "2026-12-22", null), "");
});

test("chaves repetidas viram bandeiras separadas", async () => {
  const { trailModel } = await load();
  const bill = { kind: "bill", key: "bill:Luz", title: "Luz" };
  assert.deepEqual(trailModel([bill, bill], at("10:00")).stops.map((stop) => stop.key), ["bill:Luz", "bill:Luz#1"]);
});
