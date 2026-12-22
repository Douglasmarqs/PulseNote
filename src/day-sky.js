// Início › "Seus compromissos de hoje" sem nada marcado: uma paisagem do dia
// no lugar de um ícone. O sol (ou a lua) fica na posição da hora de verdade e
// o Pulsinho descansa na colina; à noite ele dorme. Só desenho: tudo aqui é
// decorativo (aria-hidden); o que se lê fica no texto abaixo.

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

export function skyTitle({ phase }) {
  return phase === "night" ? "Noite livre por aqui" : phase === "dusk" ? "Fim de tarde livre" : "Dia livre por aqui";
}

// Trajeto do astro: a mesma parábola de skyAt, em coordenadas 0–100.
const ARC = `M${LEFT} ${HORIZON} Q50 ${HORIZON - RISE * 2} ${LEFT + SPAN} ${HORIZON}`;
const STARS = [[8, 22, 2], [16, 46, 2], [24, 12, 3], [45, 30, 2], [54, 12, 2], [62, 42, 3], [71, 16, 2], [84, 30, 2], [92, 14, 3]];

export function daySkyHtml(sky) {
  return `<span class="bd-sky" data-phase="${sky.phase}" style="--sky-x:${sky.x}%;--sky-y:${sky.y}%" aria-hidden="true">
      <span class="bd-sky-stars">${STARS.map(([x, y, size], i) => `<i style="left:${x}%;top:${y}%;width:${size}px;height:${size}px;animation-delay:-${i * 0.7}s"></i>`).join("")}</span>
      <svg class="bd-sky-arc" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${ARC}"/></svg>
      <span class="bd-sky-orb"><i></i></span>
      <span class="bd-sky-clouds"><i></i><i></i></span>
      <svg class="bd-sky-land" viewBox="0 0 360 80" preserveAspectRatio="none">
        <path class="is-back" d="M0 38C44 14 92 16 138 34s88 20 130 2 66-16 92-6v50H0z"/>
        <path class="is-mid" d="M0 54c52-20 104-12 152 0s96 8 134-8 56-10 74-4v38H0z"/>
        <path class="is-front" d="M0 70c60-14 118-10 176-2s120 4 184-12v24H0z"/>
      </svg>
      <span class="bd-sky-pulsinho"><svg viewBox="0 0 48 48">
        <circle class="is-body" cx="24" cy="24" r="22"/><ellipse class="is-shine" cx="17" cy="12" rx="8" ry="4.500" transform="rotate(-28 17 12)"/>
        <g class="is-awake"><circle cx="17.500" cy="20" r="2.700"/><circle cx="30.500" cy="20" r="2.700"/></g>
        <path class="is-asleep" d="M14.500 20.500q3 2.600 6 0M27.500 20.500q3 2.600 6 0"/>
        <path class="is-pulse" d="M11 30h7l2.400-3.600 3 7 2.600-5 1.600 1.600H37"/>
      </svg><b>z</b><b>z</b></span>
    </span>`;
}

// A cada volta do relógio só o astro anda; o resto do desenho não recomeça.
export function moveSky(element, sky) {
  if (!element) return;
  element.style.setProperty("--sky-x", `${sky.x}%`);
  element.style.setProperty("--sky-y", `${sky.y}%`);
}
