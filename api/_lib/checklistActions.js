"use strict";
const { readableNotes } = require("./lockedNotes");

// Checklist pelo Pulsinho (WhatsApp e chat do app). Uma checklist é uma
// nota com `checklist: [{ id, text, done, qty? }]`, o mesmo formato da aba
// Checklist da nota no app (src/app.js, noteChecklistItemWith).
//
//  • add_checklist            cria a nota-lista ("faz uma lista de mercado: leite, pão")
//  • append_checklist_items   põe itens numa lista que já existe ("põe café na lista do mercado")
//  • check_checklist_items    marca/desmarca ("peguei o leite", "desmarca o pão", "marca tudo")
//  • remove_checklist_items   tira itens (sempre com confirmação; nunca pelo áudio)
//
// Os nomes NÃO começam com "add_"/"delete_" de propósito: no servidor e no
// app, "add_*" insere um registro novo e "delete_*" apaga o item inteiro.
// Aqui, fora a criação, tudo é um patch do campo checklist da nota.

const CHECKLIST_TYPES = ["add_checklist", "append_checklist_items", "check_checklist_items", "remove_checklist_items"];
const MAX_ITEMS = 60;
const UNIT_RE = /^(?:kg|g|gr|mg|ml|l|lt|litros?|gramas?|quilos?|metros?|m|cm|un|und|unid|unidades?|pct|pacotes?|caixas?|cx|duzias?|dúzias?|latas?|garrafas?|fardos?)\b/i;

function plain(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
}

function upperFirst(text) {
  return text ? text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1) : text;
}

// "2 leite", "2x leite", "leite x2" → { qty: 2, text: "Leite" }. Unidades
// ficam no texto ("5 kg arroz"). Igual ao parseChecklistQty do app.
function parseItem(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim().replace(/^[-•*▢☐✅☑️\s]+/u, "").replace(/[.;]+$/, "").trim();
  let m = text.match(/^(\d{1,3})\s*x\s*(\S.*)$/i);
  let qty = 0;
  let rest = "";
  if (m) { qty = Number(m[1]); rest = m[2]; }
  else if ((m = text.match(/^(.*\S)\s+(?:x\s*(\d{1,3})|(\d{1,3})\s*x)$/i))) { qty = Number(m[2] || m[3]); rest = m[1]; }
  else if ((m = text.match(/^(\d{1,3})\s+(\S.*)$/)) && !UNIT_RE.test(m[2]) && /^\p{L}/u.test(m[2])) { qty = Number(m[1]); rest = m[2]; }
  if (qty > 1 && qty <= 999 && rest.trim()) return { qty, text: upperFirst(rest.trim()).slice(0, 120) };
  return { qty: 1, text: upperFirst(text).slice(0, 120) };
}

