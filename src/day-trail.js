// Início › "Seus compromissos de hoje": a trilha do dia. Cada compromisso,
// tarefa ou conta de hoje é uma bandeira na colina, na ordem do dia, e o
// Pulsinho espera na próxima com o objeto dela na mão. Concluiu: a bandeira
// sobe e ele anda até a seguinte. A cena só acompanha os dados (compara o
// antes e o depois), então também reage ao que foi feito no Planner, no
// WhatsApp ou em outro aparelho.
// O desenho é decorativo (aria-hidden): a lista logo abaixo diz o mesmo.

import { daySkyHtml, moveSky } from "./day-sky.js?v=1";
import { propFor, propSvg } from "./day-props.js?v=1";

export const MAX_STOPS = 5;
const SOON = 30;      // minutos antes da hora em que ele avisa
const AHEAD = 60;     // com hora marcada longe, ele adianta o que não tem hora
const SKY_H = 144;    // altura da cena (igual ao CSS)
const LAND_H = 76;

const round = (value) => Math.round(value * 100) / 100;
const minutesOf = (hm) => (/^\d{2}:\d{2}$/.test(hm || "") ? Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) : null);

// Altura do chão, em px a partir de baixo: atrás ficam as bandeiras, na
// frente anda o Pulsinho. x vai de 0 a 1 na largura da cena.
export const ridge = (x) => round(41 + 6 * Math.sin(x * 5.2 + 0.6) + 2.5 * Math.sin(x * 11 + 1));
export const path = (x) => round(17 + 3.5 * Math.sin(x * 6.3 + 2.4) + 1.5 * Math.sin(x * 12));

// Da lista do dia para a trilha. Função pura.
export function trailModel(items, now = new Date()) {
  const clock = now.getHours() * 60 + now.getMinutes();
  const keys = new Map(); // dado antigo sem id pode repetir a chave
  const stops = (items || []).map((item) => {
    const twin = keys.get(item.key) || 0;
    keys.set(item.key, twin + 1);
    const at = item.kind === "overdue" ? null : minutesOf(item.time);
    // Dia inteiro (aniversário, feriado): faz parte do dia, mas não é algo a concluir.
    const allDay = item.kind === "event" && at === null;
    const done = Boolean(item.done || item.past);
    const left = at === null ? null : at - clock;
    return {
      key: twin ? `${item.key}#${twin}` : item.key, kind: item.kind, title: String(item.title || "Sem título"), time: at === null ? "" : item.time, done, left, allDay, income: Boolean(item.income),
      late: !done && item.kind === "overdue",
      soon: !done && left !== null && left >= 0 && left <= SOON,
      rank: item.kind === "overdue" || item.wasLate ? `0 ${item.date || ""} ${item.key}` : `${allDay ? "0z" : at === null ? (item.kind === "bill" ? 3 : 2) : 1} ${item.time || ""} ${item.key}`,
    };
  }).sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
  const open = (stop) => !stop.done && !stop.allDay;
  let current = stops.findIndex(open);
  if (current !== -1 && stops[current].left > AHEAD) {
    const free = stops.findIndex((stop) => open(stop) && stop.left === null && stop.kind !== "bill");
    if (free !== -1) current = free;
  }
  const total = stops.filter((stop) => !stop.allDay).length;
  const doneCount = stops.filter((stop) => stop.done && !stop.allDay).length;
  return { stops, current, total, doneCount, allDone: total > 0 && current === -1 };
}

// Cabem 5 bandeiras; com mais, a janela acompanha a próxima.
export function trailWindow({ stops, current }) {
  const at = current === -1 ? stops.length - 1 : current;
  const start = Math.max(0, Math.min(at - 1, stops.length - MAX_STOPS));
  const shown = stops.slice(start, start + MAX_STOPS);
  const spread = Math.min(0.66, 0.3 * (shown.length - 1));
  return shown.map((stop, i) => ({
    ...stop, current: start + i === current,
    x: round(shown.length === 1 ? 0.6 : 0.52 - spread / 2 + (spread * i) / (shown.length - 1)),
  }));
}

