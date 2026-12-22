// Início › "Seus compromissos de hoje" sem nada marcado: uma paisagem do dia
// no lugar de um ícone. O sol (ou a lua) fica na posição da hora de verdade e
// o Pulsinho descansa na colina; à noite ele dorme. Só desenho: tudo aqui é
// decorativo (aria-hidden); o que se lê fica no texto abaixo.
// Com o clima ligado (src/day-weather.js), a cena também mostra o tempo lá
// fora e o Pulsinho se vira: guarda-chuva, gorro, óculos, pipa...

const DAY_START = 5 * 60;   // o sol nasce às 5h e se põe às 19h; depois, a lua
const DAY_END = 19 * 60;
const LEFT = 9;             // por onde o astro anda, em % da cena
const SPAN = 82;
const HORIZON = 78;
const RISE = 60;

const round = (value) => Math.round(value * 100) / 100;

// Onde está o astro agora. progress: 0 = nascendo, 1 = se pondo.
export function skyAt(date = new Date()) {
  const minutes = date.getHours() * 60 + date.getMinutes();
  const isDay = minutes >= DAY_START && minutes < DAY_END;
  const progress = isDay
    ? (minutes - DAY_START) / (DAY_END - DAY_START)
    : ((minutes - DAY_END + 1440) % 1440) / (1440 - (DAY_END - DAY_START));
  const phase = !isDay ? "night" : minutes < 7 * 60 ? "dawn" : minutes < 16.5 * 60 ? "day" : "dusk";
  return {
    phase, isDay, progress: round(progress),
    x: round(LEFT + SPAN * progress),
    y: round(HORIZON - RISE * 4 * progress * (1 - progress)),
  };
}

export function skyTitle({ phase }, weather = null) {
  const [moment, end] = phase === "night" ? ["Noite livre", " por aqui"] : phase === "dusk" ? ["Fim de tarde livre", ""] : ["Dia livre", " por aqui"];
  return moment + (weather ? weather.title : end);
}

// Trajeto do astro: a mesma parábola de skyAt, em coordenadas 0–100.
const ARC = `M${LEFT} ${HORIZON} Q50 ${HORIZON - RISE * 2} ${LEFT + SPAN} ${HORIZON}`;
const STARS = [[8, 22, 2], [16, 46, 2], [24, 12, 3], [45, 30, 2], [54, 12, 2], [62, 42, 3], [71, 16, 2], [84, 30, 2], [92, 14, 3]];

// ── Clima ──────────────────────────────────────────────────────────
// Acessórios desenhados nas mesmas coordenadas do Pulsinho (0 a 48).
const umbrella = (flip) => `<g class="sky-gear sky-sway"><path d="M44 ${flip?-20:-26}V33q0 6-5.500 6" fill="none" stroke="#1b2350" stroke-width="2.400" stroke-linecap="round"/>${flip
 ?`<path d="M10-34Q18-8 44-6 70-8 78-34 70-26 61-30 53-22 44-28 35-22 27-30 18-26 10-34z" fill="#ff8a5c"/><path d="M44-6Q31-14 27-30 35-22 44-28 53-22 61-30 57-14 44-6z" fill="#ffb27d"/>`
 :`<path d="M10 0Q14-29 44-29T78 0Q72-6 66.500 0 61-6 55-0 49.500-6 44 0 38.500-6 33 0 27-6 21.500 0 16-6 10 0z" fill="#ffc53d"/><path d="M33 0Q33-22 44-29 55-22 55 0 49.500-6 44 0 38.500-6 33 0z" fill="#ffe08a"/><path d="M44-29v-4" stroke="#1b2350" stroke-width="2.400" stroke-linecap="round"/>`}<circle cx="44" cy="31" r="3.600" fill="#8fd3ec"/></g>`;
