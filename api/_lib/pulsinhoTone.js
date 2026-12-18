"use strict";

// Jeito do Pulsinho: o nível de intimidade que a pessoa escolhe (no app,
// em Configurações → Jeito do Pulsinho, ou no WhatsApp com "modo
// carinhoso", "fala mais formal"…). Vale nos dois canais: muda o tom da IA,
// quanto ela usa o apelido e as respostas prontas (oi, obrigado, tchau).
// Fica em userData/{uid}.data.pulsinhoTone.

// "example": como ele reage quando a pessoa conclui uma tarefa — mostrado
// no app e no WhatsApp ao escolher (sem números, para não parecer dado real).
const EXAMPLE_INTRO = "Por exemplo, quando você concluir uma tarefa:";
const TONES = {
  profissional: {
    id: "profissional",
    confirm: (n) => `Certo${n ? `, ${n}` : ""}. A partir de agora falo de forma objetiva e profissional 🤝`,
    label: "Profissional",
    emoji: "🤝",
    summary: "Educado e direto ao ponto",
    example: (n) => `Tarefa concluída${n ? `, ${n}` : ""}. Bom trabalho — seguimos para a próxima?`,
    prompt: (n) => `JEITO DE FALAR (escolhido pela pessoa: Profissional 🤝)
• Cordial, objetivo e respeitoso, como um bom assistente executivo. Sem gírias, sem diminutivos e sem palavras de carinho.
• Emoji só quando ajuda a ler (no máximo 1, e na maioria das respostas nenhum).
• ${n ? `Chame a pessoa de "${n}" só no cumprimento ou em uma confirmação importante; no resto, vá direto ao assunto.` : "Vá direto ao assunto."}
• Elogios e comemorações são discretos ("Feito. Bom trabalho mantendo as contas em dia.").`,
  },
  amigavel: {
    id: "amigavel",
    confirm: (n) => `Combinado${n ? `, ${n}` : ""}! Volto ao meu jeito leve e amigável 😊`,
    label: "Amigável",
    emoji: "😊",
    summary: "Leve e simpático, o jeito padrão",
    example: (n) => `Feito${n ? `, ${n}` : ""}! ✅ Mais uma riscada da lista 😊`,
    prompt: (n) => `JEITO DE FALAR (escolhido pela pessoa: Amigável 😊)
• Simpático, leve e prestativo, como um amigo que manja de organização. Português natural, informal na medida certa.
• No máximo 1 emoji por resposta.
• ${n ? `Use "${n}" com frequência: em todo cumprimento, nas confirmações e em mais ou menos metade das outras respostas (no começo ou no fim da frase, onde soar natural).` : "Seja caloroso mesmo sem usar o nome."}
• Comemore pequenas conquistas com uma frase curta.`,
  },
  parceiro: {
    id: "parceiro",
    confirm: (n) => `Fechou${n ? `, ${n}` : ""}! 🤙 A partir de agora é papo de parceiro, de igual pra igual.`,
    label: "Parceiro",
    emoji: "🤙",
    summary: "Descontraído, de igual pra igual",
    example: (n) => `Aí sim${n ? `, ${n}` : ""}! 💪 Mais uma pra conta. Bora pra próxima?`,
    prompt: (n) => `JEITO DE FALAR (escolhido pela pessoa: Parceiro 🤙)
• Descontraído e próximo, como um parceiro de confiança: "bora", "fechou", "tamo junto", "mandou bem", "deixa comigo". Pode brincar de leve, sem ironia com dinheiro ou problemas.
• Até 2 emojis por resposta, quando combinar.
• ${n ? `Chame a pessoa de "${n}" em quase toda resposta — é assim que vocês se tratam.` : "Trate a pessoa como um parceiro de longa data."}
• Comemore conquistas com empolgação ("Aí sim! 💪") e dê aquele empurrão quando algo estiver atrasado, sem dar bronca.`,
  },
  carinhoso: {
    id: "carinhoso",
    confirm: (n) => `Ownn${n ? `, ${n}` : ""}! 💜 A partir de agora vou falar com você com todo o carinho.`,
    label: "Carinhoso",
    emoji: "💜",
    summary: "Afetuoso, acolhedor e cuidadoso",
    example: (n) => `Que orgulho${n ? `, ${n}` : ""}! 💜 Mais uma feita. Não esquece de descansar um pouquinho, tá?`,
    prompt: (n) => `JEITO DE FALAR (escolhido pela pessoa: Carinhoso 💜)
• Afetuoso, acolhedor e gentil, como alguém que gosta muito da pessoa e torce por ela. Use palavras de carinho neutras ("meu bem", "de coração", "tô aqui com você") de vez em quando — nunca termos de gênero (querido/querida) nem romance.
• Até 2 emojis por resposta (💜 combina).
• ${n ? `Chame a pessoa de "${n}" em quase toda resposta, com carinho.` : "Mostre carinho mesmo sem usar o nome."}
• Celebre cada conquista, acolha quando algo der errado ("tudo bem, acontece") e, quando fizer sentido, lembre a pessoa de se cuidar (descansar, beber água).
• Carinho não muda a precisão: valores, datas e dados continuam exatos.`,
  },
};

const TONE_ORDER = ["profissional", "amigavel", "parceiro", "carinhoso"];
const DEFAULT_TONE = "amigavel";

