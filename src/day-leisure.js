// Passatempos do Pulsinho: sem nada marcado e com o tempo bom, ele aproveita.
// Muda a cada bloco de 3 horas e fica igual dentro do bloco, para o desenho
// não trocar sozinho a cada vez que o Início é redesenhado.
// Só desenho, nas mesmas coordenadas dele (0 a 48, ver src/day-sky.js).

// Momentos vizinhos não repetem passatempo entre si: assim a virada de um
// para o outro também muda a cena.
const CALM = ["pesca", "violao", "pintura"];
const POOLS = {
  dawn: CALM,
  day: ["rede", "livro", "bolhas", "musica"],
  dusk: CALM,
  night: ["fogueira", "telescopio"],
};
export const LEISURE = [...POOLS.day, ...CALM, ...POOLS.night, "dormir"];

// Com chuva, frio, vento... ele já está ocupado com o clima.
export function leisureFor({ phase, weatherKind = null, date = new Date() } = {}) {
  const pool = POOLS[phase];
  if (!pool || (weatherKind && weatherKind !== "sol")) return null;
  const block = Math.floor(date.getHours() / 3);
  const day = Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5);
  if (phase !== "night") return pool[(day + block) % pool.length];
  // A madrugada continua a noite de ontem. Um bloco acordado, outro dormindo;
  // a cada três noites ele dorme cedo.
  const night = block < 2 ? day - 1 : day;
  const turn = (block + 2) % 8;
  if ((turn + (night % 3 === 2 ? 1 : 0)) % 2) return "dormir";
  return pool[(night + (turn >> 1)) % pool.length];
}

const paw = (x, y) => `<circle class="sky-paw" cx="${x}" cy="${y}" r="3.600" fill="#8fd3ec"/>`;
const art = (...parts) => `<g class="sky-leisure">${parts.join("")}</g>`;
const note = (x, y, color, delay) => `<g transform="translate(${x} ${y})"><g class="sky-note" style="animation-delay:-${delay}s"><path d="M-3.500 5V-6.500l9-2.500V2.500" fill="none" stroke="${color}" stroke-width="2.200" stroke-linejoin="round"/><path d="M-3.500-5l9-2.500" stroke="${color}" stroke-width="3"/><ellipse cx="-5.500" cy="5" rx="3.200" ry="2.500" fill="${color}"/><ellipse cx="3.500" cy="2.500" rx="3.200" ry="2.500" fill="${color}"/></g></g>`;
const bubble = (x, y, r, delay) => `<g transform="translate(${x} ${y})"><g class="sky-bubble" style="animation-delay:-${delay}s"><circle r="${r}" fill="#fff" fill-opacity=".22" stroke="#fff" stroke-width="1.500"/><path d="M${-r / 2} 0Q${-r / 2} ${-r / 2} 0 ${-r / 2}" fill="none" stroke="#fff" stroke-width="1.700" stroke-linecap="round"/></g></g>`;
const palm = (x, flip) => `<g transform="translate(${x} 0)${flip ? " scale(-1 1)" : ""}"><path d="M-3 49Q-5 12 3-20l5 1Q2 12 4 49z" fill="#7a4a2b"/><path d="M-3.500 36l7-1M-3 22l6.500-1M-1.500 8l6-.5M1-6l5.500.500" stroke="#a3683f" stroke-width="1.600" stroke-linecap="round"/><g class="sky-palm"><path d="M5-21Q-10-34-20-14-8-22 5-21zM5-21Q22-34 29-13 18-22 5-21z" fill="#2f9e5c"/><path d="M5-21Q-4-44-20-34-6-32 5-21zM5-21Q12-45 28-35 14-32 5-21zM5-21Q-6-20-8-4 2-12 5-21zM5-21Q17-19 18-4 8-11 5-21z" fill="#3fbf74"/></g><circle cx="3" cy="-18" r="3" fill="#5d3720"/><circle cx="8" cy="-17" r="3" fill="#7a4a2b"/></g>`;