const BEHIND = { // atrás do corpo
  cogumelo: `<g class="sky-gear"><path d="M13-10h24q-3 28 3 57H10q6-29 3-57z" fill="#f6ead7"/><path d="M-14-6Q-10-40 25-40T64-6Q60 1 25 1T-14-6z" fill="#f0564f"/><path d="M-14-6Q-2-1 25-1T64-6Q60 2 25 2T-14-6z" fill="#c93d45"/><g fill="#fff"><ellipse cx="8" cy="-22" rx="6" ry="5"/><ellipse cx="30" cy="-31" rx="7" ry="4.500"/><ellipse cx="48" cy="-16" rx="5" ry="4.500"/><circle cx="24" cy="-13" r="3.500"/></g></g>`,
  capa: `<g class="sky-gear"><path d="M24-7Q29-3 33 0 51 6 50 26 50 45 40 47H8Q-2 45-2 26-2 6 15 0 21-2 24-7z" fill="#ffc53d"/><path d="M10 46h10v5H8q-1-3 2-5zM28 46h10q3 2 2 5H28z" fill="#e2572f"/></g>`,
  guardasol: `<g class="sky-gear"><path d="M-14 46L4-34" stroke="#fff" stroke-width="2.600" stroke-linecap="round"/><path d="M-32-20Q-22-46 5-38T36-6Q26-12 20-10 12-19 3-15-6-24-15-19-24-25-32-20z" fill="#ff6f5e"/><path d="M-15-19Q-10-37 5-38 18-32 20-10 12-19 3-15-6-24-15-19z" fill="#fff"/></g>`,
};
const FRONT = { // na frente do corpo
  guarda: umbrella(false), virado:umbrella(true),
  capa: `<g class="sky-gear"><path fill-rule="evenodd" d="M24 0a24 24 0 100 48 24 24 0 000-48zm0 8.500c10 0 17 5.500 17 14.500s-7 13-17 13S7 32 7 23 14 8.500 24 8.500z" fill="#ffc53d"/><path d="M24 36v11.500" stroke="#d99a16" stroke-width="1.600"/><circle cx="28" cy="40" r="1.400" fill="#a96f08"/><circle cx="28" cy="44.500" r="1.400" fill="#a96f08"/><path d="M9 12Q24 3 39 12" fill="none" stroke="#ffe08a" stroke-width="2" stroke-linecap="round"/></g>`,
  folha: `<g class="sky-gear sky-sway"><path d="M44-12q3 24 0 45" fill="none" stroke="#2f8f55" stroke-width="2.800" stroke-linecap="round"/><path d="M4-6Q18-36 50-33 76-30 86-8 64 2 44-6 22 4 4-6z" fill="#3fbf74"/><path d="M4-6Q26-18 46-19 68-18 86-8M46-19q-4-7-1-13M30-15q-5-5-5-11M62-16q4-6 3-11" fill="none" stroke="#22834a" stroke-width="1.700" stroke-linecap="round"/><circle cx="44" cy="31" r="3.600" fill="#8fd3ec"/></g>`,
  oculos: `<g class="sky-gear sky-shades"><path d="M8 17.500h32" stroke="#10163f" stroke-width="2.400"/><path d="M9 16.500h13.500v4a6 6 0 01-6 6h-1.500a6 6 0 01-6-6zM25.500 16.500H39v4a6 6 0 01-6 6h-1.500a6 6 0 01-6-6z" fill="#10163f"/><path d="M12 19l3-1.500M28.500 19l3-1.500" stroke="#7feaf0" stroke-width="1.600" stroke-linecap="round"/></g>`,
  cafe: `<g class="sky-gear"><path d="M40 28h13v8a5 5 0 01-5 5h-3a5 5 0 01-5-5z" fill="#fff"/><path d="M53 30h2a3 3 0 010 7h-2" fill="none" stroke="#fff" stroke-width="2"/><path d="M41.500 28h10" stroke="#7a4a2b" stroke-width="2.400"/><path class="sky-steam" d="M44 23q-2-3 0-6M49 23q-2-3 0-6" fill="none" stroke="#fff" stroke-width="1.700" stroke-linecap="round"/><circle cx="40" cy="34" r="3.400" fill="#8fd3ec"/></g>`,
  gorro: `<g class="sky-gear"><path d="M4 14Q5-8 24-8T44 14z" fill="#e2483f"/><path d="M12 6l3-9M24 5v-12M36 6l-3-9" stroke="#f57a6c" stroke-width="1.700" stroke-linecap="round"/><rect x="1.500" y="8.500" width="45" height="7.500" rx="3.750" fill="#fff"/><circle cx="24" cy="-10" r="5.500" fill="#fff"/><path d="M4 36q20 11 40 0l1 6q-21 11-42 0z" fill="#e2483f"/><path d="M34 41l8-1 3 14h-8z" fill="#c93a35"/><path d="M37.500 54v3M41 54v3M44 54v3" stroke="#c93a35" stroke-width="1.500"/><g class="sky-puff" fill="#fff"><circle cx="1" cy="30" r="2.600"/><circle cx="-4" cy="27" r="3.600"/></g></g>`,
  pipa: `<g class="sky-gear"><g class="sky-kite"><path d="M4 30Q-40 14-66-26" fill="none" stroke="#fff" stroke-width="1" opacity=".85"/><path d="M-66-50l14 18-14 20-14-20z" fill="#ffc53d"/><path d="M-66-50v38l-14-20z" fill="#ff7a5c"/><path d="M-80-32h28M-66-50v38" stroke="#1b2350" stroke-width="1" opacity=".5"/><path d="M-66-12q8 6 2 12t3 12" fill="none" stroke="#ff7a5c" stroke-width="2" stroke-linecap="round"/></g><circle cx="4" cy="31" r="3.600" fill="#8fd3ec"/></g>`,
  lanterna: `<g class="sky-gear"><g opacity=".45"><circle class="sky-steam" cx="50" cy="35" r="17" fill="#ffd76a"/></g><path d="M45 28q5-8 10 0" fill="none" stroke="#1b2350" stroke-width="1.800"/><rect x="44" y="28" width="12" height="15" rx="3" fill="#1b2350"/><rect x="46.500" y="31" width="7" height="9" rx="1.500" fill="#ffe28a"/><circle cx="44" cy="30" r="3.400" fill="#8fd3ec"/></g>`,
  coco: `<g class="sky-gear"><path d="M49 28l5-13" stroke="#ff6f5e" stroke-width="2" stroke-linecap="round"/><circle cx="47" cy="37" r="8" fill="#6f4a2f"/><ellipse cx="47" cy="31.500" rx="6" ry="2.300" fill="#fff"/></g>`,
};