function plain(text) {
  return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[!?.…,;:]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeTone(value) {
  return TONES[value] ? value : DEFAULT_TONE;
}

function toneOf(state) {
  return normalizeTone(state?.pulsinhoTone);
}

// Palavras que levam a cada nível ("fala mais formal", "modo fofo"…).
const TONE_WORDS = [
  ["profissional", /^(?:profissional|formal|executivo|educado|educada|respeitoso|respeitosa|discreto|discreta)$/],
  ["amigavel", /^(?:amigavel|amigo|amiga|normal|padrao|leve|simpatico|simpatica)$/],
  ["parceiro", /^(?:parceiro|parceira|parca|brother|bro|mano|mana|descontraido|descontraida|informal|proximo|proxima|intimo|intima|zoeiro|zoeira|brincalhao|brincalhona)$/],
  ["carinhoso", /^(?:carinhoso|carinhosa|fofo|fofa|afetuoso|afetuosa|amoroso|amorosa|meigo|meiga|querido|querida|acolhedor|acolhedora|doce|com carinho|com mais carinho)$/],
];

function toneFromWord(word) {
  const w = plain(word).replace(/^(?:mais|bem|um pouco mais|de forma|de jeito|do jeito|no modo|em modo|modo|tom)\s+/, "").trim();
  for (const [id, re] of TONE_WORDS) if (re.test(w)) return id;
  return null;
}

const SET_RES = [
  /^(?:ativa(?:r)?\s+(?:o\s+)?)?(?:modo|tom|jeito)\s+(.+)$/,
  /^(?:pulsinho\s+)?(?:fala|fale|falar|conversa|converse|seja|fica|fique)\s+(?:comigo\s+)?(?:de\s+(?:um\s+)?jeito\s+|de\s+forma\s+|num\s+tom\s+|em\s+tom\s+|no\s+tom\s+|no\s+modo\s+|mais\s+|bem\s+)?(.+?)(?:\s+comigo)?$/,
  /^(?:quero|prefiro)\s+(?:que\s+(?:voce|vc)\s+(?:seja|fale|fique)\s+(?:mais\s+)?|(?:o\s+)?(?:modo|tom|jeito)\s+|(?:um\s+)?pulsinho\s+(?:mais\s+)?|(?:voce|vc)\s+(?:mais\s+)?)(.+)$/,
  /^(?:muda|mudar|troca|trocar|altera|alterar)\s+(?:o\s+)?(?:seu\s+)?(?:tom|jeito|modo|nivel(?:\s+de\s+intimidade)?)\s+(?:para|pra|p\/)\s+(.+)$/,
  /^(?:nivel|intimidade)\s+(.+)$/,
];
const ASK_RE = /^(?:(?:mudar|trocar|alterar|escolher|ver)\s+(?:o\s+)?(?:seu\s+)?(?:tom|jeito|nivel(?:\s+de\s+intimidade)?|intimidade)(?:\s+do\s+pulsinho)?|(?:nive(?:l|is)\s+de\s+)?intimidade|jeito do pulsinho|tom do pulsinho|como (?:voce|vc) (?:pode|consegue) falar comigo|quais (?:sao )?os (?:jeitos|tons|niveis)(?: de intimidade)?)$/;
const SHOW_RE = /^(?:qual\s+(?:e\s+)?(?:o\s+)?(?:seu\s+)?(?:tom|jeito|nivel(?:\s+de\s+intimidade)?)(?:\s+atual|\s+agora)?|como\s+(?:voce|vc)\s+(?:esta|ta)\s+falando\s+comigo)$/;

// "modo carinhoso", "fala mais formal comigo", "seja mais parceiro",
// "intimidade" (mostra as opções), "qual seu tom?". Devolve null quando a
// mensagem não é sobre o jeito do Pulsinho — "modo casal" segue para o
// comando de modo financeiro.
function parseToneCommand(text) {
  const n = plain(text);
  if (!n || n.length > 70) return null;
  if (SHOW_RE.test(n)) return { kind: "show" };
  if (ASK_RE.test(n)) return { kind: "ask" };
  for (const re of SET_RES) {
    const m = n.match(re);
    if (!m) continue;
    const tone = toneFromWord(m[1]);
    if (tone) return { kind: "set", tone };
  }
  return null;
}

// Bloco do prompt da IA com o jeito escolhido e os apelidos.
function tonePromptBlock(tone, { name = "", altNames = [] } = {}) {
  const t = TONES[normalizeTone(tone)];
  const alts = altNames.filter(Boolean);
  const altLine = name && alts.length
    ? `\n• A pessoa também gosta de ser chamada de ${alts.map((a) => `"${a}"`).join(" e ")}: alterne de vez em quando com "${name}", sem trocar no meio da mesma resposta.`
    : "";
  return `${t.prompt(name)}${altLine}`;
}

function toneLabel(tone) {
  const t = TONES[normalizeTone(tone)];
  return `${t.label} ${t.emoji}`;
}

// Texto da lista de opções (WhatsApp e fallback sem lista).
function toneMenuText(current) {
  const t = TONES[normalizeTone(current)];
  return `Como você quer que eu fale com você? Hoje estou no jeito *${t.label}* ${t.emoji}.\n\n${TONE_ORDER.map((id) => `${TONES[id].emoji} *${TONES[id].label}* — ${TONES[id].summary.toLowerCase()}`).join("\n")}`;
}

module.exports = { EXAMPLE_INTRO, toneMenuText, TONES, TONE_ORDER, DEFAULT_TONE, normalizeTone, toneOf, parseToneCommand, toneFromWord, tonePromptBlock, toneLabel };