const ART = {
  rede: {
    eyes: "closed",
    behind: art(palm(-22, false), palm(70, true),
      '<g class="sky-hammock"><path d="M-18 4L-4 14M66 4L52 14" stroke="#fff" stroke-width="1.800" stroke-linecap="round"/><path d="M-5 13Q24 30 53 13 46 48 24 48T-5 13z" fill="#c93d45"/></g>'),
    front: art(
      `<g class="sky-hammock"><path d="M-5 13Q24 59 53 13 50 51 24 51T-5 13z" fill="#f0564f"/><path d="M-3.500 21Q24 65 51.500 21L50 27Q24 67-2 27z" fill="#ffc53d"/><path d="M1 34Q24 62 47 34L43.500 39.500Q24 58 4.500 39.500z" fill="#fff"/>${paw(43, 31)}</g>`),
  },
  livro: {
    eyes: "down",
    behind: "",
    front: art(
      '<path d="M55 41h22v6H55z" fill="#3fbf74"/><path d="M58 35h19v6H58z" fill="#ffc53d"/><path d="M73 35v6M59 41v6" stroke="#fff" stroke-width="2"/>',
      '<path d="M61 24h11v6.500a4.500 4.500 0 01-4.500 4.500h-2a4.500 4.500 0 01-4.500-4.500z" fill="#fff"/><path d="M72 26h1.500a2.500 2.500 0 010 5H72" fill="none" stroke="#fff" stroke-width="1.700"/><path class="sky-steam" d="M64.500 20q-2-3 0-6M69 20q-2-3 0-6" fill="none" stroke="#fff" stroke-width="1.700" stroke-linecap="round"/>',
      '<path d="M23 20.500q1-1.500 2 0M11.500 19.500L4 17M36.500 19.500l7.500-2.500" fill="none" stroke="#1b2350" stroke-width="1.500" stroke-linecap="round"/><g fill="none" stroke="#1b2350" stroke-width="1.500"><circle cx="17.200" cy="20.800" r="5.600"/><circle cx="30.800" cy="20.800" r="5.600"/></g>',
      '<path d="M24 37Q14 31 2 33v3h44v-3Q34 31 24 37z" fill="#fff"/><path d="M24 38.500Q13 33 0 35v14Q13 47 24 52z" fill="#f0564f"/><path d="M24 38.500Q35 33 48 35v14Q35 47 24 52z" fill="#ff8a5c"/><path d="M24 38.500V52" stroke="#c93d45" stroke-width="2"/><path d="M30.500 42.500q4-1.800 11-1.500M30.500 46.500q3-1.200 7-1.300" fill="none" stroke="#fff" stroke-width="1.700" stroke-linecap="round"/>',
      paw(1, 42), paw(47, 42)),
  },
  bolhas: {
    eyes: "open",
    behind: "",
    front: art(
      '<path d="M-3 27L1 42" stroke="#f0564f" stroke-width="2.800" stroke-linecap="round"/><circle cx="-13" cy="19" r="7.500" fill="#fff" fill-opacity=".25" stroke="#fff" stroke-width="1.500"/><path d="M-17 17q1-3 4-3.500" fill="none" stroke="#fff" stroke-width="1.700" stroke-linecap="round"/><ellipse cx="-5" cy="21" rx="3.400" ry="6.500" transform="rotate(-14 -5 21)" fill="none" stroke="#ffc53d" stroke-width="2.800"/>',
      paw(0, 37),
      '<rect x="42" y="33" width="12" height="15" rx="3" fill="#f0564f"/><rect x="44" y="29.500" width="8" height="4.500" rx="1.500" fill="#fff"/><circle cx="48" cy="41" r="3" fill="#fff"/>', paw(42, 39),
      bubble(-32, 6, 5.500, 1.2), bubble(-18, -9, 9, 2.6), bubble(-44, -16, 7.500, 3.8), bubble(-26, -32, 5, 4.6), bubble(4, -20, 4.500, 2)),
  },
  musica: {
    eyes: "closed",
    behind: "",
    front: art(
      '<path d="M1 20C0-10 48-10 47 20" fill="none" stroke="#1b2350" stroke-width="4.600" stroke-linecap="round"/><path d="M8 3Q24-9 40 3" fill="none" stroke="#ff8a5c" stroke-width="1.800" stroke-linecap="round"/><rect x="-5" y="12" width="10" height="18" rx="5" fill="#f0564f"/><rect x="43" y="12" width="10" height="18" rx="5" fill="#f0564f"/><path d="M-1.500 17v7M49.500 17v7" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
      note(64, 10, "#fff", 0.3), note(76, -12, "#ffc53d", 1.6), note(-18, 6, "#fff", 2.6), note(-34, -16, "#ffc53d", 3.7)),
  },
  pesca: {
    eyes: "open",
    behind: art(
      '<ellipse cx="-34" cy="47" rx="25" ry="6.500" fill="#cdeefb"/><ellipse cx="-34" cy="47.800" rx="23" ry="5" fill="#5cb8ec"/>'),
    front: art(
      '<path d="M7 39L-30-16" stroke="#7a4a2b" stroke-width="2.600" stroke-linecap="round"/><path d="M-30-16Q-38 10-38 41" fill="none" stroke="#fff" stroke-width="1.100"/>',
      '<ellipse class="sky-ripple" cx="-38" cy="46" rx="9" ry="2.600" fill="none" stroke="#fff" stroke-width="1.200"/><g class="sky-float"><circle cx="-38" cy="41" r="4.600" fill="#fff"/><path d="M-42.600 41a4.600 4.600 0 019.200 0z" fill="#f0564f"/></g>',
      paw(3, 33),
      '<path d="M8 8Q8-11 24-11T40 8z" fill="#ffc53d"/><path d="M8.800 0Q24 4 39.200 0L40 7H8z" fill="#f0564f"/><path d="M-3 9Q24 1 51 9 40 14 24 14T-3 9z" fill="#ffe08a"/>',
      '<path d="M57 34Q61.500 28 60 23.500 51 22 50 11 59 11 62.500 16.500 66 11 75 11 74 22 65 23.500 63.500 28 68 34z" fill="#7fd6f2"/><path d="M54 14.500l5 5M71 14.500l-5 5" stroke="#fff" stroke-width="1.500" stroke-linecap="round"/><path d="M52 32h21l-3 16H55z" fill="#fff"/><path d="M52.500 34.500h20" stroke="#b9c8ee" stroke-width="2.400"/><path d="M53 34Q62.500 47 72 34" fill="none" stroke="#1b2350" stroke-width="1.500"/>'),
  },
  violao: {
    eyes: "open",
    behind: "",
    front: art(
      '<g transform="translate(1.500 6) rotate(9 20 42) scale(.9)"><path d="M27 40L58 24" stroke="#5d3720" stroke-width="4.400"/><path d="M56 20l9-5 4 7-9 5z" fill="#1b2350"/>',
      '<path d="M4 38Q9 29 17 33 21 35 24 32 31 28 34 35 36 42 29 45 25 47 24 50 20 58 11 55 0 50 4 38z" fill="#7a4a2b"/><path d="M6.500 39.500Q10 32.500 16.500 35.500 21.500 37.500 25 34.500 30 32 31.800 36 33 40.500 28 42.700 23 45 21.800 49 18.500 54.500 12 52.500 3.500 48.500 6.500 39.500z" fill="#ffb04a"/><circle cx="21" cy="42.500" r="3.600" fill="#5d3720"/><path d="M11 48L57 24" stroke="#fff" stroke-width="1.100"/><path d="M9 45.500l3.500 5.500" stroke="#5d3720" stroke-width="2.200" stroke-linecap="round"/></g>',
      paw(45, 38), `<g class="sky-strum">${paw(14, 43)}</g>`,
      note(62, -2, "#ffc53d", 0.6), note(78, -20, "#fff", 2.4), note(-16, 6, "#fff", 3.5)),
  },
  pintura: {
    eyes: "open",
    behind: art(
      '<path d="M-28-6L-40 49M-28-6L-14 49M-28-8V46" stroke="#7a4a2b" stroke-width="2.600" stroke-linecap="round"/>',
      '<rect x="-48" y="-6" width="38" height="31" rx="2" fill="#fff"/><path d="M-45-3h32v25h-32z" fill="#ff8a5c"/><circle cx="-29" cy="8" r="6.500" fill="#ffe08a"/><path d="M-45 13Q-36 7-27 13T-13 12V22H-45z" fill="#3fbf74"/><path d="M-49 26h40" stroke="#a3683f" stroke-width="3" stroke-linecap="round"/>'),
    front: art(
      `<g class="sky-dab"><path d="M1 33L-12 20" stroke="#ffc53d" stroke-width="2.400" stroke-linecap="round"/><path d="M-10.500 21.500L-16 15" stroke="#1b2350" stroke-width="3.400" stroke-linecap="round"/>${paw(2, 33)}</g>`,
      '<path d="M5 9Q-2-3 14-8 32-13 43-3 49 5 41 9 24 3 5 9z" fill="#f0564f"/><path d="M6 9.500Q24 3 41 9.500" fill="none" stroke="#c93d45" stroke-width="2.600" stroke-linecap="round"/><path d="M25-10l1.500-4" stroke="#f0564f" stroke-width="2.600" stroke-linecap="round"/>',
      '<path d="M41 37Q44 28 55 29 67 31 65 40 63 48 52 47 47 46 49 43 50 40 46 41 41 42 41 37z" fill="#e0a467"/><circle cx="50" cy="34" r="2.200" fill="#f0564f"/><circle cx="56.500" cy="33.500" r="2.200" fill="#ffc53d"/><circle cx="60.500" cy="38" r="2.200" fill="#3fbf74"/><circle cx="57" cy="42.500" r="2.200" fill="#fff"/>', paw(43, 39)),
  },
  fogueira: {
    eyes: "open",
    behind: art(
      '<g class="sky-glow" fill="#ff8a5c" fill-opacity=".028">' + Array.from({ length: 16 }, (_, i) => `<circle cx="-28" cy="32" r="${12 + i * 2}"/>`).join("") + '</g><ellipse cx="-28" cy="48" rx="24" ry="5" fill="#ff8a5c" fill-opacity=".35"/>'),
    front: art(
      '<g class="sky-flame"><path d="M-28 10Q-25 17-18 22-11 28-15 37-18 45-28 45T-41 37Q-45 29-37 22-36 26-33 27-34 18-28 10z" fill="#f0564f"/><path d="M-27 21Q-25 26-20 30-16 35-20 40-23 45-28 45T-36 40Q-39 33-34 27-33 31-31 31-31 26-27 21z" fill="#ff8a5c"/><path d="M-28 28Q-22 34-23 39-25 45-28 45T-33 39Q-33 34-28 28z" fill="#ffe08a"/></g>',
      '<path d="M-43 49L-14 42" stroke="#7a4a2b" stroke-width="5" stroke-linecap="round"/><path d="M-42 42L-13 49" stroke="#a3683f" stroke-width="5" stroke-linecap="round"/><path d="M-43 49h.1M-13 49h-.1" stroke="#e0a467" stroke-width="3" stroke-linecap="round"/>',
      '<path d="M6 36L-23 4" stroke="#c98a58" stroke-width="2" stroke-linecap="round"/><g transform="rotate(48 -25 2)"><rect x="-32" y="-3.500" width="14" height="11" rx="3.500" fill="#fff"/><path d="M-28.500 7.500h7a3.500 3.500 0 003.500-3.500h-14a3.500 3.500 0 003.500 3.500z" fill="#e8b27a"/></g>',
      paw(4, 34)),
  },
  telescopio: {
    eyes: "open",
    behind: art(
      '<g transform="translate(20 -24)"><path class="sky-meteor" d="M0 0l22-11" stroke="#fff" stroke-width="2" stroke-linecap="round"/></g>',
      '<path d="M-19 8L-33 49M-19 8L-5 49M-19 8V47" stroke="#a3683f" stroke-width="2.800" stroke-linecap="round"/>'),
    front: art(
      '<g transform="rotate(40 -19 6)"><rect x="-49" y="-2.500" width="32" height="17" rx="2.500" fill="#fff"/><path d="M-49 9h32v3a2.500 2.500 0 01-2.500 2.500h-27A2.500 2.500 0 01-49 12z" fill="#b9c8ee"/><rect x="-53" y="-4.500" width="7" height="21" rx="2.500" fill="#f0564f"/><rect x="-17" y="0" width="12" height="12" fill="#ffc53d"/><rect x="-6" y="2" width="8" height="8" rx="2" fill="#f0564f"/></g><circle cx="-19" cy="9" r="3" fill="#1b2350"/>',
      paw(1, 28),
      '<path class="sky-steam" d="M-54-28l1.800 5.200 5.200 1.800-5.200 1.800-1.800 5.200-1.800-5.200-5.200-1.800 5.200-1.800z" fill="#ffe08a"/>'),
  },
};
const NONE = { behind: "", front: "", eyes: "open" };

export function leisureSvg(id) {
  if (id === "dormir") return { ...NONE, eyes: "closed" };
  return Object.hasOwn(ART, id) ? { ...ART[id] } : { ...NONE };
}