const CLOUD_BANK = `<span class="sky-bank"><svg viewBox="0 0 360 62" preserveAspectRatio="none"><path class="c1" d="M0 0h360v30q-18 20-42 8-16 22-44 8-20 18-46 2-22 20-50 2-20 16-46 0-24 18-48-2-20 14-40-2-24 14-44-10z"/><path class="c2" d="M0 0h360v16q-24 18-50 4-24 20-54 2-26 18-56 0-24 16-52 0-28 18-56 0-26 16-50 0-24 12-42-6z"/></svg></span>`;
const COVERED = new Set(["chuva", "temporal", "neve", "nublado", "neblina"]);

// O que ele usa: [atrás, na frente]. À noite ele dorme, então ficam só as
// coisas que fazem sentido dormindo (menos no temporal: aí ele acorda).
// busy: na trilha, a mão esquerda segura o objeto da tarefa (sem pipa nem guarda-sol).
function gearFor({ kind, gear }, night, busy) {
  if (kind === "chuva") return [BEHIND[gear] ? [gear] : [], FRONT[gear] ? [gear] : []];
  if (kind === "temporal") return [[], ["virado"]];
  if (kind === "frio" || kind === "neve") return [[], ["gorro"]];
  if (kind === "neblina") return [[], ["lanterna"]];
  if (night) return [[], []];
  if (busy && kind === "calor") return [[], ["oculos", "coco"]];
  if (busy && kind === "vento") return [[], []];
  return { sol: [[], ["oculos"]], calor: [["guardasol"], ["oculos", "coco"]], vento: [[], ["pipa"]], nublado: [[], ["cafe"]] }[kind] || [[], []];
}

const drops = (count, step) => Array.from({ length: count }, (_, i) => `<i style="left:${round((i * 37.7) % 104 - 2)}%;--t:${(i * 53) % 150}px;animation-delay:-${round((i * 0.173 * step) % step)}s;opacity:${round(0.4 + (i % 4) * 0.14)}"></i>`).join("");

function weatherLayer({ kind, level }) {
  let html = COVERED.has(kind) ? CLOUD_BANK : "";
  if (kind === "chuva" || kind === "temporal") {
    html += `<span class="sky-rain">${drops([16, 30, 46][level - 1], 0.85)}</span><span class="sky-puddle"><i style="left:36%"></i><i style="left:50%;animation-delay:-.7s"></i><i style="left:88%;animation-delay:-1.2s"></i></span>`;
  }
  if (kind === "neve") html += `<span class="sky-snow">${drops(26, 6)}</span>`;
  if (kind === "temporal") html += '<svg class="sky-bolt" viewBox="0 0 26 58"><path d="M15 0L2 31h9L7 58 25 22H14L20 0z"/></svg>';
  if (kind === "neblina") html += '<span class="sky-fog"><i style="top:34px;opacity:.7"></i><i style="top:66px;animation-delay:-5s;opacity:.6"></i><i style="top:98px;animation-delay:-9s;opacity:.9"></i></span>';
  if (kind === "vento") html += '<svg class="sky-wind" viewBox="0 0 360 148" preserveAspectRatio="none"><path d="M-10 62q60-18 120 0t120-4 140 0"/><path style="animation-delay:-1.4s" d="M-10 92q70 14 130-2t110 6 140-8"/><path style="animation-delay:-2.2s" d="M-10 28q50 12 110 2t130 4 140-2"/></svg><i class="sky-leaf" style="top:70px"></i><i class="sky-leaf is-green" style="top:104px;animation-delay:-2.4s"></i>';
  return html;
}