// Aceita lista (o normal, vindo da IA) ou texto "leite, pão e café".
function splitItems(value) {
  const parts = Array.isArray(value)
    ? value.flatMap((entry) => String(entry ?? "").split(/\n+/))
    : String(value ?? "").split(/\s*(?:\n|,|;|\s+e\s+(?=[^,]*$))\s*/i);
  const seen = new Set();
  const items = [];
  for (const part of parts) {
    const item = parseItem(part);
    const key = plain(item.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

function itemText(item) {
  return String(typeof item === "string" ? item : item?.text || item?.title || "").trim();
}
function itemDone(item) {
  return typeof item === "object" && Boolean(item?.done || item?.checked);
}
function itemQty(item) {
  const qty = Math.round(Number(item?.qty) || 1);
  return qty > 1 && qty <= 999 ? qty : 1;
}
function toItem(item, makeId, patch = {}) {
  const next = {
    id: typeof item === "object" && item?.id ? String(item.id) : makeId(),
    text: itemText(item),
    done: itemDone(item),
    qty: itemQty(item),
    ...patch,
  };
  if (!(next.qty > 1)) delete next.qty;
  return next;
}
function label(item) {
  const qty = itemQty(item);
  return `${qty > 1 ? `${qty}× ` : ""}${itemText(item)}`;
}
function listLabels(items, max = 6) {
  const names = items.slice(0, max).map(label);
  const more = items.length > max ? ` e mais ${items.length - max}` : "";
  if (names.length <= 1) return `${names[0] || ""}${more}`;
  return more ? `${names.join(", ")}${more}` : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}
function progress(list) {
  const done = list.filter(itemDone).length;
  return `${done}/${list.length}`;
}

// Acha o item pelo nome: igual > começa com > contém (nos dois sentidos).
// Entre vários, prefere os que ainda não estão no estado pedido.
function findItemIndex(list, name, wantDone) {
  const key = plain(parseItem(name).text);
  if (!key) return -1;
  const scored = list.map((item, index) => {
    const text = plain(itemText(item));
    let score = 0;
    if (text === key) score = 3;
    else if (text.startsWith(key) || key.startsWith(text)) score = 2;
    else if (text.includes(key) || (key.length >= 4 && key.includes(text) && text.length >= 3)) score = 1;
    if (score && wantDone !== undefined && itemDone(item) !== wantDone) score += 0.5;
    return { index, score };
  }).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
  return scored.length ? scored[0].index : -1;
}

function isShoppingTitle(title) {
  return /\b(?:mercado|supermercado|compras?|feira|padaria|farmacia|acougue|hortifruti|atacad\w*|sacolao|mercearia|despensa)\b/.test(plain(title));
}

// Lista alvo: entre as notas que já têm checklist; se a pessoa nomeou uma
// nota sem checklist ("põe na nota Viagem"), ela também serve.
function resolveChecklistNote(raw, state, resolveTarget, names = []) {
  const notes = readableNotes(state?.notes);
  const withList = notes.filter((note) => Array.isArray(note?.checklist) && note.checklist.length);
  const hasRef = Boolean(String(raw?.targetId || raw?.query || raw?.title || "").trim());
  if (!hasRef) {
    // Sem nome: uma lista só, ou a única lista que tem os itens citados
    // ("peguei o leite" → a lista onde está o leite).
    if (withList.length === 1) return { status: "unique", item: withList[0] };
    if (names.length) {
      const holders = withList.filter((note) => names.every((name) => findItemIndex(note.checklist, name) >= 0));
      if (holders.length === 1) return { status: "unique", item: holders[0] };
      if (holders.length > 1) return { status: "ambiguous", items: holders.slice(0, 5) };
    }
    return withList.length ? { status: "ambiguous", items: withList.slice(0, 5) } : { status: "none" };
  }
  const first = resolveTarget("note", raw, { notes: withList });
  if (first.status !== "none") return first;
  return resolveTarget("note", raw, { notes });
}

function ambiguity(items) {
  return `Em qual lista? ${items.map((note, index) => `${index + 1}) ${String(note.title || "Sem título").slice(0, 60)}`).join(" · ")}`;
}

// ctx: { state, today, makeId, origin, fromAudio, resolveTarget, cleanText }
function normalizeChecklistAction(type, raw, ctx) {
  const { state, today, makeId, origin, resolveTarget, cleanText } = ctx;

  if (type === "add_checklist") {
    const items = splitItems(raw.items ?? raw.content);
    const title = cleanText(raw.title, 80) || (items.length ? "Lista" : "");
    if (!items.length) return { ok: false, ask: `Quais itens entram na lista${title && title !== "Lista" ? ` “${title}”` : ""}?` };
    // Já existe uma lista com esse nome? Junta nela em vez de duplicar.
    const existing = readableNotes(state?.notes).find((note) => Array.isArray(note?.checklist) && note.checklist.length && plain(note.title) === plain(title));
    if (existing) return normalizeChecklistAction("append_checklist_items", { ...raw, targetId: existing.id }, ctx);
    const checklist = items.map((item) => toItem(item, makeId));
    const record = {
      id: makeId(), title: upperFirst(title), description: "", category: "Geral", folder: "Entrada", tags: [], priority: "Media",
      checklist, attachments: [], goal: "", observations: "", color: "blue", textColor: "", favorite: false,
      createdAt: today, convertedToTaskId: "", ...origin,
    };
    return { ok: true, action: { type, risk: "auto", record, summary: `☑️ Checklist “${record.title}” com ${checklist.length} ${checklist.length === 1 ? "item" : "itens"}: ${listLabels(checklist)}` } };
  }

  if (type === "remove_checklist_items" && ctx.fromAudio) {
    return { ok: false, ask: "Por segurança, tirar itens da lista precisa ser digitado. Não mexi em nada a partir do áudio." };
  }

  const mentioned = type === "append_checklist_items" || raw.all === true ? [] : splitItems(raw.items ?? raw.content).map((item) => item.text);
  const found = resolveChecklistNote(raw, state, resolveTarget, mentioned);
  if (found.status === "ambiguous") return { ok: false, ask: ambiguity(found.items) };
  if (found.status !== "unique") {
    // "põe leite na lista do mercado" sem lista ainda: cria a lista.
    const name = cleanText(raw.query || raw.title, 80);
    if (type === "append_checklist_items" && name) return normalizeChecklistAction("add_checklist", { ...raw, title: name, targetId: "" }, ctx);
    return { ok: false, ask: name ? `Não achei a lista “${name}”. Qual é o nome dela?` : "Em qual lista? Me diga o nome da nota." };
  }
  const note = found.item;
  const noteTitle = cleanText(note.title, 80) || "Sem título";
  const previous = (Array.isArray(note.checklist) ? note.checklist : []).map((item) => toItem(item, makeId));
  const next = previous.map((item) => ({ ...item }));

  if (type === "append_checklist_items") {
    const items = splitItems(raw.items ?? raw.content);
    if (!items.length) return { ok: false, ask: `O que eu coloco na lista “${noteTitle}”?` };
    const added = [];
    const reopened = [];
    const already = [];
    for (const item of items) {
      const index = next.findIndex((current) => plain(itemText(current)) === plain(item.text));
      if (index < 0) {
        const created = toItem({ text: item.text, qty: item.qty }, makeId);
        next.push(created);
        added.push(created);
      } else if (next[index].done) {
        next[index] = toItem(next[index], makeId, { done: false, ...(item.qty > 1 ? { qty: item.qty } : {}) });
        reopened.push(next[index]);
      } else {
        already.push(next[index]);
      }
    }
    if (!added.length && !reopened.length) return { ok: false, ask: `${listLabels(already)} já ${already.length === 1 ? "está" : "estão"} na lista “${noteTitle}” 👍` };
    const parts = [];
    if (added.length) parts.push(`+${added.length} (${listLabels(added)})`);
    if (reopened.length) parts.push(`${listLabels(reopened)} voltou para a lista`);
    if (already.length) parts.push(`já tinha: ${listLabels(already, 3)}`);
    return {
      ok: true,
      action: {
        type, risk: "auto", targetId: note.id, targetTitle: noteTitle,
        patch: { checklist: next }, previous: { checklist: previous },
        summary: `☑️ “${noteTitle}”: ${parts.join(" · ")}`,
      },
    };
  }

  if (type === "check_checklist_items") {
    const wantDone = raw.done !== false;
    const all = raw.all === true;
    const names = all ? [] : splitItems(raw.items ?? raw.content).map((item) => item.text);
    if (!all && !names.length) return { ok: false, ask: `Qual item da lista “${noteTitle}”?` };
    const changed = [];
    const missing = [];
    if (all) {
      next.forEach((item, index) => {
        if (item.done !== wantDone) { next[index] = { ...item, done: wantDone }; changed.push(next[index]); }
      });
    } else {
      for (const name of names) {
        const index = findItemIndex(next, name, wantDone);
        if (index < 0) { missing.push(name); continue; }
        if (next[index].done !== wantDone) { next[index] = { ...next[index], done: wantDone }; changed.push(next[index]); }
      }
    }
    if (!changed.length) {
      if (missing.length) {
        const open = next.filter((item) => !item.done);
        return { ok: false, ask: `Não achei ${listLabels(missing.map((text) => ({ text })), 3)} na lista “${noteTitle}”.${open.length ? ` Falta: ${listLabels(open, 8)}.` : ""}` };
      }
      return { ok: false, ask: `Já ${wantDone ? "estava marcado" : "estava desmarcado"} na lista “${noteTitle}” 👍` };
    }
    const verb = wantDone ? "marquei" : "desmarquei";
    const missingText = missing.length ? ` · não achei: ${listLabels(missing.map((text) => ({ text })), 3)}` : "";
    const finished = next.length && next.every((item) => item.done);
    const shop = isShoppingTitle(note.title) || next.some((item) => item.qty > 1);
    return {
      ok: true,
      action: {
        type, risk: "auto", targetId: note.id, targetTitle: noteTitle,
        patch: { checklist: next }, previous: { checklist: previous },
        summary: `${wantDone ? "✅" : "↩️"} “${noteTitle}”: ${verb} ${all ? "tudo" : listLabels(changed)} (${progress(next)})${missingText}${finished ? (shop ? " — tudo no carrinho! 🛒" : " — lista completa! 🎉") : ""}`,
      },
    };
  }

  if (type === "remove_checklist_items") {
    // all = tira os itens já marcados ("limpa o carrinho").
    const all = raw.all === true;
    const keep = [];
    const removed = [];
    if (all) {
      for (const item of next) (item.done ? removed : keep).push(item);
    } else {
      const names = splitItems(raw.items ?? raw.content).map((item) => item.text);
      if (!names.length) return { ok: false, ask: `Qual item eu tiro da lista “${noteTitle}”?` };
      const drop = new Set();
      for (const name of names) {
        const index = findItemIndex(next, name);
        if (index >= 0) drop.add(index);
      }
      next.forEach((item, index) => (drop.has(index) ? removed : keep).push(item));
    }
    if (!removed.length) return { ok: false, ask: all ? `Não há itens marcados na lista “${noteTitle}”.` : `Não achei esse item na lista “${noteTitle}”.` };
    return {
      ok: true,
      action: {
        type, risk: "confirm", targetId: note.id, targetTitle: noteTitle,
        patch: { checklist: keep }, previous: { checklist: previous },
        summary: `🗑️ Tirar da lista “${noteTitle}”: ${listLabels(removed)}`,
      },
    };
  }
  return { ok: false };
}

module.exports = { CHECKLIST_TYPES, normalizeChecklistAction, parseItem, splitItems, findItemIndex };