export function stopLine(stop) {
  const { title, kind, left, time } = stop;
  if (stop.allDay) return `Hoje: ${title}`;
  if (stop.done) return kind === "event" ? `Já passou: ${title}` : `Feita: ${title}`;
  if (stop.late) return `Atrasada: ${title}`;
  if (stop.soon) return left === 0 ? `É agora: ${title}` : `Em ${left} min: ${title}`;
  if (kind === "event" && left < 0) return `Agora: ${title}`;
  if (time) return `${left < 0 ? "Era às" : "Às"} ${time}: ${title}`;
  return stop.income ? `Entra hoje: ${title}` : kind === "bill" ? `Vence hoje: ${title}` : `Ainda hoje: ${title}`;
}

const PRAISE = { profissional: "Concluída.", amigavel: "Feito!", parceiro: "Aí sim!", carinhoso: "Que orgulho!" };
const FINISH = { profissional: "Dia concluído. Bom trabalho.", amigavel: "Tudo feito por hoje!", parceiro: "Zeramos o dia!", carinhoso: "Tudo feito! Agora descansa um pouquinho." };

export function doneLine(model, tone = "amigavel") {
  if (model.allDone) return FINISH[tone] || FINISH.amigavel;
  return `${PRAISE[tone] || PRAISE.amigavel} ${stopLine(model.stops[model.current])}`;
}

export function countLine({ total, doneCount }) {
  const left = total - doneCount;
  if (!left) return "";
  return `${left === 1 ? "Falta 1" : `Faltam ${left}`} hoje${doneCount ? `, ${doneCount === 1 ? "1 já foi" : `${doneCount} já foram`}` : ""}.`;
}

function hill(height, dot) {
  const top = Array.from({ length: 41 }, (_, i) => `${i ? "L" : "M"}${round(i * 2.5)} ${round(LAND_H - height(i / 40))}`).join("");
  return dot ? top : `${top}L100 ${LAND_H}L0 ${LAND_H}z`;
}
const LAND = `<svg class="bd-sky-land" viewBox="0 0 100 ${LAND_H}" preserveAspectRatio="none">
        <path class="is-back" d="M0 34C12 12 25 14 38 32s25 18 36 2 18-15 26-6v48H0z"/>
        <path class="is-mid" d="${hill(ridge)}"/><path class="sky-way" d="${hill((x) => ridge(x) - 5, true)}"/>`;
const LAND_FRONT = `<svg class="bd-sky-land is-near" viewBox="0 0 100 ${LAND_H}" preserveAspectRatio="none"><path class="is-front" d="${hill((x) => path(x) + 3)}"/></svg>`;

