// api/_lib/taskRepeat.js
// ============================================================
// Lembretes que se repetem, lidos da frase sem IA:
//   "me lembra de tomar remédio todo dia às 8h por 7 dias"
//   "toda segunda até o fim do mês", "todo mês dia 10 por 3 meses"
// Devolve a frequência (diaria | semanal | mensal), o fim (repeatCount ou
// repeatUntil), a primeira data quando a frase a define (dia da semana /
// dia do mês) e o texto SEM essas palavras — o título não fica
// "tomar remédio todo dia por 7 dias".
// "até sexta" sozinho é prazo, não repetição: só conta com uma frequência
// ou um "por N dias".
// ============================================================

const WEEKDAYS = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const WEEKDAY_RE = "(domingo|segunda|terca|quarta|quinta|sexta|sabado)s?(?:[- ]feiras?)?";
const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const NUMBER_WORDS = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15, vinte: 20, trinta: 30,
};
const NUMBER_RE = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;

// Mesmo tamanho do original (cada letra vira uma letra), para recortar o
// texto original pelas posições achadas no texto sem acento.
function fold(text) {
  return String(text || "").split("").map((c) => (c.normalize("NFD")[0] || c).toLowerCase()).join("");
}

function toNumber(word) {
  return NUMBER_WORDS[word] ?? Number(word);
}

