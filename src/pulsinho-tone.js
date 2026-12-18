// Jeito do Pulsinho no app (Configurações → Jeito do Pulsinho). Espelho de
// api/_lib/pulsinhoTone.js: mesmos ids, nomes e exemplos — o teste
// test/pulsinho-tone.test.js garante que os dois não se separam.

export const TONE_ORDER = ["profissional", "amigavel", "parceiro", "carinhoso"];
export const DEFAULT_TONE = "amigavel";
export const EXAMPLE_INTRO = "Por exemplo, quando você concluir uma tarefa:";

export const TONES = {
  profissional: {
    id: "profissional", label: "Profissional", emoji: "🤝", level: 1,
    summary: "Educado e direto ao ponto",
    example: (n) => `Tarefa concluída${n ? `, ${n}` : ""}. Bom trabalho — seguimos para a próxima?`,
    hello: (n) => `Olá${n ? `, ${n}` : ""}. Como posso ajudar?`,
    traits: ["Sem gírias", "Usa o apelido pouco", "Emoji raro"],
  },
  amigavel: {
    id: "amigavel", label: "Amigável", emoji: "😊", level: 2,
    summary: "Leve e simpático, o jeito padrão",
    example: (n) => `Feito${n ? `, ${n}` : ""}! ✅ Mais uma riscada da lista 😊`,
    hello: (n) => `Oi${n ? `, ${n}` : ""}! 👋 Bora organizar alguma coisa?`,
    traits: ["Leve e natural", "Usa o apelido com frequência", "1 emoji"],
  },
  parceiro: {
    id: "parceiro", label: "Parceiro", emoji: "🤙", level: 3,
    summary: "Descontraído, de igual pra igual",
    example: (n) => `Aí sim${n ? `, ${n}` : ""}! 💪 Mais uma pra conta. Bora pra próxima?`,
    hello: (n) => `E aí${n ? `, ${n}` : ""}! 🤙 Manda aí, o que a gente faz?`,
    traits: ["Gírias leves", "Apelido em quase tudo", "Comemora junto"],
  },
  carinhoso: {
    id: "carinhoso", label: "Carinhoso", emoji: "💜", level: 4,
    summary: "Afetuoso, acolhedor e cuidadoso",
    example: (n) => `Que orgulho${n ? `, ${n}` : ""}! 💜 Mais uma feita. Não esquece de descansar um pouquinho, tá?`,
    hello: (n) => `Oi${n ? `, ${n}` : ""}! 💜 Que bom te ver. No que posso te ajudar hoje?`,
    traits: ["Palavras de carinho", "Apelido sempre", "Lembra de você se cuidar"],
  },
};

export function normalizeTone(value) {
  return TONES[value] ? value : DEFAULT_TONE;
}

export const NICK_ALTS_MAX = 2;
const NICK_RE = /^[\p{L}][\p{L}\p{M}' -]{0,23}$/u;

// "Doug, Chefinho" → ["Doug", "Chefinho"] (válidos, sem repetir o principal).
export function parseNicknameAlts(text, main = "") {
  const seen = new Set([String(main || "").trim().toLocaleLowerCase("pt-BR")].filter(Boolean));
  const out = [];
  const invalid = [];
  for (const raw of String(text || "").split(/\s*(?:,|;|\/|\s+ou\s+)\s*/i)) {
    const name = raw.replace(/\s+/g, " ").trim();
    if (!name) continue;
    if (!NICK_RE.test(name) || name.split(" ").length > 3) { invalid.push(name); continue; }
    const key = name.toLocaleLowerCase("pt-BR");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return { alts: out.slice(0, NICK_ALTS_MAX), invalid, extra: Math.max(0, out.length - NICK_ALTS_MAX) };
}