const FLAG = `<svg viewBox="0 0 34 46"><path class="sky-pole" d="M8 45V3"/><circle class="sky-knob" cx="8" cy="3" r="2.400"/><g class="sky-cloth"><path d="M9 5q7-3.500 12 0t11 0v14q-6 3.500-11 0t-12 0z"/><path class="sky-tick" d="M15.500 12l3.300 3.300 6-6.300"/></g></svg>`;

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const railAt = (x, height) => `translate(${round(x * 100)}%, ${-height}px)`;
const smooth = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// host: elemento da cena. overlay(weather) devolve o botão do clima.
// tone(): jeito do Pulsinho. onPick(key): a pessoa tocou numa bandeira.
export function createTrail(host, { overlay = () => "", tone = () => "amigavel", onPick = () => {} } = {}) {
  let sceneKey = "";
  let stateKey = "";
  let model = null;
  let shown = [];
  let x = 0.5;          // onde o Pulsinho está (ou para onde vai)
  let step = null;      // { animation, from, to } enquanto anda
  let prop = "";
  let timers = [];
  let waiting = null;   // atualização que espera a faísca chegar
  let turn = 0;
  let goTimer = 0;      // ele comemora um instante antes de sair andando
  const warned = new Set();

  const $ = (selector) => host.querySelector(selector);
  const later = (fn, ms) => { const id = window.setTimeout(() => { timers = timers.filter((t) => t !== id); fn(); }, ms); timers.push(id); return id; };
  const calm = () => still() || !host.getClientRects().length || document.hidden;

  function hush() { $(".sky-say")?.classList.remove("is-on"); host.classList.remove("is-saying"); }
  let hushTimer = 0;
  function say(text, at = x, ms = 3600) {
    const bubble = $(".sky-say");
    if (!bubble || !text || !host.clientWidth) return;
    bubble.firstElementChild.textContent = text;
    const width = host.clientWidth;
    const half = bubble.offsetWidth / 2;
    const center = Math.max(half + 8, Math.min(width - half - 8, at * width));
    bubble.style.left = `${round(center)}px`;
    bubble.style.setProperty("--tail", `${round(Math.max(-half + 16, Math.min(half - 16, at * width - center)))}px`);
    bubble.classList.add("is-on");
    host.classList.add("is-saying");
    window.clearTimeout(hushTimer);
    hushTimer = window.setTimeout(hush, ms);
  }

  function setProp(id) {
    if (prop === id) return;
    prop = id;
    const hand = $(".sky-hold");
    if (!hand) return;
    hand.innerHTML = id ? propSvg(id) : "";
    if (id && !calm()) hand.animate([{ transform: "scale(0)" }, { transform: "scale(1.18)", offset: 0.65 }, { transform: "none" }], { duration: 380, easing: "ease-out" });
  }

  const whereNow = () => {
    if (!step) return x;
    const progress = step.animation.effect?.getComputedTiming().progress ?? 1;
    return step.from + (step.to - step.from) * smooth(progress);
  };

  function place(to) {
    step?.animation.cancel();
    step = null;
    x = to;
    const walker = $(".sky-walker");
    if (walker) walker.style.transform = railAt(to, path(to));
    $(".bd-sky")?.classList.remove("is-walking", "is-left");
  }

  function walk(to, then = () => {}) {
    const from = whereNow();
    const distance = Math.abs(to - from);
    if (calm() || distance < 0.01) { place(to); then(); return; }
    const walker = $(".sky-walker");
    step?.animation.cancel();
    walker.style.transform = railAt(to, path(to));
    const frames = Array.from({ length: 19 }, (_, i) => { const at = from + (to - from) * smooth(i / 18); return { transform: railAt(at, path(at)) }; });
    const animation = walker.animate(frames, { duration: Math.min(1500, 380 + distance * 1900) });
    const mine = { animation, from, to };
    step = mine;
    x = to;
    const scene = $(".bd-sky");
    scene.classList.add("is-walking");
    scene.classList.toggle("is-left", to < from);
    animation.onfinish = () => { if (step !== mine) return; place(to); then(); };
  }

  function cheer(big) {
    const scene = $(".bd-sky");
    if (!scene || calm()) return;
    scene.classList.add("is-joy", "is-hop");
    later(() => scene.classList.remove("is-hop"), 740);
    later(() => { if (!model?.allDone) scene.classList.remove("is-joy"); }, 1300);
    if (big) confetti(scene);
  }

  function confetti(scene) {
    const colors = ["#ffc53d", "#ff7a5c", "#3fbf74", "#ffffff", "#7feaf0", "#b9a2ff"];
    const box = document.createElement("span");
    box.className = "sky-party";
    const width = host.clientWidth;
    for (let i = 0; i < 26; i += 1) {
      const bit = document.createElement("i");
      bit.style.background = colors[i % colors.length];
      bit.style.left = `${round(x * 100)}%`;
      box.append(bit);
      const side = ((i * 37) % 100) / 50 - 1;
      const dx = side * width * 0.42;
      const up = -(46 + ((i * 53) % 48));
      bit.animate([
        { transform: "translate(0, 0) rotate(0)", opacity: 1 },
        { transform: `translate(${round(dx * 0.6)}px, ${up}px) rotate(${round(side * 260)}deg)`, opacity: 1, offset: 0.35, easing: "ease-in" },
        { transform: `translate(${round(dx)}px, 62px) rotate(${round(side * 720)}deg)`, opacity: 0.9 },
      ], { duration: 1500 + ((i * 71) % 600), delay: (i % 5) * 40, easing: "cubic-bezier(.15,.7,.4,1)", fill: "both" });
    }
    scene.append(box);
    later(() => box.remove(), 2500);
  }

  // Bandeiras: aproveita as que já existem para que deslizem e subam.
  function drawStops() {
    const row = $(".sky-stops");
    if (!row) return;
    const old = new Map([...row.children].map((el) => [el.dataset.key, el]));
    // Só mexe na ordem do que mudou de lugar: mover o elemento recomeçaria a animação dele.
    shown.forEach((stop, i) => {
      let el = old.get(stop.key);
      old.delete(stop.key);
      if (!el) {
        el = document.createElement("span");
        el.dataset.key = stop.key;
        el.innerHTML = FLAG;
        if (row.dataset.ready) {
          el.dataset.fresh = "";
          el.addEventListener("animationend", () => el.removeAttribute("data-fresh"), { once: true });
        }
      }
      el.className = `sky-stop${stop.done ? " is-done" : stop.allDay ? " is-day" : stop.late ? " is-late" : ""}${stop.current ? " is-now" : ""}${stop.soon ? " is-soon" : ""}`;
      el.style.transform = railAt(stop.x, ridge(stop.x) - 3);
      if (row.children[i] !== el) row.insertBefore(el, row.children[i] || null);
    });
    old.forEach((el) => el.remove());
    row.dataset.ready = "1";
  }

  const target = () => {
    const now = shown.find((stop) => stop.current) || (model.allDone ? shown.at(-1) : shown[0]);
    return now ? now.x : 0.5;
  };
  const holding = () => {
    const now = model.stops[model.current] || (model.allDone ? null : model.stops[0]);
    return now ? propFor(now) : "";
  };

  function apply(next) {
    window.clearTimeout(goTimer);
    const before = model;
    model = next;
    shown = trailWindow(model);
    const was = new Map((before?.stops || []).map((stop) => [stop.key, stop.done]));
    const finished = model.stops.filter((stop) => stop.done && was.get(stop.key) === false && stop.kind !== "event");
    const changedSpot = before && before.stops[before.current]?.key !== model.stops[model.current]?.key;
    drawStops();
    const scene = $(".bd-sky");
    scene.classList.toggle("is-rest", model.allDone);
    if (!model.allDone) scene.classList.remove("is-joy");
    else if (!finished.length) scene.classList.add("is-joy");
    const reopened = model.stops.some((stop) => !stop.done && was.get(stop.key) === true);
    if (!finished.length && (changedSpot || reopened)) hush();
    const go = () => walk(target(), () => {
      setProp(holding());
      if (finished.length) { if (model.allDone) cheer(true); say(doneLine(model, tone()), x, model.allDone ? 5200 : 3800); }
    });
    if (!before || calm()) { place(target()); setProp(holding()); if (model.allDone) scene.classList.add("is-joy"); if (finished.length) say(doneLine(model, tone())); return; }
    if (finished.length) { cheer(false); goTimer = later(go, 480); } else go();
  }

  // Do botão da lista até a bandeira: um ponto de luz em arco.
  function spark({ x: startX, y: startY, key }, arrive) {
    const flag = [...host.querySelectorAll(".sky-stop")].find((el) => el.dataset.key === key)?.querySelector("svg") || $(".bd-sky-pulsinho");
    const rect = flag?.getBoundingClientRect();
    if (!rect || calm() || rect.bottom < 0 || rect.top > window.innerHeight) { arrive(); return; }
    const endX = rect.left + rect.width / 2;
    const endY = rect.top + rect.height / 3;
    const dot = document.createElement("span");
    dot.className = "sky-spark";
    dot.setAttribute("aria-hidden", "true");
    document.body.append(dot);
    const bend = Math.min(startY, endY) - 26;
    const frames = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      const px = startX + (endX - startX) * t;
      const py = (1 - t) ** 2 * startY + 2 * (1 - t) * t * bend + t * t * endY;
      return { transform: `translate(${round(px)}px, ${round(py)}px) scale(${round(0.7 + Math.sin(t * Math.PI) * 0.6)})` };
    });
    const animation = dot.animate(frames, { duration: 430, easing: "cubic-bezier(.45,.05,.55,.95)", fill: "both" });
    animation.onfinish = () => dot.remove();
    arrive.timer = later(() => { dot.remove(); arrive(); }, 430);
  }

  function build(sky, weather, askHtml) {
    step?.animation.cancel();
    step = null;
    timers.forEach((id) => window.clearTimeout(id));
    timers = [];
    host.innerHTML = `${daySkyHtml(sky, weather, {
      busy: true,
      stage: (mascot) => `${LAND}</svg><span class="sky-stops"></span>${LAND_FRONT}<span class="sky-walker">${mascot}</span>`,
    })}<button type="button" class="sky-touch" aria-label="Perguntar ao Pulsinho o que vem agora"></button>${askHtml}<span class="sky-say" role="status"><span></span></span>`;
    prop = "";
  }

  // De perto: o olhar acompanha a linha em que a pessoa está.
  function look(key) {
    const scene = $(".bd-sky");
    if (!scene) return;
    const stop = shown.find((item) => item.key === key);
    scene.style.setProperty("--look", stop ? `${Math.max(-3, Math.min(3, round((stop.x - x) * 14)))}px` : "0px");
    host.querySelectorAll(".sky-stop").forEach((el) => el.classList.toggle("is-hint", Boolean(stop) && el.dataset.key === key));
  }

  function touch(event) {
    if (!model) return;
    const box = host.getBoundingClientRect();
    const px = (event.clientX - box.left) / box.width;
    const high = event.clientY - box.top < SKY_H - 62;
    const near = event.detail && high ? shown.filter((stop) => Math.abs(stop.x + 0.03 - px) * box.width < 28).sort((a, b) => Math.abs(a.x - px) - Math.abs(b.x - px))[0] : null;
    if (near) { say(stopLine(near), near.x + 0.03); onPick(near.key); return; }
    const scene = $(".bd-sky");
    if (!scene.classList.contains("is-hop")) { scene.classList.add("is-hop"); later(() => scene.classList.remove("is-hop"), 740); }
    const lines = model.allDone ? [doneLine(model, tone())] : [stopLine(model.stops[model.current] || model.stops[0]), countLine(model)].filter(Boolean);
    say(lines[turn % lines.length]);
    turn += 1;
  }
  host.addEventListener("click", (event) => { if (event.target.closest(".sky-touch")) touch(event); });

  return {
    // from: { x, y, key } do toque que concluiu, para a faísca sair dali.
    update(items, { sky, weather = null, from = null, now = new Date() }) {
      const next = trailModel(items, now);
      const askHtml = overlay(weather);
      const newScene = JSON.stringify([sky.phase, weather, askHtml]);
      if (newScene !== sceneKey) {
        sceneKey = newScene;
        waiting = null;
        build(sky, weather, askHtml);
        const old = model;
        if (old) { shown = trailWindow(old); drawStops(); place(target()); setProp(holding()); }
        stateKey = "";
      } else moveSky($(".bd-sky"), sky);
      const key = JSON.stringify(next.stops.map(({ left, rank, ...stop }) => stop));
      if (key !== stateKey) {
        stateKey = key;
        if (waiting) { window.clearTimeout(waiting.timer); waiting = null; }
        if (from) {
          const arrive = () => { waiting = null; apply(next); };
          waiting = arrive;
          spark(from, arrive);
        } else apply(next);
      } else if (!waiting) model = next;
      // Avisa uma vez quando a hora está chegando.
      const near = next.stops[next.current];
      if (near?.soon && !warned.has(near.key) && !calm()) {
        warned.add(near.key);
        // Quem acabou de concluir algo já ouve isso no "Feito! Em 20 min: ...".
        if (!from) later(() => { if (model?.stops[model.current]?.key === near.key) say(stopLine(near), x, 6000); }, 900);
      }
    },
    look,
    reset() { timers.forEach((id) => window.clearTimeout(id)); timers = []; step?.animation.cancel(); step = null; waiting = null; model = null; sceneKey = ""; stateKey = ""; host.innerHTML = ""; host.classList.remove("is-saying"); },
  };
}