function isoOf(date) {
  return date.toISOString().slice(0, 10);
}
function parseIso(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function addDays(iso, n) {
  const date = parseIso(iso);
  date.setUTCDate(date.getUTCDate() + n);
  return isoOf(date);
}
function addMonths(iso, n) {
  const date = parseIso(iso);
  const day = date.getUTCDate();
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return isoOf(target);
}
function nextWeekday(fromIso, weekday) {
  const date = parseIso(fromIso);
  const diff = (weekday - date.getUTCDay() + 7) % 7;
  return addDays(fromIso, diff);
}
function monthEnd(iso) {
  const date = parseIso(iso);
  return isoOf(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
}
function validDate(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? isoOf(date) : "";
}

const FREQ_PATTERNS = [
  // "todo dia 10" (dia do mês) antes de "todo dia" (diário). Não confunde
  // com horário: "todo dia 8h", "todo dia 8 da manhã", "todo dia às 8".
  { re: /\b(?:todo|cada) dia (\d{1,2})(?!\s*(?:h\b|:|horas?|hs\b|da manha|da tarde|da noite|\d))(?:\s+de cada mes| do mes)?\b/, freq: "mensal", monthDay: 1 },
  { re: /\b(?:todos os dias|todo santo dia|todo dia|todos os dia|diariamente|cada dia|a cada dia|1x por dia|uma vez por dia|uma vez ao dia)\b/, freq: "diaria" },
  { re: new RegExp(`\\b(?:toda|todas as|todo|todos os|a cada|cada)\\s+${WEEKDAY_RE}\\b`), freq: "semanal", weekday: 1 },
  { re: /\b(?:toda semana|todas as semanas|semanalmente|uma vez por semana|1x por semana|cada semana|a cada semana)\b/, freq: "semanal" },
  { re: /\b(?:todo mes|todos os meses|mensalmente|uma vez por mes|1x por mes|cada mes|a cada mes|todo inicio de mes)\b/, freq: "mensal" },
];

const COUNT_RE = new RegExp(`\\b(?:por|durante|pelos proximos|pelas proximas|nos proximos|nas proximas|ao longo de|pelo periodo de)\\s+(?:mais\\s+)?${NUMBER_RE}\\s+(dias?|semanas?|mes(?:es)?)\\b`);
const TIMES_RE = new RegExp(`\\b${NUMBER_RE}\\s+vezes\\b`);
const UNTIL_PATTERNS = [
  { re: /\bate (?:o )?(?:fim|final) (?:do|deste|desse) mes\b/, until: (start) => monthEnd(start) },
  { re: /\bate (?:o )?(?:fim|final) (?:da|desta|dessa) semana\b/, until: (start) => nextWeekday(start, 0) },
  { re: /\bate (?:o )?(?:fim|final) do ano\b/, until: (start) => `${start.slice(0, 4)}-12-31` },
  { re: /\bate amanha\b/, until: (start, today) => addDays(today, 1) },
  { re: new RegExp(`\\bate (?:o )?(?:dia )?(\\d{1,2}) de (${MONTHS.join("|")})(?: de (\\d{4}))?\\b`), until: (start, today, m) => {
    const month = MONTHS.indexOf(m[2]) + 1;
    let year = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
    let iso = validDate(year, month, Number(m[1]));
    if (iso && !m[3] && iso < today) iso = validDate(year + 1, month, Number(m[1]));
    return iso;
  } },
  { re: /\bate (?:o )?(?:dia )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, until: (start, today, m) => {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(today.slice(0, 4));
    let iso = validDate(year, Number(m[2]), Number(m[1]));
    if (iso && !m[3] && iso < today) iso = validDate(year + 1, Number(m[2]), Number(m[1]));
    return iso;
  } },
  { re: /\bate (?:o )?dia (\d{1,2})(?!\s*(?:h\b|:|horas?|\/|de\b))\b/, until: (start, today, m) => {
    const [y, mo] = start.split("-").map(Number);
    let iso = validDate(y, mo, Number(m[1]));
    if (iso && iso < start) iso = validDate(mo === 12 ? y + 1 : y, mo === 12 ? 1 : mo + 1, Number(m[1]));
    return iso;
  } },
  { re: new RegExp(`\\bate (?:a |o )?(?:proxim[ao] )?${WEEKDAY_RE}\\b`), until: (start, today, m) => nextWeekday(addDays(start, 1), WEEKDAYS[m[1]]) },
];

function cutSpans(text, spans) {
  let out = text;
  for (const [from, to] of [...spans].sort((a, b) => b[0] - a[0])) out = `${out.slice(0, from)} ${out.slice(to)}`;
  return out
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/,(?:\s*,)+/g, ",")
    .replace(/,\s*$/, "")
    .replace(/\s+(?:e|,)\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * @param {string} text frase original
 * @param {string} today YYYY-MM-DD
 * @param {{ startFrom?: (cleanText: string) => string }} options
 *   startFrom: acha a data inicial no texto limpo ("a partir de amanhã").
 * @returns {null | { repeat, repeatCount?, repeatUntil?, start, text }}
 */
function parseTaskRepeat(text, today, { startFrom } = {}) {
  const original = String(text || "");
  const folded = fold(original);
  const spans = [];
  let freq = "";
  let weekday = null;
  let monthDay = 0;
  for (const pattern of FREQ_PATTERNS) {
    const m = pattern.re.exec(folded);
    if (!m) continue;
    freq = pattern.freq;
    if (pattern.weekday) weekday = WEEKDAYS[m[1]];
    if (pattern.monthDay) {
      monthDay = Number(m[1]);
      if (monthDay < 1 || monthDay > 31) { freq = ""; monthDay = 0; continue; }
    }
    spans.push([m.index, m.index + m[0].length]);
    break;
  }
  const countMatch = COUNT_RE.exec(folded);
  if (!freq && !countMatch) return null;

  const cleanForStart = cutSpans(original, spans);
  let start = "";
  if (weekday !== null) start = nextWeekday(today, weekday);
  else if (monthDay) {
    const [y, mo] = today.split("-").map(Number);
    start = validDate(y, mo, monthDay) || monthEnd(today);
    if (start < today) start = validDate(mo === 12 ? y + 1 : y, mo === 12 ? 1 : mo + 1, monthDay) || monthEnd(addMonths(today, 1));
  }
  const hinted = typeof startFrom === "function" ? startFrom(cleanForStart) : "";
  if (!start) start = /^\d{4}-\d{2}-\d{2}$/.test(hinted || "") && hinted >= today ? hinted : today;

  let repeatCount = 0;
  let repeatUntil = "";
  if (countMatch) {
    spans.push([countMatch.index, countMatch.index + countMatch[0].length]);
    const n = toNumber(countMatch[1]);
    const unit = countMatch[2].startsWith("dia") ? "dia" : countMatch[2].startsWith("sem") ? "semana" : "mes";
    if (!freq) freq = unit === "mes" ? "mensal" : "diaria";
    if (n > 0) {
      if (freq === "diaria" && unit === "dia") repeatCount = n;
      else if (freq === "diaria" && unit === "semana") repeatCount = n * 7;
      else if (freq === "semanal" && unit === "semana") repeatCount = n;
      else if (freq === "mensal" && unit === "mes") repeatCount = n;
      else if (unit === "dia") repeatUntil = addDays(start, n - 1);
      else if (unit === "semana") repeatUntil = addDays(start, n * 7 - 1);
      else repeatUntil = addDays(addMonths(start, n), -1);
    }
  }
  if (!repeatCount && !repeatUntil) {
    const times = TIMES_RE.exec(folded);
    if (times && toNumber(times[1]) > 1) {
      repeatCount = toNumber(times[1]);
      spans.push([times.index, times.index + times[0].length]);
    }
  }
  if (!repeatCount && !repeatUntil) {
    for (const pattern of UNTIL_PATTERNS) {
      const m = pattern.re.exec(folded);
      if (!m) continue;
      const iso = pattern.until(start, today, m);
      if (iso && iso >= start) {
        repeatUntil = iso;
        spans.push([m.index, m.index + m[0].length]);
      }
      break;
    }
  }

  // "a partir de amanhã" / "começando segunda" também saem do título.
  const fromRe = /\b(?:a partir de|comecando|come[cç]ando em|iniciando)\s+(?:hoje|amanha|depois de amanha|(?:o dia |dia )?\d{1,2}(?:\/\d{1,2})?|(?:a |o )?(?:proxim[ao] )?(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?)\b/;
  const from = fromRe.exec(folded);
  if (from) spans.push([from.index, from.index + from[0].length]);

  return {
    repeat: freq,
    ...(repeatCount ? { repeatCount: Math.min(repeatCount, 60) } : {}),
    ...(repeatUntil ? { repeatUntil } : {}),
    start,
    text: cutSpans(original, spans),
  };
}

module.exports = { parseTaskRepeat, foldSameLength: fold };
