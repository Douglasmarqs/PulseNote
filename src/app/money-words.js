// Valores por extenso em frases de lançamento ("gastei um real hoje",
// "vinte e cinco reais no mercado", "mil e duzentos reais", "dez reais e
// cinquenta centavos") viram algarismos antes dos parsers procurarem o
// valor. Só converte números colados a uma moeda (real/reais/conto/pila/
// centavos) ou logo após "R$": "comprei um livro" continua igual.
//
// Cópia de api/_lib/moneyWords.js para o app (módulo ES). Mantenha os dois
// iguais — test/finance-natural-parser.test.js compara os resultados.

const NUMBER_WORDS = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezasseis: 16,
  dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cincoenta: 50,
  sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, duzentas: 200,
  trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500,
  seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800,
  novecentos: 900, novecentas: 900, mil: 1000,
};

const fold = (word) => word.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const WORD = "[a-zà-ÿ]+";
const SEQUENCE = new RegExp(`(^|[^a-zà-ÿ0-9$])(${WORD}(?:\\s+(?:e\\s+)?${WORD})*)(?=\\s*(?:reais|real|contos?|pilas?|centavos?)\\b)`, "gi");
const AFTER_SYMBOL = new RegExp(`(r\\$\\s*)(${WORD}(?:\\s+(?:e\\s+)?${WORD})*)`, "gi");

// "vinte e cinco" → 25; devolve null se alguma palavra não for número.
function wordsToNumber(words) {
  let total = 0;
  let current = 0;
  let seen = false;
  for (const raw of words) {
    const word = fold(raw);
    if (word === "e") continue;
    if (!(word in NUMBER_WORDS)) return null;
    const value = NUMBER_WORDS[word];
    seen = true;
    if (value === 1000) {
      total += (current || 1) * 1000;
      current = 0;
    } else {
      current += value;
    }
  }
  return seen ? total + current : null;
}

// Da sequência de palavras antes da moeda, pega o MAIOR sufixo que é número:
// "gastei vinte e cinco reais" → troca só "vinte e cinco".
function replaceTail(prefix, phrase) {
  const tokens = phrase.split(/\s+/);
  for (let start = 0; start < tokens.length; start += 1) {
    if (fold(tokens[start]) === "e") continue;
    const value = wordsToNumber(tokens.slice(start));
    if (value !== null) {
      const head = tokens.slice(0, start).join(" ");
      return `${prefix}${head ? `${head} ` : ""}${value}`;
    }
  }
  return null;
}

function normalizeMoneyWords(text) {
  let out = String(text ?? "");
  if (!out) return out;
  // Repete: em "dez reais e cinquenta centavos" a 1ª passada pega a
  // sequência mais longa (até "centavos"); a 2ª converte o "dez".
  for (let pass = 0; pass < 3; pass += 1) {
    const next = out.replace(SEQUENCE, (match, prefix, phrase) => replaceTail(prefix, phrase) ?? match);
    if (next === out) break;
    out = next;
  }
  out = out.replace(AFTER_SYMBOL, (match, symbol, phrase) => {
    const tokens = phrase.split(/\s+/);
    // R$ seguido de número por extenso: usa o MAIOR prefixo numérico.
    for (let end = tokens.length; end > 0; end -= 1) {
      const value = wordsToNumber(tokens.slice(0, end));
      if (value !== null && fold(tokens[end - 1]) !== "e") return `${symbol}${value}${end < tokens.length ? ` ${tokens.slice(end).join(" ")}` : ""}`;
    }
    return match;
  });
  // "10 reais e 50 centavos" → "10,50 reais"; "50 centavos" → "0,50 reais".
  out = out.replace(/(\d+)\s*(reais|real|contos?|pilas?)\s+e\s+(\d{1,2})\s*centavos?\b/gi, (_, whole, unit, cents) => `${whole},${cents.padStart(2, "0")} ${unit}`);
  out = out.replace(/(^|[^\d,.])(\d{1,2})\s*centavos?\b/gi, (_, prefix, cents) => `${prefix}0,${cents.padStart(2, "0")} reais`);
  // Gírias de moeda viram "reais" para os parsers que só conhecem real/reais.
  out = out.replace(/(\d)\s*(?:contos?|pilas?)\b/gi, "$1 reais");
  return out;
}

export { normalizeMoneyWords, wordsToNumber };
