"use strict";

// Apelido: como o Pulsinho chama a pessoa (WhatsApp, Pulsinho do app e a
// saudação do Início). Fica em userData/{uid}.data.nickname até a pessoa
// pedir para trocar ("me chama de …") ou apagar ("me chama pelo nome").
//
// O apelido pode ter mais de uma palavra ("Dona Maria"), mas o resto do
// código usa firstName(nome) para cortar o nome completo da conta. Para o
// apelido não virar "Dona", ele viaja marcado com NICK_MARK, um caractere
// invisível que firstName() reconhece e devolve o apelido inteiro.
const NICK_MARK = "⁣";
const NICK_MAX = 24;
// Além do apelido principal, até 2 outros ("me chama de Dodô ou Doug"):
// o Pulsinho alterna entre eles de vez em quando. Ficam em
// userData/{uid}.data.nicknameAlts.
const NICK_ALTS_MAX = 2;

function stripAccents(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function norm(text) {
  return stripAccents(text).toLowerCase().replace(/[!?.…,;:]+$/g, "").replace(/\s+/g, " ").trim();
}

// Limpa e valida. Devolve "" quando não parece um apelido: links, @,
// números, mais de três palavras ou longo demais.
function cleanNickname(raw) {
  let text = String(raw || "")
    .replace(/[​-‍⁠-⁤﻿]/g, "")
    .replace(/^["'“”‘’«»\s]+|["'“”‘’«»\s]+$/g, "")
    .replace(/\s+(?:por favor|pfv|pf|por gentileza)$/i, "")
    .replace(/[!?.…,;:)\s]+$/g, "")
    .replace(/\s*[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text.length > NICK_MAX) return "";
  if (/https?:|www\.|@|\d|[<>{}[\]\\/#$%*=_|]/i.test(text)) return "";
  if (text.split(" ").length > 3) return "";
  if (!/^[\p{L}][\p{L}\p{M}' -]*$/u.test(text)) return "";
  return text.replace(/(^|[\s-])(\p{L})/gu, (m, sep, ch) => sep + ch.toLocaleUpperCase("pt-BR"));
}

const SET_PATTERNS = [
  /^(?:pode\s+)?(?:me\s+)?cham(?:a|e|ar)\s+(?:a\s+gente\s+)?de\s+(.+)$/i,
  /^(?:pode\s+)?me\s+chamar\s+de\s+(.+)$/i,
  /^(?:meu\s+)?apelido\s*(?:e|eh|é|:)\s*(.+)$/i,
  /^(?:quero|prefiro|gostaria\s+de)\s+(?:ser\s+)?chamad[oa]\s+de\s+(.+)$/i,
  /^prefiro\s+que\s+(?:voce\s+|você\s+)?me\s+chame\s+de\s+(.+)$/i,
  /^(?:troca|trocar|muda|mudar|altera|alterar)\s+(?:o\s+)?(?:meu\s+)?apelido\s+(?:para|pra|p\/)\s+(.+)$/i,
];
const CLEAR_RE = /^(?:(?:esquece|esqueca|esqueça|apaga|apague|remove|remova|tira|tire|tirar|apagar|remover)\s+(?:o\s+)?(?:meu\s+)?apelido|(?:pode\s+)?me\s+cham(?:a|e|ar)\s+(?:so\s+|só\s+)?pelo\s+(?:meu\s+)?nome(?:\s+mesmo)?|sem\s+apelido)$/;
const SHOW_RE = /^(?:qual\s+(?:e\s+|eh\s+)?(?:o\s+)?meu\s+apelido|como\s+(?:voce|vc)\s+me\s+chama)$/;
const ASK_CHANGE_RE = /^(?:(?:quero\s+)?(?:trocar|mudar|alterar)\s+(?:o\s+)?(?:meu\s+)?apelido|(?:quero\s+)?(?:um\s+)?apelido(?:\s+novo)?)$/;

// "Dodô ou Doug", "Dodô, Doug e Chefinho" → ["Dodô", "Doug", "Chefinho"]
// (o primeiro é o principal; repetidos e inválidos saem).
function splitNicknames(raw) {
  // Link, @, número ou símbolo em qualquer parte: não é apelido.
  if (/https?:|www\.|@|\d|[<>{}[\]\\/#$%*=_|]/i.test(String(raw || ""))) return [];
  const parts = String(raw || "").split(/\s*(?:,|;|\s+ou\s+|\s+e\s+(?=\S+\s*$))\s*/i);
  const seen = new Set();
  const names = [];
  for (const part of parts) {
    const clean = cleanNickname(part);
    const key = norm(clean);
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    names.push(clean);
  }
  return names.slice(0, 1 + NICK_ALTS_MAX);
}

function setAnswer(names) {
  return names.length > 1 ? { kind: "set", nickname: names[0], alts: names.slice(1) } : { kind: "set", nickname: names[0] };
}

// Comando em qualquer momento da conversa.
function parseNicknameCommand(text) {
  const raw = String(text || "").trim();
  const n = norm(raw);
  if (!n || n.length > 80) return null;
  if (CLEAR_RE.test(n)) return { kind: "clear" };
  if (SHOW_RE.test(n)) return { kind: "show" };
  if (ASK_CHANGE_RE.test(n)) return { kind: "ask" };
  const plain = stripAccents(raw).replace(/\s+/g, " ").trim();
  for (const re of SET_PATTERNS) {
    const m = plain.match(re);
    if (!m) continue;
    // Recorta o apelido do texto ORIGINAL (com acentos), na mesma posição.
    const start = plain.length - m[1].length;
    // "me chama de novo às 10" / "me chama de volta" é lembrete, não apelido.
    if (/^(?:novo|volta|manha|tarde|noite|madrugada|hora|horas|hoje|amanha|sempre)\b/i.test(m[1].trim())) return null;
    const names = splitNicknames(raw.replace(/\s+/g, " ").trim().slice(start));
    return names.length ? setAnswer(names) : null;
  }
  return null;
}

// Palavras que nunca viram apelido quando a pessoa responde só uma ou duas
// palavras à pergunta (são comandos ou conversa).
const NOT_A_NICKNAME = new Set([
  "oi", "ola", "opa", "eai", "e ai", "bom dia", "boa tarde", "boa noite", "obrigado", "obrigada", "valeu", "ok", "okay",
  "beleza", "blz", "certo", "show", "top", "legal", "ajuda", "menu", "saldo", "relatorio", "sugestoes", "sugestao", "autopilot",
  "modo", "qual modo", "cancelar", "cancela", "parar", "sair", "teste", "testando", "tarefas", "agenda", "hoje", "amanha",
  "gastos", "receitas", "financas", "notas", "lembretes", "contas", "metas", "pulsinho", "pulsenote", "sim", "s", "claro",
]);
const DECLINE_RE = /^(?:nao|n|nao precisa|nao quero|nao obrigad[oa]|tanto faz|pode ser (?:o |pelo )?(?:meu )?nome|pelo (?:meu )?nome(?: mesmo)?|(?:o |meu )?nome mesmo|assim (?:ta|esta) bom|ta bom assim|deixa assim|pode deixar|nenhum)$/;
const YES_RE = /^(?:sim|s|claro|quero|pode ser|bora|uhum|aham)$/;

// Resposta à pergunta "como prefere que eu te chame?". `currentName` é o
// primeiro nome da conta: responder com ele mesmo também conta como "pelo
// nome". Devolve null quando a mensagem não é resposta (segue o fluxo).
function parseNicknameReply(text, currentName = "") {
  const command = parseNicknameCommand(text);
  if (command) return command;
  const raw = String(text || "").trim();
  const n = norm(raw);
  if (!n) return null;
  if (DECLINE_RE.test(n)) return { kind: "decline" };
  if (YES_RE.test(n)) return { kind: "ask" };
  const viaPodeSer = stripAccents(raw).match(/^pode\s+ser\s+(.+)$/i);
  const candidateRaw = viaPodeSer ? raw.slice(raw.length - viaPodeSer[1].length) : raw;
  const candidateNorm = norm(candidateRaw);
  if (!candidateNorm || NOT_A_NICKNAME.has(candidateNorm)) return null;
  const names = /,|\s+ou\s+/i.test(candidateRaw) ? splitNicknames(candidateRaw) : [cleanNickname(candidateRaw)].filter(Boolean);
  if (!names.length) return null;
  if (names.length === 1 && candidateNorm.split(" ").length > (viaPodeSer ? 3 : 2)) return null;
  if (names.some((name) => name.split(" ").length > 2)) return null;
  if (currentName && names.length === 1 && norm(names[0]) === norm(currentName)) return { kind: "decline" };
  return setAnswer(names);
}

function asNickname(nickname) {
  const clean = cleanNickname(nickname);
  return clean ? `${NICK_MARK}${clean}` : "";
}

// Nome usado nas conversas: apelido salvo, senão o nome da conta.
function callName(state, accountName = "") {
  const nick = cleanNickname(state?.nickname);
  return nick ? `${NICK_MARK}${nick}` : String(accountName || "");
}

// Outros apelidos salvos (sem repetir o principal).
function nicknameAlts(state) {
  const main = norm(cleanNickname(state?.nickname));
  if (!main) return [];
  const seen = new Set([main]);
  const list = [];
  for (const raw of Array.isArray(state?.nicknameAlts) ? state.nicknameAlts : []) {
    const clean = cleanNickname(raw);
    const key = norm(clean);
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    list.push(clean);
  }
  return list.slice(0, NICK_ALTS_MAX);
}

module.exports = { NICK_MARK, NICK_MAX, NICK_ALTS_MAX, splitNicknames, nicknameAlts, cleanNickname, parseNicknameCommand, parseNicknameReply, asNickname, callName };