const LAND = `<svg class="bd-sky-land" viewBox="0 0 360 80" preserveAspectRatio="none">
        <path class="is-back" d="M0 38C44 14 92 16 138 34s88 20 130 2 66-16 92-6v50H0z"/>
        <path class="is-mid" d="M0 54c52-20 104-12 152 0s96 8 134-8 56-10 74-4v38H0z"/>
        <path class="is-front" d="M0 70c60-14 118-10 176-2s120 4 184-12v24H0z"/>
      </svg>`;

// weather: { kind, level, gear } de describeWeather + rainGear, ou null.
// leisure: { behind, front, eyes } do passatempo (src/day-leisure.js).
// stage(mascote): troca a colina e o lugar do Pulsinho (src/day-trail.js).
export function daySkyHtml(sky, weather = null, { leisure = null, stage = null, busy = false } = {}) {
  const night = sky.phase === "night";
  const [behind, front] = weather ? gearFor(weather, night, busy) : [[], []];
  // Com um passatempo, os óculos escuros saem: cobririam o olhar.
  if (leisure && front.includes("oculos")) front.splice(front.indexOf("oculos"), 1);
  const coat = front.includes("capa");
  const face = `<g class="is-look"><g class="is-awake"><circle cx="17.500" cy="20" r="2.700"/><circle cx="30.500" cy="20" r="2.700"/></g></g>
        <path class="is-glad" d="M14.500 21.500q3-4.500 6 0M27.500 21.500q3-4.500 6 0"/>
        <path class="is-asleep" d="M14.500 20.500q3 2.600 6 0M27.500 20.500q3 2.600 6 0"/>
        <path class="is-pulse" d="M11 30h7l2.400-3.600 3 7 2.600-5 1.600 1.600H37"/>`;
  const frontHtml = front.map((name) => FRONT[name]).join("");
  const state = `${front.includes("oculos") ? " has-shades" : ""}${weather?.kind === "temporal" || leisure?.eyes === "open" ? " is-up" : ""}${leisure ? ` eyes-${leisure.eyes}` : ""}${busy ? " is-busy" : ""}`;
  const mascot = `<span class="bd-sky-pulsinho"><svg viewBox="0 0 48 48">
        ${leisure?.behind || ""}${behind.map((name) => BEHIND[name]).join("")}<circle class="is-body" cx="24" cy="24" r="22"/><ellipse class="is-shine" cx="17" cy="12" rx="8" ry="4.500" transform="rotate(-28 17 12)"/>
        ${coat ? frontHtml + face : face + frontHtml}${leisure?.front || ""}${busy ? '<g class="sky-hold"></g>' : ""}
      </svg><b>z</b><b>z</b></span>`;
  return `<span class="bd-sky${state}" data-phase="${sky.phase}"${weather ? ` data-weather="${weather.kind}"` : ""} style="--sky-x:${sky.x}%;--sky-y:${sky.y}%" aria-hidden="true">
      <span class="bd-sky-stars">${STARS.map(([x, y, size], i) => `<i style="left:${x}%;top:${y}%;width:${size}px;height:${size}px;animation-delay:-${i * 0.7}s"></i>`).join("")}</span>
      <svg class="bd-sky-arc" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${ARC}"/></svg>
      <span class="bd-sky-orb"><i></i></span>
      ${weather && COVERED.has(weather.kind) ? "" : '<span class="bd-sky-clouds"><i></i><i></i></span>'}
      ${stage ? stage(mascot) : LAND + mascot}${weather ? weatherLayer(weather) : ""}
    </span>`;
}

// A cada volta do relógio só o astro anda; o resto do desenho não recomeça.
export function moveSky(element, sky) {
  if (!element) return;
  element.style.setProperty("--sky-x", `${sky.x}%`);
  element.style.setProperty("--sky-y", `${sky.y}%`);
}
