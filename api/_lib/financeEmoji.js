"use strict";

// Emoji do lançamento: o que a pessoa comprou/recebeu, não só a categoria.
// Ordem: o emoji que a IA escolheu pelo sentido ("abasteci" → ⛽) →
// palavras da descrição (sem IA) → emoji da categoria → 💸 / 💰.

const PICTO = /\p{Extended_Pictographic}/u;
// Nada de bandeiras, símbolos ofensivos ou de "alerta" como ícone de gasto.
const BLOCKED = new Set(["🖕", "💩", "⚠️", "❗", "❓", "❌", "✅", "🔞", "☠️", "💀"]);

function firstGrapheme(text) {
  const value = String(text || "").trim();
  if (!value) return "";
  if (typeof Intl.Segmenter === "function") {
    const it = new Intl.Segmenter("pt", { granularity: "grapheme" }).segment(value)[Symbol.iterator]().next();
    return it.done ? "" : it.value.segment;
  }
  return Array.from(value)[0] || "";
}

// Um único emoji válido (ou "").
function cleanFinanceEmoji(raw) {
  const g = firstGrapheme(raw);
  if (!g || g.length > 16 || !PICTO.test(g) || BLOCKED.has(g)) return "";
  return g;
}

function plain(text) {
  return String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

// Do mais específico para o mais amplo (a primeira que bater vence).
const WORDS = [
  [/\b(gasolina|etanol|alcool|diesel|posto|abasteci|combustivel|gnv)\b/, "⛽"],
  [/\b(uber|99|taxi|corrida|cabify|indrive)\b/, "🚕"],
  [/\b(onibus|metro|trem|bilhete unico|passagem de onibus|brt)\b/, "🚌"],
  [/\b(estacionamento|zona azul|pedagio|sem parar)\b/, "🅿️"],
  [/\b(passagem aerea|aviao|voo|latam|azul linhas aereas)\b/, "✈️"],
  [/\b(hotel|pousada|airbnb|hospedagem)\b/, "🏨"],
  [/\b(ifood|rappi|delivery|entrega)\b/, "🛵"],
  [/\b(pizza|pizzaria)\b/, "🍕"],
  [/\b(hamburguer|burger|lanche|mcdonalds|bk|burger king)\b/, "🍔"],
  [/\b(sushi|japones|temaki)\b/, "🍣"],
  [/\b(acai)\b/, "🍧"],
  [/\b(sorvete|picole|gelato)\b/, "🍦"],
  [/\b(cafe|cafeteria|starbucks|capuccino|expresso)\b/, "☕"],
  [/\b(padaria|pao)\b/, "🥖"],
  [/\b(cerveja|chopp|bar|boteco|drink|vinho)\b/, "🍺"],
  [/\b(almoco|jantar|restaurante|marmita|self service|comida)\b/, "🍽️"],
  [/\b(mercado|supermercado|feira|hortifruti|atacadao|assai|carrefour|compras do mes)\b/, "🛒"],
  [/\b(acougue|carne|churrasco)\b/, "🥩"],
  [/\b(farmacia|remedio|drogaria|medicamento)\b/, "💊"],
  [/\b(medico|consulta|exame|hospital|clinica|plano de saude|psicologo|terapia)\b/, "🩺"],
  [/\b(dentista|ortodontista)\b/, "🦷"],
  [/\b(academia|smartfit|crossfit|personal|pilates)\b/, "🏋️"],
  [/\b(veterinario|racao|pet ?shop|banho e tosa)\b/, "🐾"],
  [/\b(luz|energia|enel|cemig|copel|light)\b/, "💡"],
  [/\b(conta de agua|sabesp|agua e esgoto)\b/, "🚿"],
  [/\b(internet|wi-?fi|fibra|vivo fibra|claro net)\b/, "📶"],
  [/\b(celular|telefone|recarga|plano do celular)\b/, "📱"],
  [/\b(gas|botijao)\b/, "🔥"],
  [/\b(aluguel|condominio|iptu)\b/, "🏠"],
  [/\b(netflix|disney|hbo|prime video|globoplay|streaming)\b/, "📺"],
  [/\b(spotify|deezer|musica)\b/, "🎧"],
  [/\b(cinema|filme|ingresso)\b/, "🎬"],
  [/\b(show|festa|balada)\b/, "🎉"],
  [/\b(jogo|game|steam|playstation|xbox|nintendo)\b/, "🎮"],
  [/\b(livro|livraria|kindle)\b/, "📚"],
  [/\b(curso|faculdade|escola|mensalidade escolar|material escolar)\b/, "🎓"],
  [/\b(roupa|camisa|calca|tenis|sapato|vestido|renner|riachuelo|shein)\b/, "👕"],
  [/\b(cabelo|barbearia|salao|manicure|unha|corte)\b/, "💇"],
  [/\b(presente|aniversario)\b/, "🎁"],
  [/\b(fralda|bebe|filho|filha|creche)\b/, "🍼"],
  [/\b(seguro)\b/, "🛡️"],
  [/\b(ipva|imposto|taxa|multa|darf)\b/, "🧾"],
  [/\b(emprestimo|parcela|juros|financiamento)\b/, "🏦"],
  [/\b(cartao|fatura)\b/, "💳"],
  [/\b(mecanico|oficina|pneu|lava ?jato|revisao do carro)\b/, "🔧"],
  [/\b(doacao|dizimo|oferta)\b/, "🤲"],
];
const INCOME_WORDS = [
  [/\b(salario|holerite|13o|decimo terceiro|ferias|plr)\b/, "💼"],
  [/\b(freela|freelance|cliente|servico|job|comissao)\b/, "🧑‍💻"],
  [/\b(vendi|venda|olx|mercado livre|enjoei)\b/, "🏷️"],
  [/\b(dividendo|rendimento|juros recebidos|resgate|cdb|tesouro)\b/, "📈"],
  [/\b(reembolso|estorno|cashback|restituicao|devolveram)\b/, "↩️"],
  [/\b(aluguel)\b/, "🏠"],
  [/\b(presente|mesada|bonus)\b/, "🎁"],
  [/\b(premio|sorteio|aposta)\b/, "🏆"],
];

function guessFinanceEmoji(text, kind = "despesa") {
  const t = ` ${plain(text)} `;
  for (const [re, emoji] of kind === "receita" ? INCOME_WORDS : WORDS) if (re.test(t)) return emoji;
  return "";
}

// Emoji do começo do rótulo da categoria ("🍔 Restaurante/Delivery").
function categoryEmoji(label) {
  return cleanFinanceEmoji(String(label || "").trim());
}

function financeEmoji({ emoji = "", description = "", rawText = "", type = "despesa", categoryLabel = "" } = {}) {
  return cleanFinanceEmoji(emoji)
    || guessFinanceEmoji(description, type)
    || guessFinanceEmoji(rawText, type)
    || categoryEmoji(categoryLabel)
    || (type === "receita" ? "💰" : "💸");
}

module.exports = { cleanFinanceEmoji, guessFinanceEmoji, categoryEmoji, financeEmoji };
