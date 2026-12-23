// api/whatsapp-webhook.js
// ============================================================
// Ponto de entrada do assistente de IA no WhatsApp (WhatsApp Business
// Cloud API, da Meta) — o Pulsinho do outro lado da linha: a pessoa
// manda uma mensagem em linguagem natural pro número do PulseNote e
// este webhook entende a intenção e age sozinho: lança gasto/receita,
// cria/conclui/apaga tarefa, cria/busca/apaga anotação, marca hábito,
// marca compromisso, edita ou busca lançamentos, gera relatório
// e estatísticas, e responde confirmando cada ação.
//
// Status: os fluxos de ponta a ponta (vínculo, lançamento por texto e
// foto, comandos, lembretes) estão implementados e testados
// isoladamente. Falta só a confirmação de negócio no Meta Business
// Manager pro número oficial (+55 31 98773-7048) sair do modo teste —
// sem isso, a Cloud API só entrega mensagem pra números cadastrados
// como testadores (ver histórico do bloqueio #130497 em versões
// anteriores, quando o número de teste era +1).
//
// Segurança: TODA requisição POST precisa vir assinada pela Meta
// (cabeçalho X-Hub-Signature-256, verificado com HMAC-SHA256 usando
// WHATSAPP_APP_SECRET — ver verifyMetaSignature() abaixo). Sem o
// segredo configurado, o endpoint recusa QUALQUER POST (falha fechado,
// não aberto) — sem essa checagem, qualquer pessoa que descobrisse essa
// URL poderia forjar uma mensagem da Meta e mexer nos dados de outro
// usuário só sabendo o telefone dele.
//
// Variáveis de ambiente necessárias (além de GEMINI_API_KEY e
// FIREBASE_* que já existem em parse-transaction.js):
//   WHATSAPP_VERIFY_TOKEN     — string secreta escolhida por você, só
//                               para a etapa de verificação do webhook
//                               (GET, feita 1x pelo painel da Meta)
//   WHATSAPP_ACCESS_TOKEN     — token permanente do WhatsApp Cloud API
//   WHATSAPP_PHONE_NUMBER_ID  — id do número, gerado pelo Meta
//   WHATSAPP_APP_SECRET       — "App Secret" do app criado em
//                               developers.facebook.com (Configurações
//                               básicas) — usado só pra VERIFICAR a
//                               assinatura de cada requisição recebida,
//                               nunca enviado em nenhuma chamada.
//
// Comandos entendidos (tudo em linguagem natural, case/acento-insensível
// — classificados por api/_lib/parseCommandIntent.js):
//   Finanças  — lançar gasto/receita, "editar último", buscar
//               lançamentos, "saldo"/"resumo", "relatório de mês X",
//               estatísticas/comparação entre meses, foto de cupom
//   Tarefas   — criar, concluir, apagar; consultar (hoje/atrasadas/semana)
//   Notas     — criar (conteúdo salvo EXATAMENTE como escrito — ver
//               stripNoteCommandPrefix), buscar, apagar
//   Hábitos   — marcar ("fiz academia"), criar, consultar
//   Agenda    — marcar compromisso; consultar compromissos
//   Utilidade — "vincular 123456", "apagar último" (finanças), "ajuda"
//
// Cada ação é sempre confirmada de volta por mensagem — nunca falha em
// silêncio. Mensagens repetidas da Meta (reenvio por instabilidade de
// rede) são ignoradas via claimMessageOnce(). Data de "hoje" sempre no
// fuso de Brasília (getTodayInBrazil), nunca em UTC.
// ============================================================

const crypto = require("node:crypto");
const { AsyncLocalStorage } = require("node:async_hooks");
const { FieldValue, getFirebaseAdmin } = require("./_lib/firebaseAdmin");
const { withoutDashes } = require("./_lib/plainDash");
const {
  parseWorkspaceCommand, listMemberSpaces, chooseWorkspaceForTarget, resolveWorkspace,
  inWorkspace, workspaceFinances, stateForWorkspace, workspaceLine, withSpaceData, isFinanceAction,
} = require("./_lib/workspaceMode");
const { createAiQuota, aiQuotaNotice } = require("./_lib/aiQuota");
const { rememberRequestOidc } = require("./_lib/aiGatewayFetch");
const { parseTransactionImage, parseNoteImage, transcribeAudio } = require("./_lib/parseTransactionAI");
const { parseTextIntent, parseDeterministicIntent, findBestMatch, findBestMatches } = require("./_lib/parseCommandIntent");
const { buildPdfReportBuffer, buildTextPdfBuffer } = require("./_lib/buildPdfReport");
const { getRuntimeConfig, assertFeatureEnabled } = require("./_lib/adminConfig");
const { getUserEntitlements } = require("./_lib/admin");
const { recordUsage } = require("./_lib/usageTracking");
const { cleanFinanceEmoji, guessFinanceEmoji, financeEmoji } = require("./_lib/financeEmoji");
const { normalizeHabits, matchHabitCheckin, matchHabitSkip, habitDayValue, formatHabitAmount, addDays: habitAddDays } = require("./_lib/habits");
const { planHabitCheck, planHabitSkip, applyHabitOp } = require("./_lib/habitActions");
const { pendingHabitReminders } = require("./_lib/habitMessages");
const { userClock, isHabitsCommand, parseReminderReply, parseHabitButton, resultButtons, habitsSummary } = require("./_lib/habitWhatsApp");
const { listAutopilotSuggestions, executeAutopilotSuggestion } = require("./_lib/autopilotService");
const { findSuggestion, formatSuggestionsForWhatsApp } = require("./_lib/autopilot");
const { checkAutopilotAccess } = require("./_lib/autopilotAccess");
const { isLockedNote, readableNotes } = require("./_lib/lockedNotes");
const { askPulsinho, purchaseAmountFromQuestion } = require("./_lib/pulsinhoAssistant");
const { META_GRAPH_VERSION } = require("./_lib/metaGraph");
const { geminiAllowedForPersonalText } = require("./_lib/geminiFetch");
const { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, learnedCategoryId } = require("./_lib/financeCategories");
const { converse, detectSmallTalk, buildSmallTalkReply, greetingLine, firstName, brazilNow } = require("./_lib/pulsinhoBrain");
const { applyActionToState, serializeAction, normalizeAction, formatWhen } = require("./_lib/pulsinhoActions");
const { completeTaskInList } = require("./_lib/taskRecurrence");
const { mentionsPriority, parsePriorityReply, twinWithOtherPriority, taskSeriesMembers, priorityLabel } = require("./_lib/taskPriority");
const { cleanNickname, parseNicknameCommand, parseNicknameReply, callName, nicknameAlts } = require("./_lib/nickname");
const { TONES, TONE_ORDER, EXAMPLE_INTRO, toneOf, parseToneCommand, toneMenuText } = require("./_lib/pulsinhoTone");
const { phrase, receiptPhrase, entryConfirmation } = require("./_lib/entryReply");
const messageContext = new AsyncLocalStorage();

function logStage(stage, startedAt, messageId) {
  const trace = messageId ? crypto.createHash("sha256").update(messageId).digest("hex").slice(0, 10) : "unknown";
  console.info("whatsapp_stage", { trace, stage, durationMs: Date.now() - startedAt });
}

async function timeStage(stage, messageId, work) {
  const startedAt = Date.now();
  try { return await work(); }
  finally { logStage(stage, startedAt, messageId); }
}

const DELIVERY_STATUS_RANK = Object.freeze({ sent: 1, delivered: 2, read: 3, failed: 4 });

function normalizeMetaDeliveryStatus(status) {
  const providerStatus = String(status?.status || "").toLowerCase();
  const providerMessageId = String(status?.id || "");
  if (!DELIVERY_STATUS_RANK[providerStatus] || !providerMessageId) return null;
  const providerMessageIdHash = crypto.createHash("sha256").update(providerMessageId).digest("hex");
  const seconds = Number(status?.timestamp);
  const providerUpdatedAt = Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString()
    : new Date().toISOString();
  const metaCode = String(status?.errors?.[0]?.code || "").replace(/[^0-9A-Za-z_-]/g, "").slice(0, 40);
  return {
    providerMessageIdHash,
    providerStatus,
    providerUpdatedAt,
    providerError: providerStatus === "failed" ? `meta_${metaCode || "delivery_failed"}` : null,
  };
}

function shouldApplyProviderStatus(current, incoming) {
  return (DELIVERY_STATUS_RANK[incoming] || 0) >= (DELIVERY_STATUS_RANK[current] || 0);
}

async function recordMetaDeliveryStatuses(fb, statuses) {
  const db = fb.firestore();
  for (const rawStatus of Array.isArray(statuses) ? statuses : []) {
    const update = normalizeMetaDeliveryStatus(rawStatus);
    if (!update) continue;
    const statusRef = db.collection("whatsappDeliveryStatuses").doc(update.providerMessageIdHash);
    await db.runTransaction(async (tx) => {
      const previous = (await tx.get(statusRef)).data() || {};
      if (shouldApplyProviderStatus(previous.providerStatus, update.providerStatus)) {
        tx.set(statusRef, update, { merge: true });
      }
    });
    const receipts = await db.collection("reminderDeliveries")
      .where("providerMessageIdHash", "==", update.providerMessageIdHash).limit(10).get();
    for (const receipt of receipts.docs) {
      await db.runTransaction(async (tx) => {
        const previous = (await tx.get(receipt.ref)).data() || {};
        if (!shouldApplyProviderStatus(previous.providerStatus, update.providerStatus)) return;
        tx.set(receipt.ref, {
          providerStatus: update.providerStatus,
          providerUpdatedAt: update.providerUpdatedAt,
          ...(update.providerStatus === "failed"
            ? { status: "failed", lastError: update.providerError }
            : {}),
        }, { merge: true });
      });
    }
  }
}

// As categorias padrão (espelho das do app) vivem em
// _lib/financeCategories.js — compartilhadas com a conversa do Pulsinho.

// ── Segurança: verificação de assinatura da Meta ───────────────────
// A Cloud API assina todo POST com HMAC-SHA256 do corpo bruto (raw
// bytes, ANTES de qualquer parse), usando o App Secret como chave —
// cabeçalho "X-Hub-Signature-256: sha256=<hex>". Por isso este arquivo
// desliga o bodyParser padrão da Vercel (ver module.exports.config no
// final) e lê o stream bruto ele mesmo: assinar depois de já ter sido
// re-serializado por um JSON.parse()+JSON.stringify() poderia não bater
// mais byte a byte com o que a Meta assinou.
async function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// Compara em tempo constante (timingSafeEqual) — comparar strings de
// assinatura com "===" vazaria, por timing, quantos bytes iniciais
// bateram, o que author malicioso poderia usar pra forjar a assinatura
// byte a byte. FALHA FECHADO: sem WHATSAPP_APP_SECRET configurado,
// recusa tudo (não faz sentido "aceitar sem verificar").
function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return false;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const provided = signatureHeader.slice("sha256=".length);
  const expected = crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const providedBuf = Buffer.from(provided, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  // Buffers de tamanho diferente fariam timingSafeEqual lançar exceção
  // em vez de devolver false — checa antes.
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

// A Cloud API tem um bug conhecido com números BR: ela entrega o número
// no webhook (`message.from`) SEM o 9º dígito do celular (ex.:
// "553195361992", 12 dígitos), mas exige esse 9 presente pra aceitar o
// ENVIO de resposta pro mesmo número — sem isso, dá erro #131030
// "Recipient phone number not in allowed list" mesmo com o número
// certinho cadastrado na lista de destinatários.
// Só mexe quando reconhece claramente o padrão BR (55 + DDD + 8 dígitos
// = 12 no total); qualquer outro formato passa direto, sem alteração.
function fixBrazilianMobileNumber(phone) {
  if (/^55\d{10}$/.test(phone)) {
    const ddd = phone.slice(2, 4);
    const subscriber = phone.slice(4);
    return `55${ddd}9${subscriber}`;
  }
  return phone;
}

async function sendWhatsAppPayload(to, payload) {
  const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const toFixed = fixBrazilianMobileNumber(to);
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(9000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({ messaging_product: "whatsapp", to: toFixed, ...payload }),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      console.error("whatsapp_send_failed", { status: res.status, code: error?.error?.code || null });
      if (res.status === 429 || res.status >= 500) throw new Error("meta_transient_failure");
      return false;
    }
    return true;
  } catch (err) {
    console.error("whatsapp_send_failed", { error: err?.name || "network_error" });
    throw err;
  } finally {
    logStage("meta_send", startedAt, messageContext.getStore()?.messageId);
  }
}

// Toda resposta passa por aqui: se a mensagem começou com uma saudação
// ("bom dia pulsinho, gastei 30 no almoço"), a primeira resposta enviada
// devolve o cumprimento antes da confirmação. O texto enviado também é
// guardado para o histórico da conversa do Pulsinho.
function decorateOutgoing(body) {
  const store = messageContext.getStore();
  let text = withoutDashes(String(body || ""));
  if (!store) return text;
  if (store.greetingPrefix && !store.greeted) {
    text = `${store.greetingPrefix}\n${text}`;
    store.greeted = true;
  }
  store.sentTexts = [...(store.sentTexts || []), text].slice(-3);
  return text;
}

async function sendWhatsAppMessage(to, rawBody) {
  const body = decorateOutgoing(rawBody);
  const sent = await sendWhatsAppPayload(to, { type: "text", text: { body } });
  if (!sent) throw new Error("meta_message_rejected");
  return true;
}

function buttonFallbackText(body, buttons) {
  const actions = new Set(buttons.map((button) => String(button.id || "").split(":")[1]));
  const reference = String(buttons[0]?.id || "").match(/:(wa_[a-f0-9-]{6,80})$/i)?.[1]?.slice(-6);
  if (!reference) return body;
  if (actions.has("edit") && actions.has("delete")) {
    return `${body}\n\nPara alterar, responda *editar #${reference}*. Para remover, responda *excluir #${reference}*.`;
  }
  if (actions.has("confirm_delete") && actions.has("cancel_delete")) {
    return `${body}\n\nResponda *confirmar exclusão #${reference}* ou *cancelar exclusão #${reference}*.`;
  }
  return body;
}

// Formato de Reply Buttons documentado pelo SDK oficial da Meta:
// https://whatsapp.github.io/WhatsApp-Nodejs-SDK/api-reference/messages/interactive/
async function sendWhatsAppButtons(to, rawBody, buttons, footer = "") {
  const body = decorateOutgoing(rawBody);
  const interactive = {
    type: "button",
    body: { text: body.slice(0, 1024) },
    action: { buttons: buttons.map(({ id, title }) => ({ type: "reply", reply: { id, title } })) },
  };
  if (footer) interactive.footer = { text: footer.slice(0, 60) };
  const sent = await sendWhatsAppPayload(to, { type: "interactive", interactive });
  if (!sent) return sendWhatsAppMessage(to, buttonFallbackText(body, buttons));
  return true;
}

// Lista interativa (até 10 linhas): "Marcar hábito" → escolhe a linha.
// Se a Meta recusar, o texto sai sozinho (ele já diz como marcar).
async function sendWhatsAppList(to, rawBody, buttonText, sectionTitle, rows, fallbackBody = rawBody) {
  if (!rows.length) return sendWhatsAppMessage(to, fallbackBody);
  const body = decorateOutgoing(rawBody);
  const long = body.length > 1024;
  if (long) await sendWhatsAppMessage(to, body);
  const interactive = {
    type: "list",
    body: { text: long ? "Escolha um hábito para marcar 👇" : body },
    action: {
      button: buttonText.slice(0, 20),
      sections: [{
        title: sectionTitle.slice(0, 24),
        rows: rows.slice(0, 10).map(({ id, title, description }) => ({ id, title: title.slice(0, 24), ...(description ? { description: description.slice(0, 72) } : {}) })),
      }],
    },
  };
  const sent = await sendWhatsAppPayload(to, { type: "interactive", interactive });
  if (!sent && !long) return sendWhatsAppMessage(to, fallbackBody);
  return true;
}

// Envio de arquivo é em DUAS etapas na API do WhatsApp: primeiro sobe
// os bytes (multipart/form-data) e recebe um "media id" de volta, só
// depois manda uma mensagem do tipo "document" referenciando esse id.
// FormData/Blob são globais nativos do Node usado aqui (18+), não
// precisou de nenhuma lib nova só pra isso.
async function uploadWhatsAppMedia(buffer, filename, mimeType) {
  const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/media`;
  try {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("file", new Blob([buffer], { type: mimeType }), filename);
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
      body: form,
    });
    if (!res.ok) {
      console.error("Meta recusou o upload do arquivo:", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    return data.id || null;
  } catch (err) {
    console.error("Falha de rede ao subir arquivo pro WhatsApp:", err);
    return null;
  }
}

async function sendWhatsAppDocument(to, mediaId, filename, caption) {
  const sent = await sendWhatsAppPayload(to, {
    type: "document",
    document: { id: mediaId, filename, caption },
  });
  if (!sent) throw new Error("meta_document_rejected");
  return true;
}

// Só retorna algo depois que handleLinkCommand() já criou o vínculo.
async function findUidForPhone(fb, phone) {
  const snap = await fb.firestore().collection("whatsappLinks").doc(phone).get();
  const uid = snap.exists ? snap.data()?.uid : null;
  if (!uid) return null;
  // A exclusão de uma conta pode deixar um vínculo legado para trás
  // (inclusive em versões antigas do app). Nunca recrie userData por
  // mensagem recebida se a identidade correspondente já não existe.
  try {
    const user = await fb.auth().getUser(uid);
    if (user.disabled) return null;
    const store = messageContext.getStore();
    if (store) {
      store.userName = user.displayName || "";
      store.userActor = { email: user.email || "", emailVerified: user.emailVerified === true };
    }
    // O índice do telefone pode ter ficado para trás depois de uma troca
    // feita por uma versão antiga. A fonte da verdade é a conta: um número
    // antigo jamais pode continuar operando só porque ainda possui índice.
    const userSnap = await fb.firestore().collection("userData").doc(uid).get();
    return userSnap.exists && userSnap.data()?.data?.whatsappLinkedPhone === phone ? uid : null;
  } catch (err) {
    if (err?.code === "auth/user-not-found" || err?.code === "auth/invalid-uid") return null;
    throw err;
  }
}

// ── Helper genérico de leitura+mutação+escrita ─────────────────────
// Toda ação disparada pelo WhatsApp que precisa ler o estado do usuário,
// alterá-lo, e escrever de volta segue o MESMO padrão (transação:
// lê o doc inteiro, muda só os campos relevantes, escreve o "data"
// inteiro de volta com merge:true — pra nunca apagar campos que essa
// função nem carregou). Esse helper existe pra não repetir esse padrão
// em cada handler (lançar/editar/apagar finança, tarefa, nota, hábito,
// compromisso) — reduz o risco de um deles divergir e introduzir um bug
// sutil de concorrência.
//
// `mutator(state)` recebe uma CÓPIA rasa do estado atual (segura pra
// mutar os arrays de topo direto) e deve devolver:
//   - `undefined` → aborta, NADA é escrito (ex.: item não encontrado)
//   - qualquer outro valor → escreve `state` de volta e devolve esse
//     valor como resultado de withUserData()
// set(..., { merge: true }) só grava os campos presentes: o que o mutator
// apagou (delete state.nickname, delete state.whatsappPendingX) ficava no
// banco para sempre — "me chama pelo nome" não tirava o apelido. Campos
// removidos viram FieldValue.delete().
function withDeletedKeys(before, after) {
  const data = { ...after };
  for (const key of Object.keys(before || {})) {
    if (!(key in after) || after[key] === undefined) data[key] = FieldValue.delete();
  }
  return data;
}

async function withUserData(fb, uid, mutator, operationName = "") {
  const ref = fb.firestore().collection("userData").doc(uid);
  const inboundId = messageContext.getStore()?.messageId;
  const operationId = inboundId && operationName
    ? crypto.createHash("sha256").update(`${uid}:${inboundId}:${operationName}`).digest("hex")
    : null;
  const appliedRef = operationId ? fb.firestore().collection("whatsappAppliedOperations").doc(operationId) : null;
  let result;
  await fb.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const applied = appliedRef ? await tx.get(appliedRef) : null;
    if (applied?.exists) {
      result = applied.data().result;
      return;
    }
    const current = snap.exists ? snap.data() : { data: {} };
    const before = current.data || {};
    const state = { ...before };
    result = await mutator(state);
    if (result === undefined) return;
    tx.set(ref, { data: withDeletedKeys(before, state), updatedAt: new Date().toISOString() }, { merge: true });
    if (appliedRef) tx.create(appliedRef, { uid, result, appliedAt: new Date().toISOString() });
  });
  return result;
}

// ── Modo financeiro (Pessoal, Casal, Família, Empresa, compartilhado) ──
// O WhatsApp segue o modo escolhido no app (state.preferredWorkspace):
// lança, consulta e responde nele. Resolvido uma vez por mensagem em
// getUserCategoriesAndContext().
function currentWorkspace() {
  return messageContext.getStore()?.workspace || { id: "personal", label: "Pessoal", shared: false };
}
function currentFinances(state) {
  return workspaceFinances(state, currentWorkspace());
}
// Escreve finanças no modo em uso. Pessoal/Casal/Família/Empresa ficam no
// documento da pessoa (com workspaceId); espaço compartilhado grava no
// documento do espaço. O mutator recebe (dados, { inWs, workspace }).
async function withFinanceData(fb, uid, mutator, operationName = "") {
  const workspace = currentWorkspace();
  if (!workspace.shared) {
    return withUserData(fb, uid, (state) => mutator(state, { inWs: (item) => inWorkspace(item, workspace.id), workspace }), operationName);
  }
  const inboundId = messageContext.getStore()?.messageId;
  const operationId = inboundId && operationName
    ? crypto.createHash("sha256").update(`${uid}:${inboundId}:${operationName}`).digest("hex")
    : null;
  const appliedRef = operationId ? fb.firestore().collection("whatsappAppliedOperations").doc(operationId) : null;
  return withSpaceData(fb.firestore(), uid, workspace, (data) => mutator(data, { inWs: () => true, workspace }), { appliedRef, FieldValue });
}

async function getAppliedOperation(fb, uid, messageId, operationName) {
  if (!messageId) return null;
  const id = crypto.createHash("sha256").update(`${uid}:${messageId}:${operationName}`).digest("hex");
  const snap = await fb.firestore().collection("whatsappAppliedOperations").doc(id).get();
  return snap.exists ? snap.data().result : null;
}

async function confirmWhatsAppLink(fb, uid, phone, code) {
  const db = fb.firestore();
  const userRef = db.collection("userData").doc(uid);
  const newLinkRef = db.collection("whatsappLinks").doc(phone);
  const statusRef = db.collection("adminUserStatus").doc(uid);
  return db.runTransaction(async (tx) => {
    const [userSnap, newLinkSnap, statusSnap] = await Promise.all([
      tx.get(userRef), tx.get(newLinkRef), tx.get(statusRef),
    ]);
    if (!userSnap.exists || statusSnap.data()?.disabled === true) return "invalid";
    const state = { ...(userSnap.data()?.data || {}) };
    if (state.whatsappLinkCode !== code ||
        !state.whatsappLinkCodeExpiresAt ||
        new Date(state.whatsappLinkCodeExpiresAt).getTime() <= Date.now()) return "invalid";
    if (newLinkSnap.exists && newLinkSnap.data()?.uid !== uid) {
      // Versões antigas podiam deixar o índice após trocar/desvincular.
      // Só bloqueie um número que ainda consta como ativo na outra conta;
      // um índice órfão pode ser reaproveitado por quem provou possuir o
      // telefone e o novo código de vinculação.
      const previousUid = newLinkSnap.data()?.uid;
      if (typeof previousUid === "string" && previousUid) {
        const previousUser = await tx.get(db.collection("userData").doc(previousUid));
        if (previousUser.exists && previousUser.data()?.data?.whatsappLinkedPhone === phone) {
          return "already_linked";
        }
      }
    }

    const oldPhone = state.whatsappLinkedPhone;
    const oldLinkRef = oldPhone && oldPhone !== phone
      ? db.collection("whatsappLinks").doc(oldPhone) : null;
    const oldLinkSnap = oldLinkRef ? await tx.get(oldLinkRef) : null;
    // Firestore exige todas as leituras antes das escritas. Trocar o índice
    // e o número no usuário numa transação impede a janela de dois números
    // simultaneamente autorizados, inclusive quando há corrida com unlink.
    state.whatsappLinkCode = null;
    state.whatsappLinkCodeExpiresAt = null;
    state.whatsappLinkedPhone = phone;
    if (oldLinkSnap?.data()?.uid === uid) tx.delete(oldLinkRef);
    tx.set(newLinkRef, { uid, linkedAt: new Date().toISOString() });
    tx.set(userRef, { data: state, updatedAt: new Date().toISOString() }, { merge: true });
    return "linked";
  });
}

// Trata "vincular 123456" — o único jeito de um número NOVO (ainda sem
// doc em whatsappLinks) virar conhecido pelo webhook. Ver tela
// Configurações > Integrações > WhatsApp em src/index.html, que gera
// esse código de 6 dígitos e grava em userData/{uid}.data.whatsappLinkCode
// (válido por 10 min). Após confirmar, manda a mensagem de boas-vindas
// completa (buildWelcomeMessages) — não só um "ok, vinculado".
async function handleLinkCommand(fb, phone, text) {
  const match = text.trim().match(/^vincular\s+(\d{4,8})$/i);
  const code = match?.[1];
  if (!code) {
    await sendWhatsAppMessage(phone, 'Pra vincular, mande exatamente: "vincular" seguido do código de 6 dígitos que aparece em Configurações no PulseNote.');
    return;
  }

  const db = fb.firestore();

  // Índice de campo único (data.whatsappLinkCode) é automático no
  // Firestore — não precisa criar índice composto pra essa query.
  const snap = await db.collection("userData").where("data.whatsappLinkCode", "==", code).get();
  if (snap.empty) {
    await sendWhatsAppMessage(phone, "Código inválido ou já usado. Gere um novo em Configurações > Integrações no PulseNote.");
    return;
  }

  // Extremamente improvável, mas por segurança: se por coincidência mais
  // de uma pessoa tiver esse código pendente ao mesmo tempo, fica com
  // quem gerou por último (expiresAt mais distante no futuro).
  let matchUid = null;
  let matchExpiresAt = 0;
  const now = Date.now();
  snap.forEach((docSnap) => {
    const s = docSnap.data().data || {};
    const expiresAt = s.whatsappLinkCodeExpiresAt ? new Date(s.whatsappLinkCodeExpiresAt).getTime() : 0;
    if (expiresAt > now && expiresAt > matchExpiresAt) {
      matchUid = docSnap.id;
      matchExpiresAt = expiresAt;
    }
  });

  if (!matchUid) {
    await sendWhatsAppMessage(phone, "Esse código expirou (validade de 10 min). Gere um novo em Configurações > Integrações no PulseNote.");
    return;
  }

  const result = await confirmWhatsAppLink(fb, matchUid, phone, code);
  if (result === "already_linked") {
    await sendWhatsAppMessage(phone, "Esse número já está vinculado a outra conta do PulseNote. Desvincule-o da conta anterior antes de usar este código.");
    return;
  }
  if (result !== "linked") {
    await sendWhatsAppMessage(phone, "Esse código expirou ou já foi usado. Gere um novo em Configurações > Integrações no PulseNote.");
    return;
  }
  let name = "";
  try { name = (await fb.auth().getUser(matchUid))?.displayName || ""; } catch { name = ""; }
  // Modo em uso (Pessoal, Casal…) e apelido já salvo, para a mensagem de
  // boas-vindas falar do jeito certo desde a primeira linha.
  let workspaceLabel = "Pessoal";
  let nickname = "";
  try {
    const userState = (await db.collection("userData").doc(matchUid).get()).data()?.data || {};
    nickname = cleanNickname(userState.nickname);
    workspaceLabel = (await resolveWorkspace(db, matchUid, userState))?.label || "Pessoal";
  } catch (error) {
    console.warn("whatsapp_welcome_context_failed", { code: error?.code || error?.name || "error" });
  }
  const welcome = buildWelcomeMessages(name, { workspaceLabel, nickname });
  for (const part of welcome.messages) await sendWhatsAppMessage(phone, part);
  if (welcome.nicknameQuestion) {
    await withUserData(fb, matchUid, (state) => {
      state.whatsappPendingNickname = { createdAt: new Date().toISOString() };
      return true;
    }, "ask_nickname_welcome");
    await sendWhatsAppButtons(phone, welcome.nicknameQuestion, [{ id: "nick:keep", title: "Pode ser pelo nome" }], "Ou responda com o apelido");
  }
}

// Categorias fixas + as que o usuário criou (state.customCategories),
// no mesmo formato que buildCategoryPayload() já monta no app.js.
// Também devolve o ÚLTIMO lançamento financeiro feito por aqui (source
// "whatsapp") com seu timestamp — de graça, já que é o MESMO documento
// que a gente já ia buscar pras categorias, sem leitura extra no
// Firestore. Isso alimenta o classificador de intenção com contexto
// real da "última coisa que a pessoa fez por aqui", pra ele reconhecer
// corrigir/apagar mesmo em mensagens curtas e sem verbo (ex.: "dia 1
// desse mês", "foi ontem") como referência a esse lançamento — em vez de
// tratar cada mensagem como se não houvesse conversa nenhuma antes dela.
async function getUserCategoriesAndContext(fb, uid) {
  const doc = await fb.firestore().collection("userData").doc(uid).get();
  const state = doc.exists ? doc.data().data || {} : {};
  const custom = Array.isArray(state.customCategories) ? state.customCategories : [];

  const despesa = [
    ...DEFAULT_EXPENSE_CATEGORIES,
    ...custom.filter((c) => (c.type || "despesa") === "despesa"),
  ].map((c) => ({ id: c.id, type: "despesa", label: c.label }));

  const receita = [
    ...DEFAULT_INCOME_CATEGORIES,
    ...custom.filter((c) => c.type === "receita"),
  ].map((c) => ({ id: c.id, type: "receita", label: c.label }));

  const categories = [...despesa, ...receita];
  let workspace = { id: "personal", label: "Pessoal", shared: false };
  try {
    workspace = await resolveWorkspace(fb.firestore(), uid, state);
  } catch (error) {
    console.warn("whatsapp_workspace_resolve_failed", { code: error?.code || error?.name || "error" });
  }
  const store = messageContext.getStore();
  if (store) {
    store.workspace = workspace;
    // Apelido escolhido pela pessoa substitui o nome da conta nas conversas.
    if (store.accountName === undefined) store.accountName = store.userName || "";
    store.userName = callName(state, store.accountName);
    store.pulsinhoTone = toneOf(state);
    store.altNames = nicknameAlts(state);
    store.aiProviderPreference = state.aiProviderPreference || "auto";
  }
  const finances = workspaceFinances(state, workspace);
  const lastFinanceEntry = finances.find((f) => f.source === "whatsapp") || null;
  const pendingClarification = state.whatsappPendingClarification || null;
  const pendingFinanceEdit = state.whatsappPendingFinanceEdit || null;
  const pendingMediaEntry = state.whatsappPendingMediaEntry || null;
  const pendingDelete = state.whatsappPendingDelete || null;
  const pendingAssistantAction = state.whatsappPendingAssistantAction || null;
  const pendingTaskPriority = state.whatsappPendingTaskPriority || null;
  const pendingTaskTwin = state.whatsappPendingTaskTwin || null;
  const pendingNickname = state.whatsappPendingNickname || null;

  return { categories, lastFinanceEntry, pendingClarification, pendingFinanceEdit, pendingMediaEntry, pendingDelete, pendingAssistantAction, pendingTaskPriority, pendingTaskTwin, pendingNickname };
}

// ── Prioridade de tarefas criadas pelo WhatsApp ─────────────────
// Sem prioridade na mensagem: a tarefa entra como Média e o Pulsinho
// pergunta (botões Baixa/Alta/Urgente ou resposta digitada). Depois, se
// houver a mesma tarefa pendente com outra prioridade, pergunta se mantém
// as duas ou exclui a outra — nada é apagado sem essa escolha.
async function askTaskPriorityOnWhatsApp(fb, uid, phone, task, leadText) {
  await withUserData(fb, uid, (state) => {
    state.whatsappPendingTaskPriority = { taskId: task.id, createdAt: new Date().toISOString() };
    state.whatsappPendingTaskTwin = null;
    return true;
  }, "pending_task_priority");
  await sendWhatsAppButtons(phone, `${leadText ? `${leadText}\n\n` : ""}❓ *Qual a prioridade?* Se não responder, fica *Média*.`, [
    { id: `tp:${task.id}:Baixa`, title: "Baixa" },
    { id: `tp:${task.id}:Alta`, title: "Alta" },
    { id: `tp:${task.id}:Urgente`, title: "Urgente" },
  ], "Ou responda: baixa, média, alta ou urgente.");
}

async function askTaskTwinOnWhatsApp(fb, uid, phone, task, twin, leadText) {
  await withUserData(fb, uid, (state) => {
    state.whatsappPendingTaskTwin = { taskId: task.id, twinId: twin.id, createdAt: new Date().toISOString() };
    return true;
  }, "pending_task_twin");
  await sendWhatsAppButtons(phone, `${leadText ? `${leadText}\n\n` : ""}⚠️ Você já tem “${twin.title}” com prioridade *${priorityLabel(twin.priority)}*. A nova ficou *${priorityLabel(task.priority)}*.\nQuer manter as duas ou excluir a outra?`, [
    { id: `tt:keep:${task.id}`, title: "Manter as duas" },
    { id: `tt:del:${task.id}:${twin.id}`, title: "Excluir a outra" },
  ], "Nada é apagado sem a sua escolha.");
}

// Depois de criar uma tarefa: pergunta a prioridade ou, se a mensagem já
// dizia, confere se há a mesma tarefa com outra prioridade.
async function followUpCreatedTask(fb, uid, phone, task, rawText, leadText) {
  if (!task?.id) return false;
  if (!mentionsPriority(rawText)) {
    await askTaskPriorityOnWhatsApp(fb, uid, phone, task, leadText);
    return true;
  }
  const state = await loadUserState(fb, uid);
  const twin = twinWithOtherPriority(state.tasks, task);
  if (!twin) return false;
  await askTaskTwinOnWhatsApp(fb, uid, phone, task, twin, leadText);
  return true;
}

async function setTaskPriorityFromWhatsApp(fb, uid, phone, taskId, priority) {
  const result = await withUserData(fb, uid, (state) => {
    state.whatsappPendingTaskPriority = null;
    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    const index = tasks.findIndex((task) => task?.id === taskId);
    if (index < 0) return { missing: true };
    // Lembrete que se repete: a prioridade vale para todos os dias da série.
    const ids = new Set(taskSeriesMembers(tasks, tasks[index]).map((task) => task.id));
    tasks.forEach((task, at) => { if (ids.has(task?.id)) tasks[at] = { ...task, priority }; });
    return { task: tasks[index], count: ids.size, twin: twinWithOtherPriority(tasks, tasks[index]) };
  }, `set_task_priority_${priority}`);
  if (!result || result.missing) {
    await sendWhatsAppMessage(phone, "Não encontrei mais essa tarefa. Talvez tenha sido apagada no app.");
    return;
  }
  const lead = `✅ Prioridade *${priorityLabel(priority)}* em “${result.task.title}”${result.count > 1 ? ` (os ${result.count} lembretes)` : ""}.`;
  if (result.twin) await askTaskTwinOnWhatsApp(fb, uid, phone, result.task, result.twin, lead);
  else await sendWhatsAppMessage(phone, lead);
}

async function resolveTaskTwinFromWhatsApp(fb, uid, phone, choice, taskId, twinId) {
  const result = await withUserData(fb, uid, (state) => {
    const pending = state.whatsappPendingTaskTwin;
    state.whatsappPendingTaskTwin = null;
    if (choice !== "delete") return { kept: true };
    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    const targetId = twinId || pending?.twinId;
    const index = tasks.findIndex((task) => task?.id === targetId);
    if (index < 0) return { missing: true };
    const [removed] = tasks.splice(index, 1);
    const kept = tasks.find((task) => task?.id === (taskId || pending?.taskId));
    return { removed, kept: kept || null };
  }, `task_twin_${choice}`);
  if (result?.kept === true) await sendWhatsAppMessage(phone, "👍 Mantive as duas, cada uma com a sua prioridade.");
  else if (result?.removed) await sendWhatsAppMessage(phone, `🗑️ Excluí a outra “${result.removed.title}” (prioridade ${priorityLabel(result.removed.priority)}).${result.kept ? ` Ficou só a de prioridade *${priorityLabel(result.kept.priority)}*.` : ""}`);
  else await sendWhatsAppMessage(phone, "Essa tarefa já não existe mais. Nada foi apagado.");
}

// Botões tp:<tarefa>:<prioridade> e tt:keep|del:<tarefa>[:<outra>].
async function handleTaskPriorityButton(fb, uid, phone, replyId) {
  const prio = /^tp:([\w-]{1,80}):(Baixa|Media|Alta|Urgente)$/.exec(replyId);
  if (prio) { await setTaskPriorityFromWhatsApp(fb, uid, phone, prio[1], prio[2]); return true; }
  const twin = /^tt:(keep|del):([\w-]{1,80})(?::([\w-]{1,80}))?$/.exec(replyId);
  if (twin) { await resolveTaskTwinFromWhatsApp(fb, uid, phone, twin[1] === "del" ? "delete" : "keep", twin[2], twin[3] || ""); return true; }
  return false;
}

// 10 minutos pra responder "qual categoria" antes da pergunta expirar
// — mesma lógica/janela do contexto de "lançamento recente" usado pra
// correção de data (RECENT_CONTEXT_WINDOW_MS em parseCommandIntent.js).
const CLARIFICATION_WINDOW_MS = 10 * 60 * 1000;
// Memória da conversa no WhatsApp: últimas 20 mensagens, por até 7 dias.
const ASSISTANT_CONTEXT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const ASSISTANT_THREAD_LIMIT = 20;

async function loadWhatsAppAssistantHistory(fb, uid) {
  const snapshot = await fb.firestore().collection("whatsappAssistantThreads").doc(uid).get();
  if (!snapshot.exists) return [];
  const data = snapshot.data() || {};
  const age = Date.now() - new Date(data.updatedAt || 0).getTime();
  if (!Number.isFinite(age) || age < 0 || age > ASSISTANT_CONTEXT_WINDOW_MS) return [];
  return Array.isArray(data.messages) ? data.messages.slice(-ASSISTANT_THREAD_LIMIT) : [];
}

async function saveWhatsAppAssistantTurn(fb, uid, history, question, reply) {
  const store = messageContext.getStore();
  if (store) store.turnSaved = true;
  const messages = [
    ...(Array.isArray(history) ? history : []),
    { role: "user", content: String(question || "").slice(0, 1200) },
    { role: "assistant", content: String(reply || "").slice(0, 1600) },
  ].filter((item) => ["user", "assistant"].includes(item.role) && item.content).slice(-ASSISTANT_THREAD_LIMIT);
  await fb.firestore().collection("whatsappAssistantThreads").doc(uid).set({ uid, messages, updatedAt: new Date().toISOString() });
}

async function savePendingAssistantAction(fb, uid, action) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingAssistantAction = { ...action, createdAt: new Date().toISOString() };
    return true;
  }, "save_assistant_action");
}

async function clearPendingAssistantAction(fb, uid) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingAssistantAction = null;
    return true;
  }, "clear_assistant_action");
}

// Ações confirmadas pela pessoa ("sim"/botão). Versão 2: lista de ações
// já validadas por pulsinhoActions (inclusive exclusões). Cada alvo é
// revalidado aqui — se o item sumiu pelo app, nada acontece com ele.
async function applyPendingAssistantActions(fb, uid, pending) {
  if (!pendingIsFresh(pending)) return null;
  const actions = Array.isArray(pending.actions) ? pending.actions.slice(0, 6) : [];
  // Espaço compartilhado: exclusões/correções de lançamentos valem lá.
  const toSpace = currentWorkspace().shared ? actions.filter(isFinanceAction) : [];
  const spaceDone = toSpace.length ? await withFinanceData(fb, uid, (data) => {
    const done = [];
    for (const action of toSpace) {
      const result = applyActionToState(data, action);
      if (result.ok) done.push({ type: action.type, title: action.targetTitle || action.record?.title || action.record?.description || "", summary: action.summary });
    }
    return done.length ? done : undefined;
  }, "apply_assistant_actions_space") : null;
  return withUserData(fb, uid, (state) => {
    const done = Array.isArray(spaceDone) ? [...spaceDone] : [];
    for (const action of actions.filter((item) => !toSpace.includes(item))) {
      const result = applyActionToState(state, action, { today: userClock(state.timeZone).today });
      if (result.ok) done.push({ type: action.type, title: action.targetTitle || action.record?.title || action.record?.description || "", summary: action.summary });
    }
    state.whatsappPendingAssistantAction = null;
    return { done };
  }, "apply_assistant_actions");
}

function confirmedActionLine(item) {
  if (item.type.startsWith("delete_")) return `🗑️ Excluído: “${item.title}”`;
  return item.summary;
}

async function applyPendingAssistantAction(fb, uid, pending) {
  if (!pendingIsFresh(pending)) return null;
  return withUserData(fb, uid, (state) => {
    const payload = pending.payload || {};
    const title = String(payload.title || payload.description || "").trim().slice(0, 180);
    if (!title) return undefined;
    const id = crypto.randomUUID();
    const isoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? value : getTodayInBrazil();
    if (pending.type === "create_task") {
      state.tasks = Array.isArray(state.tasks) ? state.tasks : [];
      state.tasks.unshift({ id, title, status: "Pendente", priority: ["Baixa", "Media", "Alta", "Urgente"].includes(payload.priority) ? payload.priority : "Media", dueDate: isoDate(payload.dueDate), createdAt: getTodayInBrazil(), completedAt: "", dueTime: String(payload.dueTime || "").slice(0, 5), reminder: payload.reminder === "none" ? "none" : (Number.isInteger(Number(payload.reminder)) && payload.reminder !== null && payload.reminder !== "" ? Math.min(10080, Math.max(0, Number(payload.reminder))) : 15), sourceNoteId: "", subtasks: [], recurrence: null });
    } else if (pending.type === "create_event") {
      state.events = Array.isArray(state.events) ? state.events : [];
      state.events.push({ id, title, date: isoDate(payload.date), time: String(payload.time || "").slice(0, 5), location: String(payload.location || "Sem local").slice(0, 120), reminder: payload.reminder === "none" ? "none" : (Number.isInteger(Number(payload.reminder)) && payload.reminder !== null && payload.reminder !== "" ? Math.min(10080, Math.max(0, Number(payload.reminder))) : 15), notes: String(payload.notes || "").slice(0, 500) });
    } else if (pending.type === "create_note") {
      state.notes = Array.isArray(state.notes) ? state.notes : [];
      state.notes.unshift({ id, title, description: String(payload.description || "").slice(0, 3000), category: String(payload.category || "Geral").slice(0, 60), folder: "Entrada", tags: [], priority: "Media", checklist: [], attachments: [], goal: "", observations: "", color: "blue", textColor: "", favorite: false, createdAt: getTodayInBrazil(), convertedToTaskId: "" });
    } else if (pending.type === "create_transaction") {
      const amount = Math.round(Math.abs(Number(payload.amount) || 0) * 100) / 100;
      if (!amount) return undefined;
      const type = payload.type === "receita" ? "receita" : "despesa";
      state.finances = Array.isArray(state.finances) ? state.finances : [];
      state.finances.unshift({ id, type, amount, category: String(payload.category || (type === "receita" ? "outros_receita" : "outros")).slice(0, 60), description: title, date: isoDate(payload.date), accountId: "", workspaceId: currentWorkspace().shared ? "personal" : currentWorkspace().id, source: "whatsapp", createdAt: new Date().toISOString() });
    } else {
      return undefined;
    }
    state.whatsappPendingAssistantAction = null;
    return { type: pending.type, title };
  }, "apply_assistant_action");
}

async function saveWhatsAppPendingClarification(fb, uid, clarification) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingClarification = { ...clarification, createdAt: new Date().toISOString() };
    return true;
  }, "save_clarification");
}

async function clearWhatsAppPendingClarification(fb, uid) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingClarification = null;
    return true;
  }, "clear_clarification");
}

async function savePendingMediaEntry(fb, uid, pending) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingMediaEntry = { ...pending, createdAt: new Date().toISOString() };
    return state.whatsappPendingMediaEntry;
  }, "save_media_candidate");
}

async function clearPendingMediaEntry(fb, uid) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingMediaEntry = null;
    return true;
  }, "clear_media_candidate");
}

function pendingIsFresh(pending, maxAgeMs = 10 * 60 * 1000) {
  const created = Date.parse(pending?.createdAt || "");
  return Number.isFinite(created) && Date.now() - created >= 0 && Date.now() - created <= maxAgeMs;
}

// Tenta casar a resposta da pessoa com uma das opções oferecidas —
// por número ("1", "2)", "opção 3") ou pelo nome da categoria (sem
// acento/emoji, por inclusão parcial pra tolerar "faculdade" batendo
// com "🎓 Faculdade"). Devolve o categoryId escolhido, ou null se a
// mensagem não pareceu uma resposta à pergunta.
function matchClarificationReply(text, options, categories) {
  const raw = String(text || "").trim().toLowerCase();
  if (!raw) return null;

  const numMatch = raw.match(/^(?:op[cç][aã]o\s*)?([1-9])\b/);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < options.length) return options[idx];
  }

  // Só tira acento/caixa do texto da PESSOA — nada de cortar "primeira
  // palavra" aqui (isso é só pro emoji do RÓTULO da categoria, abaixo;
  // aplicado na resposta também, cortava a palavra inteira quando ela
  // não tinha espaço nenhum, tipo "educação" virando "").
  const stripAccents = (str) => String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const stripEmojiPrefix = (str) => stripAccents(str).replace(/^\S+\s*/, "");

  const normText = stripAccents(raw);
  if (!normText) return null;
  for (const id of options) {
    const label = categories.find((c) => c.id === id)?.label || "";
    const normLabel = stripEmojiPrefix(label);
    if (normLabel && (normText.includes(normLabel) || normLabel.includes(normText))) return id;
  }
  return null;
}

// Grava no MESMO documento que o app usa (userData/{uid}.data.finances).
// IMPORTANTE: o app guarda a categoria no campo "category" (não
// "categoryId" — esse é só o nome usado durante o parsing da IA). Sem
// esse mapeamento, o lançamento aparece "sem categoria" em gráficos,
// metas e no detalhamento por categoria dentro do app.
// `rawMessage`: o texto exatamente como a pessoa mandou (ou um marcador
// pra lançamentos por foto) — guardado pra auditoria, nunca reescrito.
async function appendFinanceEntry(fb, uid, entry, rawMessage) {
  return withFinanceData(fb, uid, (state, { inWs, workspace }) => {
    const finances = Array.isArray(state.finances) ? state.finances : (state.finances = []);
    // Como a pessoa já categorizou essa descrição antes vale mais que o
    // palpite — exceto quando ela acabou de escolher a categoria (1, 2, 3…).
    if (!entry.categoryLocked) {
      const learned = learnedCategoryId(state, entry.description, entry.type);
      if (learned) entry = { ...entry, categoryId: learned };
    }
    const record = {
      id: `wa_${crypto.randomUUID()}`,
      source: "whatsapp",
      createdAt: new Date().toISOString(),
      type: entry.type,
      amount: entry.amount,
      category: entry.categoryId,
      description: entry.description,
      date: entry.date,
      whatsappRawMessage: rawMessage || "",
      paymentMethod: paymentMethodForEntry(entry, rawMessage),
      ...(workspace.id !== "personal" ? { workspaceId: workspace.id, addedBy: uid } : {}),
    };
    // Emoji do que foi comprado (o da IA ou pelas palavras); sem pista,
    // a confirmação usa o emoji da categoria.
    const emoji = cleanFinanceEmoji(entry.emoji) || guessFinanceEmoji(entry.description, entry.type) || guessFinanceEmoji(rawMessage, entry.type);
    if (emoji) record.emoji = emoji;
    finances.unshift(record);
    const categoryGoal = (state.finGoals || []).find((goal) => inWs(goal) && goal.categoryId === entry.categoryId && Number(goal.limit) > 0);
    if (entry.type === "despesa" && categoryGoal) {
      const month = String(entry.date || "").slice(0, 7);
      const spent = finances
        .filter((item) => inWs(item) && item.type === "despesa" && item.category === entry.categoryId && String(item.date || "").startsWith(month))
        .reduce((sum, item) => sum + Number(item.amount || 0), 0);
      record.budgetUsagePercent = Math.round((spent / Number(categoryGoal.limit)) * 10000) / 100;
    }
    return record;
  }, "append_finance");
}

// Baixa uma mídia (foto, áudio) mandada pelo WhatsApp. Fluxo em 2 passos,
// exigido pela própria API da Meta: 1) pega a URL temporária do arquivo
// a partir do id da mensagem; 2) baixa o arquivo nessa URL — as duas
// chamadas precisam do mesmo Bearer token, ou a Meta recusa.
// Retorna { base64, mimeType } ou null se algo falhar.
async function downloadWhatsAppMedia(mediaId) {
  if (!/^[a-zA-Z0-9_-]{6,120}$/.test(String(mediaId || ""))) return null;
  try {
    const metaRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${mediaId}`, {
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!metaRes.ok) {
      console.error("whatsapp_media_metadata_failed", { status: metaRes.status });
      return null;
    }
    const meta = await metaRes.json(); // { url, mime_type, sha256, file_size, id }
    const maxBytes = 8 * 1024 * 1024;
    if (Number(meta.file_size) > maxBytes || !/^https:\/\//i.test(String(meta.url || ""))) return null;

    const fileRes = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!fileRes.ok) {
      console.error("Falha ao baixar arquivo da mídia:", fileRes.status);
      return null;
    }
    if (Number(fileRes.headers.get("content-length")) > maxBytes) return null;
    const buffer = Buffer.from(await fileRes.arrayBuffer());

    // WhatsApp manda fotos grandes às vezes (até ~5MB) — o Gemini aceita,
    // mas por segurança cortamos um teto folgado pra não estourar o
    // limite de payload da function na Vercel.
    if (buffer.byteLength > maxBytes) {
      console.error("Mídia grande demais:", buffer.byteLength);
      return null;
    }

    // A Meta manda áudio de voz como "audio/ogg; codecs=opus": o parâmetro
    // não é um tipo válido para a IA, então fica só "audio/ogg".
    const mimeType = String(meta.mime_type || "").split(";")[0].trim().toLowerCase() || "image/jpeg";
    return { base64: buffer.toString("base64"), mimeType };
  } catch (err) {
    console.error("whatsapp_media_download_failed", { error: err?.name || "network_error" });
    return null;
  }
}

// A confirmação do WhatsApp mantém o nome da categoria por extenso, mas usa
// o mesmo emoji dela como uma pista visual rápida. Assim a pessoa reconhece
// o tipo do gasto antes mesmo de ler a linha inteira.
function categoryNameForWhatsApp(label, fallback = "Outros") {
  const clean = String(label || "")
    .replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "")
    .trim();
  return clean || fallback;
}

function formatWhatsAppAmount(value) {
  const amount = Number(value || 0);
  if (!Number.isFinite(amount)) return "0,00";
  return amount.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function inferPaymentMethod(rawMessage) {
  const text = String(rawMessage || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\bpix\b/.test(text)) return "Pix";
  if (/\bboleto\b/.test(text)) return "Boleto";
  if (/\b(debito|cartao de debito)\b/.test(text)) return "Cartão de débito";
  if (/\b(credito|cartao|visa|mastercard)\b/.test(text)) return "Cartão de crédito";
  if (/\b(dinheiro|especie)\b/.test(text)) return "Dinheiro";
  if (/\b(transferencia|ted|doc)\b/.test(text)) return "Transferência";
  return "";
}

function paymentMethodForEntry(entry, rawMessage) {
  // Uma mídia pode ter método desconhecido mesmo que a legenda mencione
  // "boleto" como tipo do documento. O valor vazio é intencional.
  return typeof entry?.paymentMethod === "string" ? entry.paymentMethod : inferPaymentMethod(rawMessage);
}

function inferMediaCaptionPaymentMethod(caption) {
  const method = inferPaymentMethod(caption);
  if (method !== "Boleto") return method;
  const text = String(caption || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return /\b(?:paguei|pago|paga|quitado|quitada)\b.{0,40}\bboleto\b|\bboleto\b.{0,40}\b(?:pago|paga|quitado|quitada)\b/.test(text)
    ? "Boleto" : "";
}

function paymentMethodForMedia(assessment, caption) {
  const detected = assessment?.paymentMethod;
  // Em boleto ainda pendente, o tipo do documento não comprova como ele
  // será pago. Uma legenda que confirma o pagamento pode esclarecer.
  return (detected === "Boleto" && assessment?.paymentStatus !== "pago" ? "" : detected)
    || inferMediaCaptionPaymentMethod(caption);
}

function isPhotoNoteRequest(caption) {
  const text = String(caption || "").trim();
  // "nota fiscal" é um documento financeiro, não uma anotação pessoal.
  return /^(?:anota(?:r|ção)?|salvar (?:como )?nota)(?:\b|:)/i.test(text)
    || /^nota(?:\s*:.*)?$/i.test(text);
}

function isDestructiveAudioIntent(result) {
  return result?.ok === true && (result.intent === "finance_delete_last"
    || (result.intent === "task_action" && result.task?.action === "delete")
    || (result.intent === "note_action" && result.note?.action === "delete"));
}

// Como o Pulsinho fala com esta pessoa: jeito escolhido e apelido. Depois de
// um "Oi, Dodô! 👋" na mesma mensagem, o nome não se repete.
function voiceFromContext(seed = "") {
  const store = messageContext.getStore() || {};
  const greeting = store.greetingPrefix && !store.greeted;
  return {
    tone: store.pulsinhoTone,
    name: greeting ? "" : firstName(store.userName || ""),
    altNames: store.altNames || [],
    seed: seed || store.messageId || "",
  };
}

// Mesma cara dos lançamentos feitos na conversa: uma frase do Pulsinho e a
// linha do que ficou salvo. "kind" escolhe a frase pronta; "lead" traz uma
// frase já escrita.
function formatWhatsAppFinanceConfirmation(record, entry, categories, { kind = "entry", lead = "", today = getTodayInBrazil() } = {}) {
  const saved = {
    ...record,
    type: record?.type || entry.type,
    amount: record?.amount ?? entry.amount,
    category: record?.category || entry.categoryId,
    description: record?.description || entry.description,
    date: record?.date || entry.date,
  };
  const workspace = currentWorkspace();
  return entryConfirmation(saved, {
    lead: lead || phrase(kind, voiceFromContext(saved.id)),
    categories,
    today,
    paymentMethod: typeof record?.paymentMethod === "string" ? record.paymentMethod : inferPaymentMethod(record?.whatsappRawMessage),
    spaceLine: workspaceLine(workspace),
    notice: workspace.notice || "",
  });
}

// Documento sem comprovação de pagamento: diz o que leu e pergunta.
function formatUnpaidDocument(entry, assessment, categories, today = getTodayInBrazil()) {
  const label = categories.find((c) => c.id === entry.categoryId)?.label || "";
  const emoji = financeEmoji({ emoji: entry.emoji, description: entry.description, type: entry.type, categoryLabel: label });
  const due = String(assessment?.dueDate || "");
  const dueText = /^\d{4}-\d{2}-\d{2}$/.test(due) ? `, ${due < today ? "venceu" : "vence"} ${formatWhen(due, "", today)}` : "";
  return `${phrase("bill", voiceFromContext())}\n\n${emoji} *${entry.description}* · R$ ${formatWhatsAppAmount(entry.amount)}${dueText}\n\nO que você quer que eu faça?`;
}

// Compartilhado entre texto e foto: salva o lançamento e manda a
// confirmação organizada, ou a mensagem de "não entendi" se a IA não
// conseguiu extrair nada válido.
async function finishParsedResult({ fb, uid, fromPhone, categories, result, failureMsg, rawMessage, fromReceipt = false }) {
  if (!result.ok) {
    await sendWhatsAppMessage(fromPhone, failureMsg);
    return;
  }

  const store = messageContext.getStore();
  // A frase do comprovante é escrita enquanto o lançamento é salvo; ela só é
  // enviada depois que salvou.
  const [record, lead] = await Promise.all([
    timeStage("finance_write", store?.messageId, () => appendFinanceEntry(fb, uid, result.entry, rawMessage)),
    fromReceipt
      ? timeStage("receipt_reply", store?.messageId, () => receiptPhrase({ ...voiceFromContext(), entry: result.entry, providerPreference: store?.aiProviderPreference }))
      : "",
  ]);
  await sendWhatsAppButtons(fromPhone, formatWhatsAppFinanceConfirmation(record, result.entry, categories, { lead }), [
    { id: `fin:edit:${record.id}`, title: "Editar" },
    { id: `fin:delete:${record.id}`, title: "Excluir" },
  ], "Use os botões para corrigir ou excluir.");
}

// Data de "hoje" no fuso de Brasília, não em UTC (o servidor da Vercel
// roda em UTC — entre 21h e 23:59 no horário de Brasília, UTC já virou o
// dia seguinte, o que fazia lançamentos tardios caírem com a data errada,
// igual ao bug do toLocalIso() que já existe no app pro mesmo motivo).
function getTodayInBrazil() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

// Evita processar a MESMA mensagem duas vezes — a Meta reenvia o mesmo
// evento quando não recebe 200 rápido o suficiente (ou em qualquer
// instabilidade de rede), o que sem isso duplicaria lançamentos.
// `.create()` do Admin SDK falha se o doc já existe — usamos isso como
// trava atômica: só a primeira chamada "ganha" e processa de verdade.
async function claimMessageOnce(fb, messageId) {
  if (!messageId) throw new Error("missing_whatsapp_message_id");
  const ref = fb.firestore().collection("whatsappProcessedMessages").doc(messageId);
  return fb.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    if (snap.exists && snap.data().status === "processed") return "processed";
    if (snap.exists && snap.data().status === "processing" && Number(snap.data().leaseUntil) > now) return "busy";
    tx.set(ref, { status: "processing", leaseUntil: now + 90000, updatedAt: new Date(now).toISOString() }, { merge: true });
    return snap.exists ? "claimed_retry" : "claimed";
  });
}

async function markMessageProcessed(fb, messageId) {
  await fb.firestore().collection("whatsappProcessedMessages").doc(messageId).set({
    status: "processed", leaseUntil: 0, processedAt: new Date().toISOString(),
  }, { merge: true });
}

async function releaseMessageClaim(fb, messageId) {
  await fb.firestore().collection("whatsappProcessedMessages").doc(messageId).set({
    status: "failed", leaseUntil: 0, updatedAt: new Date().toISOString(),
  }, { merge: true });
}

// Tira acentos e caixa pra comparar comandos ("Último" == "ultimo").
function normalizeCommand(text) {
  return text.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// Casamento por PADRÃO (verbo + objeto opcional), não mais por lista
// fechada de frases exatas — a lista antiga (Set de frases literais)
// só cobria "apagar ultimo"/"apagar o ultimo"/"apagar ultimo lancamento"
// e nada além disso: "exclua o ultimo gasto", "apagar o ultimo gasto"
// ou qualquer sinônimo (excluir/deletar/remover) caíam fora e iam pro
// classificador de IA, que não tinha nenhuma intenção de "apagar" pra
// devolver — por isso viravam "não entendi". Isso aqui cobre o verbo
// (apagar/apaga/excluir/exclua/deletar/deleta/remover/remove/desfazer/
// cancelar) com "o/a", "ultimo/ultima/penultimo" e o objeto
// (gasto/despesa/receita/lançamento/compra/registro). Só uma posição
// explícita autoriza a exclusão; uma classificação da IA nunca basta.
const DELETE_COMMAND_RE = /^(apaga|apagar|exclui|exclua|excluir|deleta|deletar|remove|remover|desfaz|desfazer|cancela|cancelar)(\s+(o|a))?(\s+(ultimo|ultima|penultimo|penultima))?(\s+(gasto|despesa|receita|lancamento|compra|registro))?$/;
function isDeleteCommand(norm) {
  return DELETE_COMMAND_RE.test(norm);
}

function financeDeletionTarget(norm) {
  if (!isDeleteCommand(norm)) return null;
  const words = norm.split(/\s+/);
  const hasPosition = words.some((word) => /^(?:ultimo|ultima|penultimo|penultima)$/.test(word));
  const hasObject = words.some((word) => /^(?:gasto|despesa|receita|lancamento|compra|registro)$/.test(word));
  // Mantém apenas o atalho legado anunciado na ajuda. Outros verbos
  // sem objeto ("cancela o último") podem se referir a tarefas/notas.
  const legacyLastEntry = /^apaga(?:r)?\s+(?:o\s+)?ultimo$/.test(norm);
  return {
    underspecified: !hasPosition || (!hasObject && !legacyLastEntry),
    offset: words.some((word) => word === "penultimo" || word === "penultima") ? 1 : 0,
    type: words.includes("receita") ? "receita"
      : words.some((word) => ["gasto", "despesa", "compra"].includes(word)) ? "despesa" : null,
  };
}

function isBalanceCommand(norm) {
  if (norm === "saldo" || norm === "meu saldo" || norm === "resumo" || norm === "resumo do mes") return true;
  // "quanto gastei em julho" é relatório de julho, não o saldo do mês
  // atual. Só atalhamos as perguntas sem período (ou explicitamente
  // sobre este mês); as demais seguem ao parser determinístico/IA.
  return /^quanto (gastei|recebi)( (nesse|neste|esse|este) mes)?[?!. ]*$/.test(norm);
}

// Apaga só lançamentos feitos pelo WhatsApp (nunca pelo app). O alvo
// explícito é exigido aqui também, para que nenhum novo chamador da IA
// possa contornar a validação do handler.
// Só localiza (sem apagar) o lançamento de "apagar último gasto": a
// exclusão acontece depois, pelo botão de confirmação.
async function findLastWhatsAppEntry(fb, uid, target) {
  if (!target || target.underspecified || ![0, 1].includes(target.offset)
    || ![null, "receita", "despesa"].includes(target.type)) return null;
  const state = await loadUserState(fb, uid);
  const finances = currentFinances(state);
  const matching = finances.filter((entry) => entry?.source === "whatsapp" && /^wa_/.test(String(entry.id || "")) && (!target.type || entry.type === target.type));
  return matching[target.offset] || null;
}

async function deleteLastWhatsAppEntry(fb, uid, target) {
  if (!target || target.underspecified || ![0, 1].includes(target.offset)
    || ![null, "receita", "despesa"].includes(target.type)) return undefined;
  const { offset, type } = target;
  return withFinanceData(fb, uid, (state, { inWs }) => {
    const finances = Array.isArray(state.finances) ? state.finances : [];
    const matchingIndexes = finances.flatMap((entry, index) =>
      inWs(entry) && entry.source === "whatsapp" && (!type || entry.type === type) ? [index] : []);
    const idx = matchingIndexes[offset] ?? -1;
    if (idx === -1) return undefined;
    const deletedEntry = finances[idx];
    state.finances = [...finances.slice(0, idx), ...finances.slice(idx + 1)];
    return deletedEntry;
  }, "delete_last_finance");
}

// Corrige o ÚLTIMO lançamento feito pelo WhatsApp com só os campos que
// vieram na intenção "finance_edit_last" (o resto fica como estava).
async function editLastWhatsAppEntry(fb, uid, patch) {
  return withFinanceData(fb, uid, (state, { inWs }) => {
    const finances = Array.isArray(state.finances) ? state.finances : [];
    const idx = finances.findIndex((f) => inWs(f) && f.source === "whatsapp");
    if (idx === -1) return undefined;
    const current = finances[idx];
    const updated = {
      ...current,
      type: patch.type || current.type,
      amount: patch.amount !== undefined ? patch.amount : current.amount,
      category: patch.categoryId || current.category,
      description: patch.description || current.description,
      date: patch.date || current.date,
    };
    finances[idx] = updated;
    return updated;
  }, "edit_last_finance");
}

async function getWhatsAppEntryById(fb, uid, recordId) {
  const shared = currentWorkspace().shared ? currentFinances({}) : [];
  const fromSpace = shared.find((item) => item.id === recordId && item.source === "whatsapp");
  if (fromSpace) return fromSpace;
  const snap = await fb.firestore().collection("userData").doc(uid).get();
  const finances = snap.exists && Array.isArray(snap.data()?.data?.finances) ? snap.data().data.finances : [];
  return finances.find((item) => item.id === recordId && item.source === "whatsapp") || null;
}

// Descrição nova → emoji novo (o antigo era do que estava escrito antes).
function editedEmoji(entry, patch) {
  if (!patch.description || patch.description === entry.description) return {};
  return { emoji: guessFinanceEmoji(patch.description, entry.type) || "" };
}

async function editWhatsAppEntryById(fb, uid, recordId, patch) {
  // Lançamento de espaço compartilhado: edita lá e limpa a pendência no
  // documento da pessoa (o documento do espaço só guarda finanças).
  if (currentWorkspace().shared) {
    const updated = await withFinanceData(fb, uid, (data) => {
      const finances = Array.isArray(data.finances) ? data.finances : [];
      const idx = finances.findIndex((item) => item.id === recordId && item.source === "whatsapp");
      if (idx < 0) return undefined;
      finances[idx] = {
        ...finances[idx],
        amount: patch.amount ?? finances[idx].amount,
        description: patch.description || finances[idx].description,
        category: patch.categoryId || finances[idx].category,
        date: patch.date || finances[idx].date,
        ...editedEmoji(finances[idx], patch),
      };
      return finances[idx];
    }, "edit_finance_by_id_space");
    if (updated) {
      await clearPendingFinanceEdit(fb, uid);
      return updated;
    }
  }
  return withUserData(fb, uid, (state) => {
    const finances = Array.isArray(state.finances) ? state.finances : [];
    const idx = finances.findIndex((item) => item.id === recordId && item.source === "whatsapp");
    if (idx < 0) return undefined;
    const updated = {
      ...finances[idx],
      amount: patch.amount ?? finances[idx].amount,
      description: patch.description || finances[idx].description,
      category: patch.categoryId || finances[idx].category,
      date: patch.date || finances[idx].date,
      ...editedEmoji(finances[idx], patch),
    };
    finances[idx] = updated;
    state.whatsappPendingFinanceEdit = null;
    return updated;
  }, "edit_finance_by_id");
}

async function deleteWhatsAppEntryById(fb, uid, recordId) {
  if (currentWorkspace().shared) {
    const removed = await withFinanceData(fb, uid, (data) => {
      const finances = Array.isArray(data.finances) ? data.finances : [];
      const idx = finances.findIndex((item) => item.id === recordId && item.source === "whatsapp");
      if (idx < 0) return undefined;
      const [item] = finances.splice(idx, 1);
      return item;
    }, "delete_finance_by_id_space");
    if (removed) return removed;
  }
  return withUserData(fb, uid, (state) => {
    const finances = Array.isArray(state.finances) ? state.finances : [];
    const idx = finances.findIndex((item) => item.id === recordId && item.source === "whatsapp");
    if (idx < 0) return undefined;
    const removed = finances[idx];
    state.finances = finances.filter((item) => item.id !== recordId);
    return removed;
  }, "delete_finance_by_id");
}

async function setPendingFinanceEdit(fb, uid, recordId) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingFinanceEdit = { recordId, createdAt: new Date().toISOString() };
    return true;
  }, "pending_finance_edit");
}

async function clearPendingFinanceEdit(fb, uid) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingFinanceEdit = null;
    return true;
  }, "clear_finance_edit");
}

function parseFinanceEditReply(text, categories) {
  const raw = String(text || "").trim();
  const patch = {};
  const amountMatch = raw.match(/^(?:valor\s*[:=]?\s*)?(?:r\$\s*)?(\d[\d.,]*)\s*(?:reais?)?$/i);
  if (amountMatch) {
    const amount = require("./_lib/localTextFallback").extractAmountFromText(amountMatch[1]);
    if (Number.isFinite(amount) && amount > 0) patch.amount = amount;
  }
  const descriptionMatch = raw.match(/^descri[cç][aã]o\s*[:=]?\s*(.+)$/i);
  if (descriptionMatch) patch.description = descriptionMatch[1].trim().slice(0, 60);
  const categoryMatch = raw.match(/^categoria\s*[:=]?\s*(.+)$/i);
  if (categoryMatch) {
    const wanted = normalizeCommand(categoryMatch[1]);
    const candidate = categories.find((c) => normalizeCommand(categoryNameForWhatsApp(c.label)) === wanted || normalizeCommand(c.id) === wanted);
    if (candidate) patch.categoryId = candidate.id;
  }
  return Object.keys(patch).length ? patch : null;
}

function parseFinanceReferenceCommand(normalizedText) {
  const match = String(normalizedText || "").match(/^(editar|excluir|confirmar exclusao|cancelar exclusao)\s+#?([a-f0-9]{6})$/);
  if (!match) return null;
  const action = { editar: "edit", excluir: "delete", "confirmar exclusao": "confirm_delete", "cancelar exclusao": "cancel_delete" }[match[1]];
  return { action, reference: match[2] };
}

async function findWhatsAppEntryIdByReference(fb, uid, reference) {
  const snap = await fb.firestore().collection("userData").doc(uid).get();
  const finances = [
    ...(currentWorkspace().shared ? currentFinances({}) : []),
    ...(snap.exists && Array.isArray(snap.data()?.data?.finances) ? snap.data().data.finances : []),
  ];
  const matches = finances.filter((item) => item.source === "whatsapp" &&
    typeof item.id === "string" && item.id.endsWith(reference));
  return matches.length === 1 ? matches[0].id : null;
}

// Busca lançamentos por palavra-chave (descrição OU categoria), com
// filtro opcional de mês/ano — usado pela intenção "finance_search".
// Só leitura, não passa por withUserData.
async function searchFinanceEntries(fb, uid, { query, month, year }, categories) {
  const doc = await fb.firestore().collection("userData").doc(uid).get();
  const state = doc.exists ? doc.data().data || {} : {};
  const finances = currentFinances(state);
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const q = norm(query);

  let filtered = finances.filter((f) => {
    const label = categories.find((c) => c.id === f.category)?.label || "";
    return norm(f.description).includes(q) || norm(f.category).includes(q) || norm(label).includes(q);
  });
  if (month && year) {
    const prefix = `${year}-${String(month).padStart(2, "0")}`;
    filtered = filtered.filter((f) => typeof f.date === "string" && f.date.startsWith(prefix));
  }
  return filtered.slice(0, 8);
}

// Resumo do mês atual (baseado no fuso de Brasília) — pra responder
// "saldo" sem precisar abrir o app.
async function buildBalanceSummary(fb, uid, todayIso) {
  const doc = await fb.firestore().collection("userData").doc(uid).get();
  const state = doc.exists ? doc.data().data || {} : {};
  const finances = currentFinances(state);
  const monthPrefix = todayIso.slice(0, 7); // "2026-07"

  let income = 0;
  let expense = 0;
  for (const f of finances) {
    if (typeof f.date !== "string" || !f.date.startsWith(monthPrefix)) continue;
    const amount = Number(f.amount) || 0;
    if (f.type === "receita") income += amount;
    else expense += amount;
  }

  const monthName = new Date(`${monthPrefix}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long" });
  return { income, expense, balance: income - expense, monthName };
}

// Relatório de UM mês específico (passado ou não) — diferente do
// buildBalanceSummary (que é sempre o mês atual, usado pelo comando
// rápido "saldo"). Além do total, traz os 5 maiores gastos por
// categoria — é o que "relatório do mês passado" pede de verdade, não
// só um número solto. Também é a base de "estatísticas"/comparação.
async function buildMonthlyReport(fb, uid, month, year) {
  const doc = await fb.firestore().collection("userData").doc(uid).get();
  const state = doc.exists ? doc.data().data || {} : {};
  const finances = currentFinances(state);
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;

  const entries = finances.filter((f) => typeof f.date === "string" && f.date.startsWith(monthPrefix));
  let income = 0;
  let expense = 0;
  const byCategory = {};
  for (const f of entries) {
    const amount = Number(f.amount) || 0;
    if (f.type === "receita") {
      income += amount;
    } else {
      expense += amount;
      byCategory[f.category] = (byCategory[f.category] || 0) + amount;
    }
  }

  const topCategories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const monthName = new Date(`${monthPrefix}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return {
    income, expense, balance: income - expense, monthName, topCategories,
    hasEntries: entries.length > 0, expenseCount: entries.filter((f) => f.type !== "receita").length,
    entries: entries.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
  };
}

function formatMonthlyReport(summary, categories) {
  const { income, expense, balance, monthName, topCategories, hasEntries } = summary;
  if (!hasEntries) return `📊 Não encontrei nenhum lançamento em ${monthName}.`;

  const balanceIcon = balance >= 0 ? "✅" : "⚠️";
  let msg = `📊 Relatório de ${monthName}:\n💰 Receitas: R$ ${formatWhatsAppAmount(income)}\n💸 Gastos: R$ ${formatWhatsAppAmount(expense)}\n${balanceIcon} Saldo: R$ ${formatWhatsAppAmount(balance)}`;
  if (topCategories.length > 0) {
    msg += `\n\nMaiores gastos:`;
    for (const [categoryId, total] of topCategories) {
      const label = categoryNameForWhatsApp(categories.find((c) => c.id === categoryId)?.label, categoryId || "Outros");
      msg += `\n${label}: R$ ${formatWhatsAppAmount(total)}`;
    }
  }
  return msg;
}

// Mensagem de "estatísticas" — sempre mostra o período principal, e se
// a pessoa pediu comparação explícita ("comparado ao mês passado"),
// soma a variação percentual de gasto entre os dois períodos.
function formatStatsMessage(main, compareData) {
  const { income, expense, balance, monthName, hasEntries, expenseCount } = main;
  if (!hasEntries) return `📈 Não encontrei nenhum lançamento em ${monthName} pra calcular estatísticas.`;

  const avgExpense = expenseCount > 0 ? expense / expenseCount : 0;
  const balanceIcon = balance >= 0 ? "✅" : "⚠️";
  let msg = `📈 Estatísticas de ${monthName}:\n💰 Receitas: R$ ${formatWhatsAppAmount(income)}\n💸 Gastos: R$ ${formatWhatsAppAmount(expense)} (${expenseCount} lançamento${expenseCount === 1 ? "" : "s"}, média de R$ ${formatWhatsAppAmount(avgExpense)})\n${balanceIcon} Saldo: R$ ${formatWhatsAppAmount(balance)}`;

  if (compareData && compareData.hasEntries) {
    const diff = expense - compareData.expense;
    const pct = compareData.expense > 0 ? (diff / compareData.expense) * 100 : null;
    const arrow = diff > 0 ? "📈 mais" : diff < 0 ? "📉 menos" : "igual";
    const pctText = pct !== null ? ` (${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%)` : "";
    msg += `\n\nComparado a ${compareData.monthName}: gastou R$ ${formatWhatsAppAmount(Math.abs(diff))} ${arrow}${pctText}.`;
  }
  return msg;
}

// includeYear=true pras confirmações de lançamento (o gasto pode ser de
// um mês/ano diferente do atual, então "01/09" sozinho seria ambíguo);
// omitido (padrão) nas listas de tarefa/compromisso/agenda, onde o ano é
// sempre o corrente e só polui a mensagem.
function formatDateBr(iso, { includeYear = false } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-");
  return includeYear ? `${d}/${m}/${y}` : `${d}/${m}`;
}

// Consulta tarefas/compromissos direto do Firestore (mesma lógica de
// "aberto" usada em api/send-reminders.js: status diferente de
// Concluida/Cancelada) — pra responder "minhas tarefas" sem precisar
// abrir o app.
async function buildAgendaMessage(fb, uid, filter, todayIso) {
  const doc = await fb.firestore().collection("userData").doc(uid).get();
  const state = doc.exists ? doc.data().data || {} : {};
  const tasks = Array.isArray(state.tasks) ? state.tasks : [];
  const events = Array.isArray(state.events) ? state.events : [];
  const isOpen = (t) => t.status !== "Concluida" && t.status !== "Cancelada";
  const weekAheadIso = new Date(new Date(`${todayIso}T00:00:00`).getTime() + 7 * 86400000)
    .toISOString().slice(0, 10);

  let title = "";
  let relevantTasks = [];
  let relevantEvents = [];

  if (filter === "hoje") {
    title = "📋 Hoje";
    relevantTasks = tasks.filter((t) => isOpen(t) && t.dueDate === todayIso);
    relevantEvents = events.filter((e) => e.date === todayIso);
  } else if (filter === "atrasadas") {
    title = "⏰ Tarefas atrasadas";
    relevantTasks = tasks.filter((t) => isOpen(t) && t.dueDate && t.dueDate < todayIso);
  } else if (filter === "semana") {
    title = "📅 Essa semana";
    relevantTasks = tasks.filter((t) => isOpen(t) && t.dueDate && t.dueDate >= todayIso && t.dueDate <= weekAheadIso);
    relevantEvents = events.filter((e) => e.date && e.date >= todayIso && e.date <= weekAheadIso);
  } else {
    title = "🗒️ Suas pendências";
    relevantTasks = tasks.filter(isOpen)
      .sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999")).slice(0, 10);
    relevantEvents = events.filter((e) => e.date && e.date >= todayIso)
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  }

  if (relevantTasks.length === 0 && relevantEvents.length === 0) {
    if (filter === "atrasadas") return "✅ Nenhuma tarefa atrasada, tudo em dia!";
    return `${title}: nada por aqui no momento 🎉`;
  }

  let msg = `${title}:`;
  if (relevantTasks.length > 0) {
    msg += `\n\n📌 Tarefas:`;
    for (const t of relevantTasks) {
      msg += `\n• ${t.title}${t.dueDate ? ` (${formatDateBr(t.dueDate)})` : ""}`;
    }
  }
  if (relevantEvents.length > 0) {
    msg += `\n\n📅 Compromissos:`;
    for (const e of relevantEvents) {
      msg += `\n• ${e.title}${e.time ? ` às ${e.time}` : ""} (${formatDateBr(e.date)})`;
    }
  }
  return msg;
}

// ── Tarefas ─────────────────────────────────────────────────────
// Boleto lido por foto/PDF e ainda não pago vira conta agendada (mesmo
// formato do "Agendar conta" do app), no espaço pessoal.
async function scheduleBillFromWhatsApp(fb, uid, entry, dueDate) {
  return withFinanceData(fb, uid, (state, { workspace }) => {
    const scheduled = Array.isArray(state.scheduledFinances) ? state.scheduledFinances : (state.scheduledFinances = []);
    const item = {
      id: crypto.randomUUID(),
      description: String(entry.description || "Boleto").slice(0, 120),
      amount: Number(entry.amount) || 0,
      date: dueDate,
      type: "despesa",
      categoryId: entry.categoryId || "contas",
      status: "scheduled",
      workspaceId: workspace.id,
      source: "whatsapp",
      createdAt: new Date().toISOString(),
    };
    scheduled.push(item);
    return item;
  }, "schedule_bill");
}

async function createTaskFromWhatsApp(fb, uid, { title, dueDate, dueTime, reminder, priority }, todayIso, rawMessage) {
  return withUserData(fb, uid, (state) => {
    const tasks = Array.isArray(state.tasks) ? state.tasks : (state.tasks = []);
    const task = {
      id: crypto.randomUUID(),
      title,
      status: "Pendente",
      priority: priority || "Media",
      dueDate: dueDate || "",
      dueTime: dueTime || "",
      reminder: Number.isInteger(reminder) && reminder >= 0 && reminder <= 10080 ? reminder : 15,
      createdAt: todayIso,
      completedAt: "",
      sourceNoteId: "",
      subtasks: [],
      recurrence: null,
      source: "whatsapp",
      whatsappRawMessage: rawMessage || "",
    };
    tasks.unshift(task);
    return task;
  }, "create_task");
}

// Ação de tarefa validada pelo mesmo normalizador da IA, sobre o estado
// atual: lembrete que se repete (série) e "muda a prioridade de X".
async function applyTaskActionFromWhatsApp(fb, uid, raw, { categories, rawMessage }) {
  const now = brazilNow();
  return withUserData(fb, uid, (state) => {
    const normalized = normalizeAction(raw, {
      state, categories, today: now.today, nowTime: now.time, channel: "whatsapp", workspaceId: "personal", rawMessage,
    });
    if (!normalized.ok) return { ask: normalized.ask || "" };
    const outcome = applyActionToState(state, normalized.action);
    if (!outcome.ok) return { ask: "Essa tarefa já não existe mais." };
    return { action: normalized.action, record: outcome.record || null };
  }, `task_${raw.type}`);
}

async function completeTaskByQuery(fb, uid, query) {
  return withUserData(fb, uid, (state) => {
    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    const open = tasks.filter((t) => t.status !== "Concluida" && t.status !== "Cancelada");
    const match = findBestMatch(query, open, "title");
    if (!match) return undefined;
    // A data é a de quem usa, e tarefa que repete já deixa a próxima criada.
    const { today } = userClock(state.timeZone);
    const { task, next } = completeTaskInList(tasks, match.id, today);
    return { ...task, nextWhen: next ? formatWhen(next.dueDate, next.dueTime, today) : "" };
  }, "complete_task");
}

// Exclusão por texto nunca escolhe arbitrariamente entre itens empatados.
// Guarda somente IDs oferecidos ao usuário; a escolha é revalidada na
// transação seguinte, inclusive se o item tiver sido removido pelo app.
function offerDeleteChoices(state, kind, matches) {
  if (matches.length > 10) {
    state.whatsappPendingDelete = null;
    return { status: "too_many", kind };
  }
  const choices = matches.map((item) => ({
    id: item.id,
    title: item.title || "Sem título",
    date: item.dueDate || item.createdAt || "",
  }));
  state.whatsappPendingDelete = { kind, choices, createdAt: new Date().toISOString() };
  return { status: choices.length === 1 ? "confirm" : "ambiguous", kind, choices };
}

function formatDeleteChoices(result) {
  const noun = result.kind === "task" ? "tarefa" : "nota";
  if (result.status === "too_many") return `Encontrei muitas ${noun}s parecidas. Não apaguei nada. Envie um nome mais específico.`;
  if (result.status === "confirm") {
    return `Excluir a ${noun} “${String(result.choices[0].title).slice(0, 80)}”? Responda *1* para confirmar ou *cancelar*. (Nada foi apagado ainda.)`;
  }
  const lines = result.choices.map((choice, index) => {
    const date = String(choice.date || "").slice(0, 10);
    const reference = String(choice.id || "").slice(0, 6);
    return `${index + 1}) ${String(choice.title).slice(0, 65)}${date ? ` · ${date}` : ""}${reference ? ` (#${reference})` : ""}`;
  });
  return `Encontrei ${result.choices.length} ${noun}s parecidas. Não apaguei nenhuma. Qual delas deseja excluir?\n${lines.join("\n")}\n\nResponda com o número ou *cancelar* (até 10 minutos).`;
}

async function clearPendingDelete(fb, uid) {
  return withUserData(fb, uid, (state) => {
    state.whatsappPendingDelete = null;
    return true;
  }, "clear_pending_delete");
}

async function selectPendingDelete(fb, uid, number) {
  return withUserData(fb, uid, (state) => {
    const pending = state.whatsappPendingDelete;
    if (!pendingIsFresh(pending)) {
      state.whatsappPendingDelete = null;
      return { status: "expired" };
    }
    const choice = pending.choices?.[number - 1];
    if (!choice?.id || !["task", "note"].includes(pending.kind)) return { status: "invalid" };
    const key = pending.kind === "task" ? "tasks" : "notes";
    const items = Array.isArray(state[key]) ? state[key] : [];
    const match = items.find((item) => item.id === choice.id);
    state.whatsappPendingDelete = null;
    if (!match) return { status: "missing", kind: pending.kind };
    state[key] = items.filter((item) => item.id !== choice.id);
    return { status: "deleted", kind: pending.kind, item: match };
  }, "select_pending_delete");
}

async function deleteTaskByQuery(fb, uid, query) {
  return withUserData(fb, uid, (state) => {
    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    const matches = findBestMatches(query, tasks, "title");
    if (!matches.length) return undefined;
    // Mesmo com um único resultado, a exclusão só acontece com o "1".
    return offerDeleteChoices(state, "task", matches);
  }, "delete_task");
}

// ── Notas ───────────────────────────────────────────────────────
// Remove só o prefixo de comando reconhecível ("anota:", "nota -",
// "anotar" etc.) — o RESTO da mensagem é gravado exatamente como veio,
// sem nenhuma reescrita. Se nenhum prefixo bater, usa a mensagem
// inteira como está (mais seguro do que arriscar cortar conteúdo real).
function stripNoteCommandPrefix(rawText) {
  const m = rawText.match(/^\s*(anotar?|nota)\s*[:\-–—]?\s*/i);
  if (m && m[0].length < rawText.length) {
    return rawText.slice(m[0].length).trim();
  }
  return rawText.trim();
}

async function createNoteFromWhatsApp(fb, uid, { title, description }, todayIso, rawMessage) {
  return withUserData(fb, uid, (state) => {
    const notes = Array.isArray(state.notes) ? state.notes : (state.notes = []);
    const note = {
      id: crypto.randomUUID(),
      title: title || description.slice(0, 40),
      description,
      category: "Geral",
      folder: "Entrada",
      tags: [],
      priority: "Media",
      checklist: [],
      attachments: [],
      goal: "",
      observations: "",
      color: "blue",
      favorite: false,
      createdAt: todayIso,
      source: "whatsapp",
      whatsappRawMessage: rawMessage || "",
    };
    notes.unshift(note);
    return note;
  }, "create_note");
}

// Busca (só leitura) por título OU conteúdo — usado por "note_action"
// com action "search". Devolve até 5 resultados, mais recentes primeiro.
async function searchNotes(fb, uid, query) {
  const doc = await fb.firestore().collection("userData").doc(uid).get();
  const state = doc.exists ? doc.data().data || {} : {};
  const notes = Array.isArray(state.notes) ? state.notes : [];
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const q = norm(query);
  if (!q) return [];
  // Nota trancada: só o título conta (o conteúdo está cifrado no app).
  return notes.filter((n) => norm(n.title).includes(q) || (!isLockedNote(n) && norm(n.description).includes(q))).slice(0, 5);
}

async function deleteNoteByQuery(fb, uid, query) {
  return withUserData(fb, uid, (state) => {
    // Notas trancadas não são apagadas por mensagem: só no app, com a senha.
    const notes = readableNotes(state.notes);
    const titleMatches = findBestMatches(query, notes, "title");
    const matches = titleMatches.length ? titleMatches : findBestMatches(query, notes, "description");
    if (!matches.length) return undefined;
    // Mesmo com um único resultado, a exclusão só acontece com o "1".
    return offerDeleteChoices(state, "note", matches);
  }, "delete_note");
}

// ── Compromissos ────────────────────────────────────────────────
async function createEventFromWhatsApp(fb, uid, { title, date, time, reminder, location }, rawMessage) {
  return withUserData(fb, uid, (state) => {
    const events = Array.isArray(state.events) ? state.events : (state.events = []);
    const event = {
      id: crypto.randomUUID(),
      title,
      date,
      time,
      location: location || "Sem local",
      reminder: Number.isInteger(reminder) && reminder >= 0 && reminder <= 10080 ? reminder : 15,
      notes: "",
      source: "whatsapp",
      whatsappRawMessage: rawMessage || "",
    };
    events.push(event); // mesmo padrão do saveEvent() no app — push, não unshift
    return event;
  }, "create_event");
}

// ── Conversa do Pulsinho (cérebro compartilhado com o app) ────────
// Pedidos de confirmação usam botões "Sim"/"Não"; sem botões (falha de
// envio interativo), a pessoa responde "sim" ou "não" em texto.
const CONFIRM_YES_RE = /^(?:confirmar|confirmo|confirma|sim|s|ss|isso|isso mesmo|pode|pode sim|pode fazer|pode apagar|pode excluir|manda ver|bora|ok|claro|fechado|faz|faz isso|exclui|apaga|sim pode|sim confirmo|sim por favor)$/;
const CONFIRM_NO_RE = /^(?:cancelar|cancela|nao|n|agora nao|deixa|deixa pra la|esquece|nao precisa|melhor nao|nao quero|nem|negativo)$/;

function confirmationReply(norm) {
  const clean = norm.replace(/[!.?,]+/g, " ").replace(/\s+/g, " ").trim();
  if (CONFIRM_YES_RE.test(clean)) return "yes";
  if (CONFIRM_NO_RE.test(clean)) return "no";
  return null;
}

// ── Hábitos pelo WhatsApp, sem IA (rápido e sem gastar o limite) ──
// "hábitos" → resumo + lista · resposta ao lembrete ("feito", "500",
// "pular") · "pula a academia hoje" · check-in ("fiz academia", "bebi
// 500 ml"). Toda mudança volta com botões: Desfazer · +250 ml · Meus hábitos.

function habitWhen(date, today) {
  if (date === today) return " hoje";
  if (date === habitAddDays(today, -1)) return " ontem";
  const [, m, d] = date.split("-");
  return ` em ${d}/${m}`;
}

// Uma mudança num hábito, dentro da transação (idempotente por mensagem).
// plan(habit, data) → { changed, op | [op…], text, date } ou null.
// O resultado guardado é enxuto: dá para refazer os botões num reenvio.
async function commitHabitChange(fb, uid, habitId, plan, opName) {
  let result = null;
  const saved = await withUserData(fb, uid, (data) => {
    result = null;
    const list = Array.isArray(data.habits) ? data.habits : [];
    const index = list.findIndex((item) => item?.id === habitId);
    if (index < 0) return undefined;
    const habit = normalizeHabits([list[index]])[0];
    if (!habit || habit.auto) return undefined;
    const p = plan(habit, data);
    if (!p) return undefined;
    result = {
      text: p.text, changed: Boolean(p.changed), date: p.date,
      habit: { id: habit.id, kind: habit.kind, step: habit.step, unit: habit.unit, name: habit.name },
      prev: { value: habitDayValue(habit, p.date, null).value, skip: Boolean(habit.skips?.[p.date]) },
    };
    if (!p.changed) return undefined;
    let next = list[index];
    for (const op of [].concat(p.op)) {
      next = applyHabitOp(next, op);
      if (!next) return undefined;
    }
    list[index] = next;
    data.habits = list;
    return result;
  }, opName);
  return saved || result;
}

async function sendHabitResult(phone, result, { undo = true } = {}) {
  if (!result?.text) return false;
  if (!result.changed) {
    await sendWhatsAppMessage(phone, result.text);
    return true;
  }
  const buttons = resultButtons(result.habit, result.date, result.prev).filter((b) => undo || !b.id.startsWith("hb:set:"));
  await sendWhatsAppButtons(phone, result.text, buttons);
  return true;
}

function checkPlan(date, today, { amount, done = true } = {}) {
  return (habit, data) => ({ ...planHabitCheck(habit, data, { date, today, done, amount }), date });
}
function skipPlan(date, today) {
  return (habit, data) => ({ ...planHabitSkip(habit, data, { date, today, skip: true }), date });
}

async function sendHabitsSummary(fb, uid, phone, state) {
  const data = state || await loadUserState(fb, uid);
  const { today } = userClock(data.timeZone);
  const summary = habitsSummary(data, today);
  // Sem a lista (Meta recusou), o texto não fala em "tocar".
  const plain = summary.text.replace("Toque em *Marcar hábito* 👇 ou me conte do seu jeito", "Me conte do seu jeito");
  await sendWhatsAppList(phone, summary.text, "Marcar hábito", "Para hoje", summary.rows, plain);
}

// Texto livre. Devolve true se respondeu.
async function tryHabitWhatsApp(fb, uid, phone, rawText) {
  const text = String(rawText || "").trim();
  if (!text || text.length > 80) return false;
  if (isHabitsCommand(text)) {
    await sendHabitsSummary(fb, uid, phone);
    return true;
  }
  if (text.endsWith("?")) return false;
  const state = await loadUserState(fb, uid);
  const habits = normalizeHabits(state?.habits);
  if (!habits.length) return false;
  const clock = userClock(state.timeZone);
  const today = clock.today;

  // Resposta curta logo depois de um lembrete.
  const reply = parseReminderReply(text, pendingHabitReminders(state, today, clock), clock.hour * 60 + clock.minute);
  if (reply) {
    const plan = reply.kind === "skip" ? skipPlan(today, today) : checkPlan(today, today, { amount: reply.amount });
    return sendHabitResult(phone, await commitHabitChange(fb, uid, reply.habit.id, plan, "habit_reminder_reply"));
  }
  // "pula a academia hoje", "hoje não vou na academia".
  const skip = matchHabitSkip(text, habits);
  if (skip && !skip.habit.auto) {
    const date = habitAddDays(today, skip.offset || 0);
    return sendHabitResult(phone, await commitHabitChange(fb, uid, skip.habit.id, skipPlan(date, today), "habit_skip"));
  }
  // "fiz academia", "bebi 500 ml", "li ontem".
  const match = matchHabitCheckin(text, habits);
  if (match && !match.habit.auto) {
    const date = habitAddDays(today, match.offset || 0);
    return sendHabitResult(phone, await commitHabitChange(fb, uid, match.habit.id, checkPlan(date, today, { amount: match.amount }), "habit_checkin"));
  }
  return false;
}

// Botões e lista: hb:list · hb:do:<id> · hb:add:<id>:<dia> · hb:set:… (desfazer)
async function handleHabitButton(fb, uid, phone, replyId) {
  const parsed = parseHabitButton(replyId);
  if (!parsed) return false;
  const state = await loadUserState(fb, uid);
  if (parsed.action === "list") {
    await sendHabitsSummary(fb, uid, phone, state);
    return true;
  }
  const { today } = userClock(state.timeZone);
  const habit = normalizeHabits(state?.habits).find((h) => h.id === parsed.id);
  if (!habit || habit.auto) {
    await sendWhatsAppMessage(phone, "Esse hábito não existe mais (pode ter sido apagado no app). Mande *hábitos* para ver a lista de hoje.");
    return true;
  }
  const date = parsed.date || today;
  if (date > today || date < habitAddDays(today, -7)) {
    await sendWhatsAppMessage(phone, "Esse botão é de um dia muito antigo: por aqui dá para mexer só nos últimos 7 dias. Mande *hábitos* para ver hoje.");
    return true;
  }
  if (parsed.action === "do" || parsed.action === "add") {
    return sendHabitResult(phone, await commitHabitChange(fb, uid, habit.id, checkPlan(date, today), `habit_button_${parsed.action}`));
  }
  // Desfazer: volta o dia ao valor (e ao "pulado") de antes.
  const result = await commitHabitChange(fb, uid, habit.id, (current) => {
    const now = habitDayValue(current, date, null).value;
    const nowSkip = Boolean(current.skips?.[date]);
    const when = habitWhen(date, today);
    if (now === parsed.value && nowSkip === parsed.skip) {
      return { changed: false, date, text: `${current.name}: já está como antes${when} 👍` };
    }
    const ops = [];
    if (now !== parsed.value) ops.push({ date, value: parsed.value });
    if (nowSkip !== parsed.skip) ops.push({ date, skip: parsed.skip });
    const state = parsed.skip ? "pulado" : current.kind === "count"
      ? `${formatHabitAmount(parsed.value, current.unit)} de ${formatHabitAmount(current.target, current.unit)}`
      : parsed.value > 0 ? "feito" : "não marcado";
    return { changed: true, op: ops, date, text: `↩️ Desfeito. ${current.name}${when}: ${state}.` };
  }, "habit_button_undo");
  return sendHabitResult(phone, result, { undo: false });
}

async function loadUserState(fb, uid) {
  const snapshot = await fb.firestore().collection("userData").doc(uid).get();
  return snapshot.exists ? snapshot.data()?.data || {} : {};
}

// Salva no histórico a pergunta e o que foi efetivamente respondido —
// assim "cria uma tarefa pra isso" ou "sim" na mensagem seguinte têm
// contexto, mesmo quando a resposta veio de um fluxo determinístico.
async function saveConversationTurnFromContext() {
  const store = messageContext.getStore();
  const turn = store?.turn;
  if (!turn || store.turnSaved || !store.sentTexts?.length) return;
  store.turnSaved = true;
  try {
    await saveWhatsAppAssistantTurn(turn.fb, turn.uid, turn.history, turn.question, store.sentTexts.join("\n\n"));
  } catch (error) {
    console.warn("whatsapp_turn_save_failed", { error: error?.name || "error" });
  }
}

async function replyWithSmallTalk(fb, uid, phone, small, rawText) {
  const store = messageContext.getStore();
  if (small.kind === "help") {
    await sendWhatsAppMessage(phone, HELP_MESSAGE);
    return;
  }
  const state = await loadUserState(fb, uid);
  const now = brazilNow();
  await sendWhatsAppMessage(phone, buildSmallTalkReply(small, {
    name: store?.userName || "", state, now, channel: "whatsapp", seed: `${now.today}|${rawText}`,
  }));
}

// Conversa livre + ações: usado quando a mensagem não é um comando
// determinístico. Retorna false quando a IA está indisponível, para o
// webhook cair no classificador antigo (nada se perde).
// ── Arquivos em PDF enviados na conversa ─────────────────────────
// Sobe o PDF para a Meta e envia como documento. Retorna true se chegou.
async function deliverPdf(phone, buffer, filename, caption) {
  const mediaId = await uploadWhatsAppMedia(buffer, filename, "application/pdf");
  if (!mediaId) {
    await sendWhatsAppMessage(phone, "Não consegui gerar o arquivo agora 😕 Tenta de novo em instantes.");
    return false;
  }
  try {
    await sendWhatsAppDocument(phone, mediaId, filename, caption);
    return true;
  } catch (error) {
    console.error("whatsapp_pdf_delivery_failed", { code: error?.message || "unknown" });
    await sendWhatsAppMessage(phone, "Consegui gerar o PDF, mas não consegui enviá-lo pelo WhatsApp agora. Peça de novo em instantes.");
    return false;
  }
}

async function sendMonthlyPdfReport({ fb, uid, phone, month, year, categories, pdfReportsEnabled, summary = null }) {
  if (!pdfReportsEnabled) {
    await sendWhatsAppMessage(phone, "A geração de PDF não está disponível no seu plano. Posso mostrar o relatório completo aqui na conversa.");
    return false;
  }
  const report = summary || await buildMonthlyReport(fb, uid, month, year);
  if (!report.hasEntries) {
    await sendWhatsAppMessage(phone, `📊 Não encontrei nenhum lançamento em ${report.monthName} pra exportar.`);
    return false;
  }
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const pdfEntries = report.entries.map((f) => ({
    date: f.date,
    description: f.description || "",
    categoryLabel: categoryNameForWhatsApp(categories.find((c) => c.id === f.category)?.label, f.category || "Outros"),
    type: f.type === "receita" ? "receita" : "despesa",
    amount: Number(f.amount) || 0,
  }));
  const buffer = buildPdfReportBuffer({ monthLabel: report.monthName, isClosed: false, entries: pdfEntries });
  return deliverPdf(phone, buffer, `PulseNote-relatorio-${monthKey}.pdf`, `📄 Relatório de ${report.monthName}`);
}

function pdfFileName(title) {
  const slug = String(title || "documento").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "documento";
  return `PulseNote-${slug}.pdf`;
}

async function sendBrainFiles({ fb, uid, phone, files, categories, pdfReportsEnabled }) {
  for (const file of Array.isArray(files) ? files.slice(0, 1) : []) {
    if (file.kind === "finance_report") {
      await sendMonthlyPdfReport({ fb, uid, phone, month: file.month, year: file.year, categories, pdfReportsEnabled });
    } else if (file.kind === "document") {
      if (!pdfReportsEnabled) {
        await sendWhatsAppMessage(phone, `A geração de PDF não está disponível no seu plano, então segue o conteúdo aqui mesmo:\n\n*${file.title}*\n${file.content}`.slice(0, 4000));
        continue;
      }
      const buffer = buildTextPdfBuffer({ title: file.title, content: file.content });
      await deliverPdf(phone, buffer, pdfFileName(file.title), `📄 ${file.title}`);
    }
  }
}

async function handleBrainMessage({ fb, uid, phone, rawText, history, categories, lastFinanceEntry, fromAudio, pdfReportsEnabled = false }) {
  const store = messageContext.getStore();
  const workspace = currentWorkspace();
  const state = stateForWorkspace(await loadUserState(fb, uid), workspace);
  const quota = createAiQuota({ db: fb.firestore(), uid, actor: store?.userActor || {} });
  const brain = await timeStage("pulsinho_brain", store?.messageId, () => converse({
    state, message: rawText, history, name: store?.userName || "", channel: "whatsapp", categories,
    workspaceId: workspace.id, workspaceName: workspace.label,
    providerPreference: state.aiProviderPreference, fromAudio, lastFinanceEntry, allowSmallTalk: false,
    paymentMethodFor: () => inferPaymentMethod(rawText), quota,
  }));
  if (!brain.ok) {
    // Cota do dia esgotada: os caminhos sem IA continuam (comandos claros)
    // e a conversa livre recebe a explicação, não um "erro".
    if (brain.error === "ai_daily_limit" && store) store.aiLimit = brain.quota;
    return false;
  }
  const quotaNotice = aiQuotaNotice(brain.quota);

  const autos = brain.actions.filter((action) => action.risk === "auto");
  const confirms = brain.actions.filter((action) => action.risk === "confirm");

  // Um único gasto com categoria incerta: pergunta a categoria (fluxo já
  // conhecido) em vez de gravar num palpite.
  const single = brain.actions.length === 1 ? autos[0] : null;
  if (single?.type === "add_transaction" && single.lowConfidence && single.categoryAlternatives?.length) {
    const r = single.record;
    const options = [r.category, ...single.categoryAlternatives].slice(0, 4);
    await saveWhatsAppPendingClarification(fb, uid, {
      entry: { type: r.type, amount: r.amount, categoryId: r.category, description: r.description, date: r.date, ...(r.emoji ? { emoji: r.emoji } : {}) },
      options,
    });
    const list = options.map((id, i) => `${i + 1}) ${categories.find((c) => c.id === id)?.label || id}`).join("\n");
    await sendWhatsAppMessage(phone, `${brain.reply ? `${brain.reply}\n` : ""}Só me confirma a categoria de R$ ${formatWhatsAppAmount(r.amount)} · ${r.description}. Me diz o número:\n${list}`);
    return true;
  }

  let applied = [];
  if (autos.length) {
    // Espaço compartilhado: lançamentos vão para o documento do espaço;
    // tarefas, notas e agenda continuam no da pessoa.
    const toSpace = workspace.shared ? autos.filter(isFinanceAction) : [];
    const toUser = autos.filter((action) => !toSpace.includes(action));
    const applyAll = (list) => (s) => {
      const out = [];
      for (const action of list) {
        const outcome = applyActionToState(s, action, { today: userClock(s.timeZone).today });
        if (outcome.ok) out.push({ type: action.type, summary: action.summary, record: outcome.record || null });
      }
      return out.length ? out : undefined;
    };
    const fromSpace = toSpace.length ? await withFinanceData(fb, uid, applyAll(toSpace), "pulsinho_actions_space") : null;
    const fromUser = toUser.length ? await withUserData(fb, uid, applyAll(toUser), "pulsinho_actions") : null;
    applied = [...(Array.isArray(fromSpace) ? fromSpace : []), ...(Array.isArray(fromUser) ? fromUser : [])];
  }
  if (confirms.length) {
    await savePendingAssistantAction(fb, uid, { version: 2, actions: confirms.map(serializeAction), summary: confirms.map((a) => a.summary).join("\n") });
  }

  const missed = autos.length - applied.length;
  const parts = [brain.reply];
  if (applied.length) parts.push(applied.map((item) => item.summary).join("\n"));
  if (missed > 0) parts.push("⚠️ Uma das ações não pôde ser aplicada porque o item já não existe mais.");
  if (quotaNotice) parts.push(quotaNotice);
  const text = parts.filter(Boolean).join("\n\n");

  // Uma tarefa (ou série de lembretes) criada agora: pergunta a prioridade
  // (ou a repetida) — mesmo que a mensagem tenha trazido outras ações.
  const createdTasks = applied.filter((item) => item.type === "add_task");
  const createdTask = !confirms.length && createdTasks.length === 1 ? createdTasks[0].record : null;
  if (createdTask) {
    const asked = await followUpCreatedTask(fb, uid, phone, createdTask, rawText, text);
    if (asked) {
      if (brain.files?.length) await sendBrainFiles({ fb, uid, phone, files: brain.files, categories, pdfReportsEnabled });
      return true;
    }
  }

  if (confirms.length) {
    const body = `${text ? `${text}\n\n` : ""}🔐 *Confirma?*\n${confirms.map((a) => a.summary).join("\n")}`;
    await sendWhatsAppButtons(phone, body, [
      { id: "pa:yes", title: "Sim, confirmar" },
      { id: "pa:no", title: "Cancelar" },
    ], "Nada muda sem a sua confirmação.");
  } else if (applied.length === 1 && applied[0].type === "add_transaction" && /^wa_/.test(applied[0].record?.id || "")) {
    await sendWhatsAppButtons(phone, text, [
      { id: `fin:edit:${applied[0].record.id}`, title: "Editar" },
      { id: `fin:delete:${applied[0].record.id}`, title: "Excluir" },
    ], "Use os botões para corrigir ou excluir.");
  } else {
    await sendWhatsAppMessage(phone, text || "Pode deixar!");
  }
  if (brain.files?.length) {
    await sendBrainFiles({ fb, uid, phone, files: brain.files, categories, pdfReportsEnabled });
  }
  return true;
}

async function handlePulsinhoConfirmation(fb, uid, phone, decision, pending, { fromAudio = false } = {}) {
  if (decision === "no") {
    await clearPendingAssistantAction(fb, uid);
    await sendWhatsAppMessage(phone, "Tudo bem, cancelei. Nada foi alterado 👍");
    return;
  }
  const hasDeletion = Array.isArray(pending?.actions) && pending.actions.some((a) => String(a.type).startsWith("delete_"));
  if (fromAudio && hasDeletion) {
    await sendWhatsAppMessage(phone, "Por segurança, confirme exclusões tocando no botão ou digitando *sim*. Não apaguei nada a partir do áudio.");
    return;
  }
  if (pending?.version === 2) {
    const applied = await applyPendingAssistantActions(fb, uid, pending);
    if (!applied) {
      await clearPendingAssistantAction(fb, uid);
      await sendWhatsAppMessage(phone, "Essa confirmação expirou. Me peça de novo; nada foi alterado.");
    } else if (!applied.done.length) {
      await sendWhatsAppMessage(phone, "Não encontrei mais esses itens. Talvez já tenham sido alterados no app. Nada foi alterado.");
    } else {
      await sendWhatsAppMessage(phone, `✅ Pronto!\n${applied.done.map(confirmedActionLine).join("\n")}`);
    }
    return;
  }
  const applied = await applyPendingAssistantAction(fb, uid, pending);
  if (applied) await sendWhatsAppMessage(phone, `✅ Pronto. Confirmei e salvei: ${applied.title}.`);
  else {
    await clearPendingAssistantAction(fb, uid);
    await sendWhatsAppMessage(phone, "Essa confirmação expirou ou estava incompleta. Peça a ação novamente; nada foi alterado.");
  }
}

// "modo casal", "modo pessoal", "qual modo?": mostra ou troca o modo usado
// pelo WhatsApp (o mesmo seletor de Finanças do app).
async function handleWorkspaceCommand(fb, uid, phone, command) {
  const current = currentWorkspace();
  if (command.kind === "show") {
    await sendWhatsAppMessage(phone, `📂 Agora estou lançando e consultando em *${current.label}*.\nPara trocar, mande *modo pessoal*, *modo casal*, *modo família* ou *modo empresa*. É o mesmo modo que você escolhe em Finanças no app.`);
    return;
  }
  let spaces = [];
  try {
    spaces = await listMemberSpaces(fb.firestore(), uid);
  } catch (error) {
    console.warn("whatsapp_spaces_list_failed", { code: error?.code || error?.name || "error" });
  }
  const chosen = chooseWorkspaceForTarget(command.target, spaces);
  await withUserData(fb, uid, (state) => {
    state.preferredWorkspace = chosen.id;
    return chosen.id;
  }, "set_workspace");
  const emoji = { personal: "👤", couple: "💑", family: "🏠", business: "💼" }[command.target] || "📂";
  await sendWhatsAppMessage(phone, `${emoji} Pronto! Agora o que você lançar por aqui vai para *${chosen.label}*, e as perguntas de gastos e saldo também olham esse espaço.\nPara voltar: *modo pessoal*.`);
}

// Apelido: "me chama de Sam", "me chama pelo nome", "qual meu apelido?" e a
// resposta à pergunta feita logo depois de vincular. Vale para o WhatsApp,
// o Pulsinho do app e a saudação do Início (userData.data.nickname).
const NICKNAME_QUESTION_TTL_MS = 24 * 60 * 60 * 1000;
function accountFirstName() {
  return firstName(messageContext.getStore()?.accountName || "");
}
async function handleNicknameAnswer(fb, uid, phone, answer) {
  const first = accountFirstName();
  const byName = first ? `de *${first}*` : "pelo seu nome";
  if (answer.kind === "set") {
    const saved = await withUserData(fb, uid, (state) => {
      state.nickname = answer.nickname;
      const alts = Array.isArray(answer.alts) ? answer.alts.filter(Boolean) : [];
      if (alts.length) state.nicknameAlts = alts;
      else delete state.nicknameAlts;
      delete state.whatsappPendingNickname;
      // Primeira vez escolhendo apelido e ainda sem jeito definido: já
      // oferece os níveis de intimidade em seguida.
      return { nickname: answer.nickname, alts, offerTone: !state.pulsinhoTone };
    }, "set_nickname");
    const also = saved.alts.length ? ` (e às vezes de ${saved.alts.map((a) => `*${a}*`).join(" ou ")})` : "";
    await sendWhatsAppMessage(phone, `Combinado, *${saved.nickname}*! 💜 Vou te chamar assim${also} daqui pra frente, aqui e no app.\nPara trocar, mande *me chama de* + apelido. Para voltar ao seu nome, *me chama pelo nome*.`);
    if (saved.offerTone) await sendToneMenu(phone, "amigavel");
    return;
  }
  if (answer.kind === "ask") {
    await withUserData(fb, uid, (state) => {
      state.whatsappPendingNickname = { createdAt: new Date().toISOString() };
      return true;
    }, "ask_nickname");
    await sendWhatsAppMessage(phone, "Claro! Como você quer que eu te chame? Responda só com o apelido 😊");
    return;
  }
  if (answer.kind === "show") {
    const data = (await fb.firestore().collection("userData").doc(uid).get()).data()?.data || {};
    const nick = cleanNickname(data.nickname);
    const alts = nicknameAlts(data);
    await sendWhatsAppMessage(phone, nick
      ? `Eu te chamo de *${nick}*${alts.length ? ` (e às vezes de ${alts.map((a) => `*${a}*`).join(" ou ")})` : ""} 😊 Para trocar, mande *me chama de* + apelido. Para voltar ao seu nome, *me chama pelo nome*.`
      : `Ainda não tenho um apelido seu, então te chamo ${byName}. Se quiser um, mande *me chama de* + apelido.`);
    return;
  }
  // "clear" (me chama pelo nome) e "decline" (não quero apelido)
  await withUserData(fb, uid, (state) => {
    delete state.nickname;
    delete state.nicknameAlts;
    delete state.whatsappPendingNickname;
    return true;
  }, `nickname_${answer.kind}`);
  await sendWhatsAppMessage(phone, answer.kind === "clear"
    ? `Tudo bem! Volto a te chamar ${byName} 😊`
    : `Fechado, sigo te chamando ${byName} 😊 Se um dia quiser um apelido, é só mandar *me chama de* + apelido.`);
}
async function clearPendingNickname(fb, uid) {
  await withUserData(fb, uid, (state) => {
    if (!state.whatsappPendingNickname) return undefined;
    delete state.whatsappPendingNickname;
    return true;
  });
}

// Jeito do Pulsinho (nível de intimidade): "modo carinhoso", "fala mais
// formal", "intimidade" (lista de opções) e o toque numa opção da lista.
// Vale aqui e no app (userData.data.pulsinhoTone).
async function sendToneMenu(phone, current) {
  const rows = TONE_ORDER.map((id) => ({ id: `tone:${id}`, title: `${TONES[id].emoji} ${TONES[id].label}`, description: TONES[id].summary }));
  const fallback = `${toneMenuText(current)}\n\nResponda, por exemplo, *modo carinhoso*.`;
  await sendWhatsAppList(phone, toneMenuText(current), "Escolher jeito", "Jeito do Pulsinho", rows, fallback);
}
async function handleToneCommand(fb, uid, phone, command) {
  if (command.kind === "set") {
    await withUserData(fb, uid, (state) => {
      state.pulsinhoTone = command.tone;
      return true;
    }, "set_pulsinho_tone");
    const store = messageContext.getStore();
    if (store) store.pulsinhoTone = command.tone;
    const n = firstName(store?.userName || "");
    const t = TONES[command.tone];
    await sendWhatsAppMessage(phone, `${t.confirm(n)}\n\n${EXAMPLE_INTRO}\n_${t.example(n)}_\n\nPara mudar quando quiser, mande *intimidade*.`);
    return;
  }
  const current = messageContext.getStore()?.pulsinhoTone || toneOf(await loadUserState(fb, uid));
  await sendToneMenu(phone, current);
}

const { OFFICIAL_APP_URL } = require("./_lib/billing");
const PRIVACY_URL = `${String(process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || OFFICIAL_APP_URL).trim().replace(/\/$/, "")}/privacy`;

const HELP_MESSAGE = `🤖 *O que eu faço por aqui*
Pode falar comigo do seu jeito, como numa conversa normal, não precisa decorar comando. Dá até pra pedir várias coisas numa frase só.

💬 *Conversa*
"bom dia pulsinho", tirar dúvidas, pedir ideias, ajuda pra escrever uma mensagem…
"me chama de Sam" → passo a te chamar pelo apelido (aqui e no app); "me chama de Sam ou Samuca" → alterno entre os dois
"intimidade" → escolhe meu jeito de falar: profissional, amigável, parceiro ou carinhoso

💸 *Finanças*
"gastei 45 no mercado" · "recebi 200 de freela"
"gastei 30 no uber e 25 na padaria" → registro os dois
"errei, foi 60" → corrijo o lançamento
"quanto gastei com uber esse mês?" · "como estão minhas finanças?"
"posso comprar um tênis de 300?" → simulo com suas contas previstas
"modo casal" · "modo família" · "modo empresa" · "modo pessoal" → escolho onde lanço (o mesmo modo do app)
"manda o PDF do mês passado" → relatório em arquivo
📷 foto de cupom, comprovante ou boleto → leio o valor

📋 *Tarefas e lembretes*
"me lembra de pagar a luz segunda às 9h"
"minhas tarefas de hoje" · "já mandei a proposta" (concluo pra você)

📅 *Agenda*
"marca dentista quinta às 14h" · "o que tenho essa semana?"

🌱 *Hábitos*
"hábitos" → mostro o dia e você marca pela lista
"fiz academia" · "bebi 500 ml" · "li ontem" → marco na hora
Lembrete tocou? Responda "feito", a quantidade ("350 ml") ou "pular"
"pula a academia hoje" → o dia não conta como falta
"cria o hábito meditar seg, qua e sex às 7h" · "me lembra de beber água às 10, 14 e 18"
"põe o ícone 📚 na leitura" · "deixa a academia azul" → escolho o ícone e a cor
"minha meta de água agora é 10 copos" · "academia agora 4x por semana" → mudo a meta
"quais ícones tem?" → mostro as opções

📝 *Notas*
"anota: ideia do app de receitas" → salvo exatamente como você escreveu
"qual a senha do wifi que anotei?" → respondo com base nas suas notas
📷 foto com legenda "nota" → transcrevo e salvo com sua confirmação

☑️ *Checklists*
"lista de mercado: 2 leite, pão e café" → crio a lista com quantidades
"põe ovos na lista do mercado" · "peguei o leite e o pão" (marco) · "desmarca o pão"
"o que falta na lista do mercado?" · "limpa o carrinho" (tiro os marcados, com sua confirmação)

📄 *PDF na hora*
"transforma minha nota da viagem em PDF" · "faz um PDF com essa lista" → te mando o arquivo aqui
(imagens e planilhas eu ainda não gero, te mostro em texto ou em PDF)

🌐 *Internet*
"quais as notícias de hoje?" · "quanto tá o dólar?" → pesquiso e cito as fontes

🎙️ Também entendo *áudio*: é só falar.

🔐 Exclusões sempre pedem sua confirmação (e nunca por áudio). Tudo fica sincronizado com o app.
✨ "sugestões" → mostra o que dá para resolver agora (tarefas atrasadas, notas, assinaturas).`;

const GOAL_RETIRED_MESSAGE = "As metas com etapas saíram do PulseNote 🙂\n• Meta de dinheiro (juntar pra viagem, reserva): crie em *Finanças → Controle → Metas financeiras*.\n• Algo que você quer repetir (ler, treinar, beber água): vira um hábito. Mande, por exemplo, \"cria o hábito ler 10 minutos\".";

// Boas-vindas depois de vincular, em três partes curtas:
// (1) confirmação + exemplos prontos para copiar; (2) modo em uso, ajuda e
// privacidade; (3) a pergunta do apelido (com botão "Pode ser pelo nome").
// Se a pessoa já tem apelido (revinculou o número), ele é usado e a
// pergunta não é feita de novo. A lista completa fica a um "ajuda".
function buildWelcomeMessages(name, { workspaceLabel = "Pessoal", nickname = "" } = {}) {
  const first = firstName(name);
  const nick = cleanNickname(nickname);
  const who = nick || first;
  const hello = who ? `Oi, ${who}! 💜` : "Oi! 💜";
  const messages = [
    `${hello} *Seu WhatsApp está conectado ao PulseNote* ✅

Eu sou o *Pulsinho*, seu assistente. O que você me mandar aqui entra direto no app, e o que está no app eu também enxergo.

*Teste agora* (é só copiar e enviar):
💸 gastei 32 no almoço
⏰ me lembra de pagar o aluguel dia 5 às 9h
✅ tarefa: enviar o relatório sexta
📅 o que tenho amanhã?
☑️ lista de mercado: 2 leite, pão e café
🌱 cria o hábito beber 8 copos de água por dia
💬 como estão minhas finanças?

🎙️ Pode mandar *áudio* e 📷 *foto* de comprovante ou boleto que eu leio e registro.`,
    `📂 Estou lançando em *${workspaceLabel}*, o mesmo modo escolhido em Finanças no app. Para trocar, mande *modo pessoal*, *modo casal*, *modo família* ou *modo empresa*.

🌱 *Hábitos:* é só me contar (*fiz academia*, *bebi 500 ml*) que eu marco, ou mande *hábitos* e marque pela lista. Quando o lembrete tocar, responda *feito*. Também escolho o ícone e a meta: *põe o ícone 📚 na leitura*, *minha meta de água agora é 10 copos*.

📋 *ajuda* mostra tudo o que eu faço · *saldo* mostra como está o mês.
🔐 Nada é apagado sem a sua confirmação. Como cuido dos seus dados: ${PRIVACY_URL}`,
  ];
  const nicknameQuestion = nick ? "" : `Última coisa: como você prefere que eu te chame? 😊
Pode ser um apelido (é só responder, por exemplo, *Sam*)${first ? ` ou toque em *Pode ser pelo nome* para eu seguir te chamando de ${first}` : ""}.
Dá para trocar quando quiser com *me chama de* + apelido.`;
  return { messages, nicknameQuestion };
}

async function handleAutopilotText(fb, uid, phone, rawText) {
  const command = normalizeCommand(rawText).replace(/[.!?]+$/g, "").trim();
  const match = command.match(/^(?:autopilot|sugestoes|sugestao)(?:\s+([a-f0-9]{10})(?:\s+(\d))?)?$/);
  if (!match) return false;
  try {
    await checkAutopilotAccess(fb.firestore(), uid);
    const suggestions = await listAutopilotSuggestions(fb.firestore(), uid);
    if (!match[1]) {
      const top = suggestions.slice(0, 3);
      await sendWhatsAppMessage(phone, `${formatSuggestionsForWhatsApp(top)}${top.length ? "\n\nResponda *autopilot CÓDIGO* para ver as ações de uma sugestão." : ""}`);
      return true;
    }
    const suggestion = findSuggestion(suggestions, match[1]);
    if (!suggestion) {
      await sendWhatsAppMessage(phone, "Essa sugestão não está mais disponível. Mande *autopilot* para ver as prioridades atuais.");
      return true;
    }
    if (!match[2]) {
      const choices = suggestion.actionOptions.map((option, index) => `${index + 1}. ${option.label}`).join("\n");
      await sendWhatsAppMessage(phone, `✨ *${suggestion.title}*\n${suggestion.reason}\n\n${choices}\n\nResponda *autopilot ${suggestion.code} 1* (ou outro número) para escolher. Vou pedir confirmação antes de alterar qualquer dado.`);
      return true;
    }
    const option = suggestion.actionOptions[Number(match[2]) - 1];
    if (!option) {
      await sendWhatsAppMessage(phone, `Escolha uma opção válida para *${suggestion.code}*. Mande *autopilot ${suggestion.code}* para ver a lista.`);
      return true;
    }
    await sendWhatsAppButtons(phone, `Confirma “${option.label}” para “${suggestion.title}”?`, [
      { id: `ap:confirm:${suggestion.code}:${option.action}`, title: "Confirmar" },
      { id: `ap:cancel:${suggestion.code}`, title: "Cancelar" },
    ], "Nada muda sem confirmar.");
    return true;
  } catch (error) {
    console.warn("autopilot_whatsapp_failed", { code: error?.code || error?.message || "unknown" });
    await sendWhatsAppMessage(phone, error?.status === 403 || error?.status === 503
      ? "As sugestões inteligentes não estão disponíveis no seu plano ou foram pausadas. Você pode continuar usando os demais comandos."
      : "Não consegui abrir as sugestões agora. Tente novamente em instantes.");
    return true;
  }
}

async function handleAutopilotButton(fb, uid, phone, replyId) {
  const cancel = replyId.match(/^ap:cancel:([a-f0-9]{10})$/);
  if (cancel) {
    await sendWhatsAppMessage(phone, "Tudo bem. Não alterei nada.");
    return true;
  }
  const confirm = replyId.match(/^ap:confirm:([a-f0-9]{10}):([a-z_]{3,48})$/);
  if (!confirm) return false;
  try {
    await checkAutopilotAccess(fb.firestore(), uid);
    const result = await executeAutopilotSuggestion(fb.firestore(), uid, {
      suggestionId: confirm[1], action: confirm[2], confirm: true,
    });
    await sendWhatsAppMessage(phone, `✅ ${result.result?.message || "Ação concluída."} Ela já aparece no PulseNote.${result.alreadyExecuted ? " (Essa confirmação já tinha sido aplicada.)" : ""}`);
  } catch (error) {
    console.warn("autopilot_whatsapp_action_failed", { code: error?.code || error?.message || "unknown" });
    await sendWhatsAppMessage(phone, error?.status === 409
      ? "Essa sugestão mudou ou já foi resolvida. Mande *autopilot* para atualizar a lista."
      : "Não consegui aplicar essa ação agora. Nenhuma alteração foi confirmada; tente novamente depois.");
  }
  return true;
}

async function handleFinanceButton(fb, uid, phone, replyId, categories) {
  const match = replyId.match(/^fin:(edit|delete|confirm_delete|cancel_delete):(wa_[a-zA-Z0-9-]{6,80})$/);
  if (!match) return false;
  const [, action, recordId] = match;
  if (action === "cancel_delete") {
    await sendWhatsAppMessage(phone, "Tudo bem. O lançamento continua salvo.");
    return true;
  }
  const record = await getWhatsAppEntryById(fb, uid, recordId);
  if (!record) {
    await sendWhatsAppMessage(phone, "Não encontrei esse lançamento na sua conta. Ele pode ter sido removido pelo aplicativo.");
    return true;
  }
  if (action === "edit") {
    await setPendingFinanceEdit(fb, uid, recordId);
    await sendWhatsAppMessage(phone, `✏️ O que deseja mudar em “${record.description}”? Responda *valor 10,90*, *descrição Nova descrição* ou *categoria Transporte*. Mande *cancelar edição* para sair.`);
    return true;
  }
  if (action === "delete") {
    await sendWhatsAppButtons(phone, `Excluir definitivamente “${record.description}” (R$ ${formatWhatsAppAmount(record.amount)})?`, [
      { id: `fin:confirm_delete:${recordId}`, title: "Sim, excluir" },
      { id: `fin:cancel_delete:${recordId}`, title: "Cancelar" },
    ]);
    return true;
  }
  const removed = await deleteWhatsAppEntryById(fb, uid, recordId);
  await sendWhatsAppMessage(phone, removed
    ? `🗑️ Excluí “${removed.description}” (R$ ${formatWhatsAppAmount(removed.amount)}). A alteração já aparece no app.`
    : "Esse lançamento já não está mais na sua conta.");
  return true;
}

async function handleMediaButton(fb, uid, phone, replyId, pending, categories, today) {
  const match = replyId.match(/^media:(save|task|sched|note|cancel):([a-f0-9]{10})$/);
  if (!match) return false;
  const [, action, token] = match;
  if (!pendingIsFresh(pending) || pending.token !== token) {
    await sendWhatsAppMessage(phone, "Essa foto expirou ou foi substituída. Envie o arquivo novamente para continuar.");
    return true;
  }
  if (action === "cancel") {
    await clearPendingMediaEntry(fb, uid);
    await sendWhatsAppMessage(phone, "Certo. Não salvei nada dessa imagem.");
    return true;
  }
  if (action === "note" && pending.note) {
    const note = await createNoteFromWhatsApp(fb, uid, pending.note, today, "[foto de anotação]");
    await clearPendingMediaEntry(fb, uid);
    await sendWhatsAppMessage(phone, `✅ 📝 Nota “${note.title}” salva. Confira a transcrição no aplicativo.`);
    return true;
  }
  if (action === "task" && pending.entry) {
    const title = `Pagar ${pending.entry.description} (R$ ${formatWhatsAppAmount(pending.entry.amount)})`;
    const task = await createTaskFromWhatsApp(fb, uid, {
      title, dueDate: pending.assessment?.dueDate || "", priority: "Media",
    }, today, "[boleto recebido por foto/PDF]");
    await clearPendingMediaEntry(fb, uid);
    await sendWhatsAppMessage(phone, `✅ Tarefa “${task.title}” criada${task.dueDate ? ` para ${formatDateBr(task.dueDate)}` : " sem vencimento legível: defina a data no Planner para receber lembrete"}. Não registrei o boleto como pago.`);
    return true;
  }
  if (action === "sched" && pending.entry && /^\d{4}-\d{2}-\d{2}$/.test(String(pending.assessment?.dueDate || ""))) {
    const item = await scheduleBillFromWhatsApp(fb, uid, pending.entry, pending.assessment.dueDate);
    await clearPendingMediaEntry(fb, uid);
    await sendWhatsAppMessage(phone, `🗓️ Conta agendada: *${item.description}* · R$ ${formatWhatsAppAmount(item.amount)} para ${formatDateBr(item.date, { includeYear: true })}.\nEla aparece em Finanças › Controle › Próximos 30 dias e entra na previsão do mês. Quando pagar, toque em *Paguei* nessa lista.`);
    return true;
  }
  if (action === "save" && pending.entry) {
    const record = await appendFinanceEntry(fb, uid, pending.entry, pending.rawMessage || "[foto/PDF confirmado]");
    await clearPendingMediaEntry(fb, uid);
    await sendWhatsAppButtons(phone, formatWhatsAppFinanceConfirmation(record, pending.entry, categories), [
      { id: `fin:edit:${record.id}`, title: "Editar" },
      { id: `fin:delete:${record.id}`, title: "Excluir" },
    ]);
    return true;
  }
  await sendWhatsAppMessage(phone, "Essa opção não corresponde ao arquivo recebido. Envie a foto novamente.");
  return true;
}

module.exports = async (req, res) => {
  rememberRequestOidc(req);
  // ── Verificação do webhook — a Meta chama isso 1x só, ao salvar a
  //    configuração no painel do WhatsApp Business. Não é assinado
  //    (não tem corpo), então não passa pela verificação de HMAC abaixo.
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
      return res.status(200).send(challenge);
    }
    return res.status(403).end();
  }

  if (req.method !== "POST") return res.status(405).end();

  // ── Verificação de assinatura (ver comentário no topo do arquivo) ──
  const rawBody = await readRawBody(req);
  const signature = req.headers["x-hub-signature-256"];
  if (!verifyMetaSignature(rawBody, signature, process.env.WHATSAPP_APP_SECRET)) {
    console.error("Webhook do WhatsApp: assinatura ausente/inválida (ou WHATSAPP_APP_SECRET não configurado); recusando.");
    return res.status(401).end();
  }

  let body;
  try {
    body = rawBody.length ? JSON.parse(rawBody.toString("utf8")) : {};
  } catch (err) {
    console.error("Webhook do WhatsApp: corpo não é JSON válido.");
    return res.status(400).end();
  }

  let claimedMessageId = null;
  let fbForMessage = null;
  const inboundStartedAt = Date.now();
  const respondOk = async () => {
    await saveConversationTurnFromContext();
    if (claimedMessageId) await markMessageProcessed(fbForMessage, claimedMessageId);
    logStage("total", inboundStartedAt, claimedMessageId);
    return res.status(200).end();
  };
  try {
    const message = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!message) {
      const statuses = body?.entry?.[0]?.changes?.[0]?.value?.statuses;
      if (Array.isArray(statuses) && statuses.length) {
        const fb = getFirebaseAdmin();
        await recordMetaDeliveryStatuses(fb, statuses);
        const failed = statuses.find((s) => s.status === "failed");
        if (failed) console.error("Entrega de mensagem falhou:", normalizeMetaDeliveryStatus(failed)?.providerError || "meta_delivery_failed");
      }
      return respondOk();
    }

    const fromPhone = message.from; // formato E.164 sem "+", ex: "5511999999999"
    const fb = getFirebaseAdmin();
    fbForMessage = fb;

    const claim = await timeStage("dedup_claim", message.id, () => claimMessageOnce(fb, message.id));
    if (claim === "processed") {
      return respondOk();
    }
    if (claim === "busy") return res.status(503).end();
    claimedMessageId = message.id;
    messageContext.enterWith({ messageId: message.id });

    const runtimeConfig = await timeStage("runtime_config", message.id, () => getRuntimeConfig(fb.firestore()));
    try {
      assertFeatureEnabled(runtimeConfig, "whatsapp");
    } catch (error) {
      await sendWhatsAppMessage(fromPhone, error.code === "maintenance"
        ? runtimeConfig.maintenance.message
        : "O atendimento pelo WhatsApp está temporariamente indisponível. Você pode continuar usando o PulseNote pelo aplicativo.");
      return respondOk();
    }

    // "vincular 123456" precisa ser tratado ANTES de checar se o número já
    // é conhecido — é justamente para números novos, ainda sem vínculo,
    // que esse comando existe.
    if (message.type === "text" && /^vincular\s+\d{4,8}$/i.test(message.text.body.trim())) {
      await handleLinkCommand(fb, fromPhone, message.text.body);
      return respondOk();
    }

    const uid = await timeStage("find_user", message.id, () => findUidForPhone(fb, fromPhone));

    if (!uid) {
      await sendWhatsAppMessage(
        fromPhone,
        "Ainda não reconheço esse número 👋 Abra o PulseNote e vincule seu WhatsApp em Configurações para eu começar a lançar por aqui."
      );
      return respondOk();
    }

    // Reaproveita a configuração já carregada e lê o plano uma só vez.
    // Antes, cada mensagem repetia configuração + plano para WhatsApp e IA.
    const entitlement = await timeStage("user_entitlements", message.id, () => getUserEntitlements(fb.firestore(), uid));
    const canUse = (feature) => runtimeConfig.features[feature] === true && (entitlement.status === "unassigned"
      || (entitlement.status === "active" && entitlement.features[feature] === true));
    if (!canUse("whatsapp")) {
      await sendWhatsAppMessage(fromPhone, "O WhatsApp não está disponível no seu plano ou está pausado. Confira seu plano no PulseNote.");
      return respondOk();
    }
    // Conta a mensagem como acesso pelo canal WhatsApp (só metadados, nunca o texto).
    await recordUsage(fb, { uid, kind: "message", channel: "whatsapp" })
      .catch((error) => console.error("Falha ao registrar acesso pelo WhatsApp:", error?.message || error));
    const aiEnabled = canUse("aiParsing");
    const mediaRecognitionEnabled = canUse("mediaRecognition");
    const pdfReportsEnabled = canUse("pdfReports");

    const { categories, lastFinanceEntry, pendingClarification, pendingFinanceEdit, pendingMediaEntry, pendingDelete, pendingAssistantAction, pendingTaskPriority, pendingTaskTwin, pendingNickname } =
      await timeStage("load_user_context", message.id, () => getUserCategoriesAndContext(fb, uid));
    const today = getTodayInBrazil();

    // Voz usa o mesmo roteador de intenções do texto. Assim tarefas, notas,
    // hábitos e compromissos ditados não ficam presos ao caminho de finanças.
    if (message.type === "audio") {
      if (!aiEnabled || !mediaRecognitionEnabled) {
        await sendWhatsAppMessage(fromPhone, "A leitura de áudio está pausada no seu plano. Envie seu comando em texto por enquanto.");
        return respondOk();
      }
      const media = await timeStage("audio_download", message.id, () => downloadWhatsAppMedia(message.audio?.id));
      if (!media) {
        await sendWhatsAppMessage(fromPhone, "Não consegui baixar esse áudio 😕 Tente enviar novamente.");
        return respondOk();
      }
      const transcription = await timeStage("audio_transcribe", message.id, () => transcribeAudio({ audioBase64: media.base64, mimeType: media.mimeType }));
      if (!transcription.ok) {
        // Fala que não deu para entender ≠ falha nossa: só a primeira pede
        // para gravar melhor.
        const failed = transcription.error !== "audio_not_understood";
        await sendWhatsAppMessage(fromPhone, phrase(failed ? "audioFailed" : "audioUnclear", voiceFromContext()));
        return respondOk();
      }
      message.type = "text";
      message.text = { body: transcription.transcript };
      message.wasAudio = true;
    }

    if (claim === "claimed_retry") {
      const priorEntry = await getAppliedOperation(fb, uid, message.id, "append_finance");
      if (priorEntry) {
        await sendWhatsAppButtons(fromPhone, formatWhatsAppFinanceConfirmation(priorEntry, priorEntry, categories), [
          { id: `fin:edit:${priorEntry.id}`, title: "Editar" }, { id: `fin:delete:${priorEntry.id}`, title: "Excluir" },
        ], "Use os botões para corrigir ou excluir.");
        return respondOk();
      }
    }

    if (message.type === "interactive" || message.type === "button") {
      const replyId = message.interactive?.button_reply?.id || message.interactive?.list_reply?.id || message.button?.payload || "";
      if (replyId === "pa:yes" || replyId === "pa:no") {
        if (pendingAssistantAction && pendingIsFresh(pendingAssistantAction)) {
          await handlePulsinhoConfirmation(fb, uid, fromPhone, replyId === "pa:yes" ? "yes" : "no", pendingAssistantAction);
        } else {
          await sendWhatsAppMessage(fromPhone, "Essa confirmação já expirou ou foi usada. Me peça de novo se ainda precisar; nada foi alterado.");
        }
        return respondOk();
      }
      if (replyId === "nick:keep") {
        await handleNicknameAnswer(fb, uid, fromPhone, { kind: "decline" });
        return respondOk();
      }
      if (replyId.startsWith("tone:") && TONES[replyId.slice(5)]) {
        await handleToneCommand(fb, uid, fromPhone, { kind: "set", tone: replyId.slice(5) });
        return respondOk();
      }
      if (await handleTaskPriorityButton(fb, uid, fromPhone, replyId)) return respondOk();
      if (await handleAutopilotButton(fb, uid, fromPhone, replyId)) return respondOk();
      if (await handleFinanceButton(fb, uid, fromPhone, replyId, categories)) return respondOk();
      if (await handleMediaButton(fb, uid, fromPhone, replyId, pendingMediaEntry, categories, today)) return respondOk();
      if (await handleHabitButton(fb, uid, fromPhone, replyId)) return respondOk();
      await sendWhatsAppMessage(fromPhone, "Não reconheci esse botão. Mande *ajuda* para ver o que posso fazer.");
      return respondOk();
    }

    if (message.type === "text") {
      let rawText = message.text.body;
      let norm = normalizeCommand(rawText);
      const referenceCommand = parseFinanceReferenceCommand(norm);

      if (pendingAssistantAction && pendingIsFresh(pendingAssistantAction)) {
        const decision = confirmationReply(norm);
        if (decision) {
          await handlePulsinhoConfirmation(fb, uid, fromPhone, decision, pendingAssistantAction, { fromAudio: message.wasAudio });
          return respondOk();
        }
      }

      // Apelido: comando a qualquer hora ou resposta à pergunta das boas-vindas.
      const nicknameCommand = parseNicknameCommand(rawText);
      if (nicknameCommand) {
        await handleNicknameAnswer(fb, uid, fromPhone, nicknameCommand);
        return respondOk();
      }
      // "modo carinhoso", "fala mais formal", "intimidade" — jeito do Pulsinho.
      const toneCommand = parseToneCommand(rawText);
      if (toneCommand) {
        await handleToneCommand(fb, uid, fromPhone, toneCommand);
        return respondOk();
      }
      if (pendingNickname && pendingIsFresh(pendingNickname, NICKNAME_QUESTION_TTL_MS)) {
        const answer = parseNicknameReply(rawText, accountFirstName());
        if (answer) {
          await handleNicknameAnswer(fb, uid, fromPhone, answer);
          return respondOk();
        }
        // Mandou outra coisa (um gasto, uma tarefa): segue o fluxo e não
        // pergunta de novo.
        await clearPendingNickname(fb, uid);
      } else if (pendingNickname) {
        await clearPendingNickname(fb, uid);
      }

      // "modo casal" / "qual modo?" — troca ou mostra o modo financeiro.
      const workspaceCommand = parseWorkspaceCommand(rawText);
      if (workspaceCommand) {
        await handleWorkspaceCommand(fb, uid, fromPhone, workspaceCommand);
        return respondOk();
      }

      // Resposta digitada à pergunta da prioridade ("alta", "urgente"…).
      if (pendingTaskPriority?.taskId && pendingIsFresh(pendingTaskPriority)) {
        const priority = parsePriorityReply(rawText);
        if (priority) {
          await setTaskPriorityFromWhatsApp(fb, uid, fromPhone, pendingTaskPriority.taskId, priority);
          return respondOk();
        }
      }
      // "manter as duas" / "excluir a outra" digitado (excluir só por texto,
      // nunca por áudio).
      if (pendingTaskTwin?.taskId && pendingIsFresh(pendingTaskTwin)) {
        const keep = /^(?:1|manter(?: as duas| ambas)?|mantem(?: as duas)?|as duas|deixa as duas)$/.test(norm);
        const drop = /^(?:2|excluir(?: a outra)?|exclui(?: a outra)?|apaga(?:r)?(?: a outra)?|remove(?:r)?(?: a outra)?)$/.test(norm);
        if (keep || drop) {
          if (drop && message.wasAudio) {
            await sendWhatsAppMessage(fromPhone, "Por segurança, toque em *Excluir a outra* ou digite *excluir*. Não apaguei nada a partir do áudio.");
            return respondOk();
          }
          await resolveTaskTwinFromWhatsApp(fb, uid, fromPhone, drop ? "delete" : "keep", pendingTaskTwin.taskId, pendingTaskTwin.twinId);
          return respondOk();
        }
      }

      if (pendingDelete) {
        const singleChoice = Array.isArray(pendingDelete.choices) && pendingDelete.choices.length === 1;
        const decision = singleChoice ? confirmationReply(norm) : null;
        if (decision === "no" || /^cancelar(?: exclusao)?$/.test(norm)) {
          await clearPendingDelete(fb, uid);
          await sendWhatsAppMessage(fromPhone, "Exclusão cancelada. Não apaguei nada.");
          return respondOk();
        }
        const choice = decision === "yes" ? [norm, "1"] : norm.match(/^(?:opcao\s*)?(\d{1,2})$/);
        if (choice) {
          if (message.wasAudio) {
            await sendWhatsAppMessage(fromPhone, "Por segurança, digite o número da opção para excluir. Não apaguei nada a partir do áudio.");
            return respondOk();
          }
          if (!pendingIsFresh(pendingDelete)) {
            await clearPendingDelete(fb, uid);
            await sendWhatsAppMessage(fromPhone, "Essa escolha expirou. Envie o comando de exclusão novamente.");
            return respondOk();
          }
          const selected = await selectPendingDelete(fb, uid, Number(choice[1]));
          if (selected?.status === "deleted") {
            const noun = selected.kind === "task" ? "tarefa" : "nota";
            await sendWhatsAppMessage(fromPhone, `🗑️ Apaguei a ${noun} "${selected.item.title}".`);
          } else if (selected?.status === "invalid") {
            await sendWhatsAppMessage(fromPhone, `Escolha um número de 1 a ${pendingDelete.choices.length} ou mande *cancelar*. Não apaguei nada.`);
          } else {
            await sendWhatsAppMessage(fromPhone, "Essa escolha expirou ou o item já foi removido no app. Não apaguei nada.");
          }
          return respondOk();
        }
        await clearPendingDelete(fb, uid);
      }

      if (message.wasAudio && (isDeleteCommand(norm) || ["delete", "confirm_delete"].includes(referenceCommand?.action))) {
        await sendWhatsAppMessage(fromPhone, "Por segurança, digite o comando para excluir um lançamento. Não apaguei nada a partir do áudio.");
        return respondOk();
      }

      if (referenceCommand) {
        const recordId = await findWhatsAppEntryIdByReference(fb, uid, referenceCommand.reference);
        if (!recordId) {
          await sendWhatsAppMessage(fromPhone, "Não encontrei uma referência única para esse lançamento. Confira o ID na confirmação ou use os botões da mensagem original.");
        } else {
          await handleFinanceButton(fb, uid, fromPhone, `fin:${referenceCommand.action}:${recordId}`, categories);
        }
        return respondOk();
      }

      if (await handleAutopilotText(fb, uid, fromPhone, rawText)) return respondOk();

      if (pendingFinanceEdit && pendingIsFresh(pendingFinanceEdit)) {
        if (/^cancelar (?:edicao|edição)$/.test(norm)) {
          await clearPendingFinanceEdit(fb, uid);
          await sendWhatsAppMessage(fromPhone, "Edição cancelada. O lançamento continua como estava.");
          return respondOk();
        }
        const patch = parseFinanceEditReply(rawText, categories);
        if (patch) {
          const updated = await editWhatsAppEntryById(fb, uid, pendingFinanceEdit.recordId, patch);
          if (updated) {
            await sendWhatsAppButtons(fromPhone, formatWhatsAppFinanceConfirmation(updated, updated, categories, { kind: "edited" }), [
              { id: `fin:edit:${updated.id}`, title: "Editar" },
              { id: `fin:delete:${updated.id}`, title: "Excluir" },
            ]);
          } else {
            await clearPendingFinanceEdit(fb, uid);
            await sendWhatsAppMessage(fromPhone, "Não encontrei esse lançamento para editar. Ele pode ter sido removido no app.");
          }
          return respondOk();
        }
      }

      // Resposta a uma pergunta de "qual categoria" feita há pouco —
      // resolve isso ANTES de tratar a mensagem como um comando novo.
      // Se já expirou ou não bateu com nenhuma opção oferecida, limpa
      // a pendência em silêncio e segue o fluxo normal (não trava a
      // pessoa numa pergunta velha que ela pode nem lembrar mais).
      if (pendingClarification && pendingClarification.createdAt) {
        const ageMs = Date.now() - new Date(pendingClarification.createdAt).getTime();
        if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= CLARIFICATION_WINDOW_MS) {
          const matchedId = matchClarificationReply(rawText, pendingClarification.options, categories);
          if (matchedId) {
            await clearWhatsAppPendingClarification(fb, uid);
            await finishParsedResult({
              fb, uid, fromPhone, categories,
              result: { ok: true, intent: "expense", entry: { ...pendingClarification.entry, categoryId: matchedId, categoryLocked: true } },
              failureMsg: "",
              rawMessage: rawText,
            });
            return respondOk();
          }
        }
        await clearWhatsAppPendingClarification(fb, uid);
      }

      // Conversa: histórico recente, bate-papo instantâneo e saudação
      // junto com um pedido ("bom dia pulsinho, gastei 30 no almoço").
      const history = await timeStage("assistant_history", message.id, () => loadWhatsAppAssistantHistory(fb, uid));
      const turnStore = messageContext.getStore();
      if (turnStore) turnStore.turn = { fb, uid, history, question: rawText };
      const small = detectSmallTalk(rawText, { history });
      if (small && small.kind !== "prefix") {
        await replyWithSmallTalk(fb, uid, fromPhone, small, rawText);
        return respondOk();
      }
      if (small?.kind === "prefix") {
        if (turnStore) turnStore.greetingPrefix = greetingLine(small.greeting, firstName(turnStore.userName), `${today}|${rawText}`, turnStore.pulsinhoTone);
        rawText = small.rest;
        norm = normalizeCommand(rawText);
      }

      const financeDelete = financeDeletionTarget(norm);
      if (financeDelete) {
        if (financeDelete.underspecified) {
          await sendWhatsAppMessage(fromPhone, "O que deseja excluir? Diga *apagar último gasto*, *apagar última receita* ou toque em *Excluir* na confirmação do lançamento. Não apaguei nada.");
          return respondOk();
        }
        const entry = await findLastWhatsAppEntry(fb, uid, financeDelete);
        if (!entry) {
          await sendWhatsAppMessage(fromPhone, "Não achei um lançamento correspondente feito por aqui. Não apaguei nada.");
        } else {
          const verb = entry.type === "receita" ? "a receita" : "o gasto";
          await sendWhatsAppButtons(fromPhone, `Excluir ${verb} de R$ ${formatWhatsAppAmount(entry.amount)} · ${entry.description || "sem descrição"} (${formatDateBr(entry.date)})?`, [
            { id: `fin:confirm_delete:${entry.id}`, title: "Sim, excluir" },
            { id: `fin:cancel_delete:${entry.id}`, title: "Cancelar" },
          ], "Nada muda sem a sua confirmação.");
        }
        return respondOk();
      }

      // Hábitos: "hábitos", "feito" (resposta ao lembrete), "pula a
      // academia hoje", "fiz academia", "bebi 500 ml" — na hora, sem IA e
      // sem gastar mensagens do limite. Só frases curtas que batem com um
      // hábito da pessoa; o resto segue para o Pulsinho.
      if (await tryHabitWhatsApp(fb, uid, fromPhone, rawText)) return respondOk();

      // IA primeiro: com a IA disponível, todo pedido (inclusive comandos
      // claros como "minhas tarefas" ou "saldo") é respondido pelo Pulsinho
      // em conversa. Ficam no formato fixo só o PDF (arquivo) e a ajuda.
      // Se a IA falhar, os caminhos fixos abaixo respondem como antes.
      const quickIntent = parseDeterministicIntent(rawText, today, categories);
      const keepFixed = quickIntent?.intent === "help"
        || (quickIntent?.intent === "report" && quickIntent.report?.format === "arquivo");
      const isPurchaseQuestion = purchaseAmountFromQuestion(rawText) > 0;
      let brainAttempted = false;
      if (aiEnabled && !keepFixed && !isPurchaseQuestion) {
        brainAttempted = true;
        const handled = await handleBrainMessage({
          fb, uid, phone: fromPhone, rawText, history, categories, lastFinanceEntry, fromAudio: Boolean(message.wasAudio), pdfReportsEnabled,
        });
        if (handled) return respondOk();
      }

      if (isBalanceCommand(norm)) {
        const { income, expense, balance, monthName } = await buildBalanceSummary(fb, uid, today);
        const balanceIcon = balance >= 0 ? "✅" : "⚠️";
        await sendWhatsAppMessage(
          fromPhone,
          `📊 Resumo de ${monthName}:\n💰 Receitas: R$ ${formatWhatsAppAmount(income)}\n💸 Gastos: R$ ${formatWhatsAppAmount(expense)}\n${balanceIcon} Saldo: R$ ${formatWhatsAppAmount(balance)}`
        );
        return respondOk();
      }

      // Perguntas como "posso gastar 350?" não são lançamentos. Elas
      // passam pelo simulador antes do parser de despesas para nunca
      // registrar uma compra hipotética por engano.
      if (purchaseAmountFromQuestion(rawText) > 0) {
        const stateSnapshot = await fb.firestore().collection("userData").doc(uid).get();
        const userState = stateSnapshot.exists ? stateSnapshot.data()?.data || {} : {};
        const history = await loadWhatsAppAssistantHistory(fb, uid);
        const assistant = await askPulsinho({ state: userState, question: rawText, history, providerPreference: userState.aiProviderPreference, channel: "whatsapp", name: messageContext.getStore()?.userName || "", skipBrain: !aiEnabled, quota: createAiQuota({ db: fb.firestore(), uid, actor: messageContext.getStore()?.userActor || {} }) });
        if (assistant.ok) {
          await saveWhatsAppAssistantTurn(fb, uid, history, rawText, assistant.reply);
          await sendWhatsAppMessage(fromPhone, assistant.reply);
        } else {
          await sendWhatsAppMessage(fromPhone, "Não consegui calcular essa projeção agora. Nenhum gasto foi registrado; tente novamente em instantes.");
        }
        return respondOk();
      }

      // Caminho de reserva (IA desligada no plano ou indisponível agora):
      // comandos claros pelo atalho determinístico e o classificador antigo.
      let result = quickIntent;
      // O classificador antigo usa o Gemini: depois de o GPT/Claude falharem,
      // só entra se o plano do Gemini for pago (dados pessoais).
      const classifierAi = aiEnabled && (!brainAttempted || geminiAllowedForPersonalText());
      if (!result) result = await timeStage("parse_text", message.id, () => parseTextIntent({ text: rawText, categories, today, lastFinanceEntry, aiEnabled: classifierAi }));

      if (message.wasAudio && isDestructiveAudioIntent(result)) {
        await sendWhatsAppMessage(fromPhone, "Por segurança, digite esse comando de exclusão. Não apaguei nada a partir do áudio.");
        return respondOk();
      }

      if (result.ok && result.intent === "report") {
        const summary = await buildMonthlyReport(fb, uid, result.report.month, result.report.year);

        if (result.report.format === "arquivo") {
          await sendMonthlyPdfReport({ fb, uid, phone: fromPhone, month: result.report.month, year: result.report.year, categories, pdfReportsEnabled, summary });
          return respondOk();
        }

        await sendWhatsAppMessage(fromPhone, formatMonthlyReport(summary, categories));
        return respondOk();
      }

      if (result.ok && result.intent === "stats") {
        const main = await buildMonthlyReport(fb, uid, result.stats.month, result.stats.year);
        let compareData = null;
        if (result.stats.compare) {
          compareData = await buildMonthlyReport(fb, uid, result.stats.compare.month, result.stats.compare.year);
        }
        await sendWhatsAppMessage(fromPhone, formatStatsMessage(main, compareData));
        return respondOk();
      }

      if (result.ok && result.intent === "agenda") {
        const agendaMsg = await buildAgendaMessage(fb, uid, result.agenda.filter, today);
        await sendWhatsAppMessage(fromPhone, agendaMsg);
        return respondOk();
      }

      if (result.ok && result.intent === "help") {
        await sendWhatsAppMessage(fromPhone, HELP_MESSAGE);
        return respondOk();
      }

      if (result.ok && result.intent === "finance_delete_last") {
        // Uma frase que chegou à IA escapou do parser determinístico.
        // Mesmo que o modelo a interprete como exclusão, não há alvo
        // verificado para mutar os dados com segurança.
        await sendWhatsAppMessage(fromPhone, "Não apaguei nada. Para excluir, diga *apagar último gasto*, *apagar última receita* ou toque em *Excluir* na confirmação do lançamento.");
        return respondOk();
      }

      if (result.ok && result.intent === "finance_edit_last") {
        const updated = await editLastWhatsAppEntry(fb, uid, result.patch);
        if (!updated) {
          await sendWhatsAppMessage(fromPhone, "Não achei nenhum lançamento feito por aqui pra corrigir 🤷");
        } else {
          const verb = updated.type === "receita" ? "Receita" : "Gasto";
          await sendWhatsAppMessage(
            fromPhone,
            `✏️ Corrigido: ${verb} de R$ ${formatWhatsAppAmount(updated.amount)} · ${updated.description || "sem descrição"} (${formatDateBr(updated.date, { includeYear: true })}).`
          );
        }
        return respondOk();
      }

      if (result.ok && result.intent === "finance_search") {
        const matches = await searchFinanceEntries(fb, uid, result.search, categories);
        if (matches.length === 0) {
          await sendWhatsAppMessage(fromPhone, `🔍 Não encontrei nenhum lançamento com "${result.search.query}".`);
        } else {
          let msg = `🔍 Encontrei ${matches.length} lançamento${matches.length === 1 ? "" : "s"}:`;
          for (const f of matches) {
            const verb = f.type === "receita" ? "+" : "-";
            msg += `\n• ${verb}R$ ${formatWhatsAppAmount(f.amount)} · ${f.description || "sem descrição"} (${formatDateBr(f.date)})`;
          }
          await sendWhatsAppMessage(fromPhone, msg);
        }
        return respondOk();
      }

      if (result.ok && result.intent === "task_action") {
        const { action } = result.task;
        if (action === "create" && result.task.repeat) {
          const t = result.task;
          const out = await applyTaskActionFromWhatsApp(fb, uid, {
            type: "add_task", title: t.title, date: t.dueDate, time: t.dueTime, reminderMinutes: t.reminder, priority: t.priority,
            repeat: t.repeat, repeatCount: t.repeatCount || undefined, repeatUntil: t.repeatUntil || undefined,
          }, { categories, rawMessage: rawText });
          if (!out?.action) await sendWhatsAppMessage(fromPhone, out?.ask || "Não consegui criar esse lembrete agora. Tente de novo.");
          else {
            const created = `✅ ${out.action.summary}`;
            if (!(await followUpCreatedTask(fb, uid, fromPhone, out.record, rawText, created))) await sendWhatsAppMessage(fromPhone, created);
          }
        } else if (action === "priority") {
          const out = await applyTaskActionFromWhatsApp(fb, uid, { type: "edit_task", query: result.task.query, priority: result.task.priority }, { categories, rawMessage: rawText });
          await sendWhatsAppMessage(fromPhone, out?.action ? `✅ ${out.action.summary}` : (out?.ask || `Não achei nenhuma tarefa parecida com "${result.task.query}" 🤔`));
        } else if (action === "create") {
          const task = await createTaskFromWhatsApp(fb, uid, result.task, today, rawText);
          const created = `✅ 📋 Tarefa criada: "${task.title}"${task.dueDate ? `, vence em ${formatDateBr(task.dueDate)}` : ""}${task.dueTime ? ` às ${task.dueTime} (lembrete ${task.reminder === 0 ? "na hora" : `${task.reminder} min antes`})` : ""}${task.priority === "Alta" ? " 🔴 prioridade alta" : ""}.${!task.dueDate ? " Defina a data no Planner para receber um lembrete." : !task.dueTime ? " Defina um horário no Planner para receber um aviso com antecedência." : ""}`;
          if (!(await followUpCreatedTask(fb, uid, fromPhone, task, rawText, created))) await sendWhatsAppMessage(fromPhone, created);
        } else if (action === "complete") {
          const task = await completeTaskByQuery(fb, uid, result.task.query);
          await sendWhatsAppMessage(
            fromPhone,
            task ? `✅ Concluí: "${task.title}". Mandou bem! 🎉${task.nextWhen ? `\n🔁 A próxima fica para ${task.nextWhen}.` : ""}` : `Não achei nenhuma tarefa parecida com "${result.task.query}" 🤔`
          );
        } else {
          const deletion = await deleteTaskByQuery(fb, uid, result.task.query);
          await sendWhatsAppMessage(
            fromPhone,
            deletion?.status === "deleted" ? `🗑️ Apaguei a tarefa "${deletion.item.title}".`
              : deletion ? formatDeleteChoices(deletion)
                : `Não achei nenhuma tarefa parecida com "${result.task.query}" 🤔`
          );
        }
        return respondOk();
      }

      if (result.ok && result.intent === "note_action") {
        const { action } = result.note;
        if (action === "create") {
          const content = stripNoteCommandPrefix(rawText);
          if (!content) {
            await sendWhatsAppMessage(fromPhone, "Manda o conteúdo da anotação junto, tipo: \"anota: ideia pro projeto X\".");
          } else {
            const note = await createNoteFromWhatsApp(fb, uid, { title: result.note.title, description: content }, today, rawText);
            await sendWhatsAppMessage(fromPhone, `✅ 📝 Anotado! "${note.title}" salvo nas suas notas. O conteúdo foi salvo exatamente como você escreveu.`);
          }
        } else if (action === "search") {
          const matches = await searchNotes(fb, uid, result.note.query);
          if (matches.length === 0) {
            await sendWhatsAppMessage(fromPhone, `🔍 Não encontrei nenhuma nota com "${result.note.query}".`);
          } else {
            let msg = `🔍 Encontrei ${matches.length} nota${matches.length === 1 ? "" : "s"}:`;
            for (const n of matches) {
              if (isLockedNote(n)) { msg += `\n• 🔒 *${n.title}* · trancada (abra no app com a senha)`; continue; }
              const preview = (n.description || "").slice(0, 60);
              msg += `\n• *${n.title}*${preview ? ` · ${preview}${n.description.length > 60 ? "…" : ""}` : ""}`;
            }
            await sendWhatsAppMessage(fromPhone, msg);
          }
        } else {
          const deletion = await deleteNoteByQuery(fb, uid, result.note.query);
          await sendWhatsAppMessage(
            fromPhone,
            deletion?.status === "deleted" ? `🗑️ Apaguei a nota "${deletion.item.title}".`
              : deletion ? formatDeleteChoices(deletion)
                : `Não achei nenhuma nota parecida com "${result.note.query}" 🤔`
          );
        }
        return respondOk();
      }

      // "Metas com etapas" saíram do app. Quem ainda pedir uma meta recebe
      // o caminho certo em vez de um lançamento ou tarefa por engano.
      if (result.ok && result.intent === "goal_action") {
        await sendWhatsAppMessage(fromPhone, GOAL_RETIRED_MESSAGE);
        return respondOk();
      }

      if (result.ok && result.intent === "event_create") {
        const event = await createEventFromWhatsApp(fb, uid, result.event, rawText);
        await sendWhatsAppMessage(
          fromPhone,
          `✅ 📅 Compromisso marcado: "${event.title}" em ${formatDateBr(event.date)}${event.time ? ` às ${event.time} (lembrete ${event.reminder === 0 ? "na hora" : `${event.reminder} min antes`})` : ""}${event.location && event.location !== "Sem local" ? `, em ${event.location}` : ""}.${!event.time ? " Defina um horário no Planner para receber um lembrete." : ""}`
        );
        return respondOk();
      }

      if (result.ok && result.intent === "category_clarify") {
        const { entry, options } = result.clarify;
        await saveWhatsAppPendingClarification(fb, uid, { entry, options });
        const listMsg = options
          .map((id, i) => {
            const label = categories.find((c) => c.id === id)?.label || id;
            return `${i + 1}) ${label || categoryNameForWhatsApp(label, id)}`;
          })
          .join("\n");
        const verb = entry.type === "receita" ? "essa receita" : "esse gasto";
        await sendWhatsAppMessage(
          fromPhone,
          `Não consegui identificar bem a categoria de ${verb} (R$ ${formatWhatsAppAmount(entry.amount)} · ${entry.description}). Me diz o número:\n${listMsg}`
        );
        return respondOk();
      }

      // Quando o roteador de ações não reconhece a mensagem, o Pulsinho
      // conversa usando o mesmo contexto do aplicativo. Ele só responde:
      // alterações continuam passando pelos fluxos tipados e confirmações.
      if (!result.ok) {
        const stateSnapshot = await fb.firestore().collection("userData").doc(uid).get();
        const userState = stateSnapshot.exists ? stateSnapshot.data()?.data || {} : {};
        const history = await loadWhatsAppAssistantHistory(fb, uid);
        const assistant = await askPulsinho({ state: userState, question: rawText, history, providerPreference: userState.aiProviderPreference, channel: "whatsapp", name: messageContext.getStore()?.userName || "", skipBrain: brainAttempted, aiLimit: messageContext.getStore()?.aiLimit || null });
        if (assistant.ok) {
          await saveWhatsAppAssistantTurn(fb, uid, history, rawText, assistant.reply);
          const followUps = (assistant.followUps || []).slice(0, 3).map((item) => `• ${item}`).join("\n");
          if (assistant.proposedAction?.requiresConfirmation) await savePendingAssistantAction(fb, uid, assistant.proposedAction);
          const confirmation = assistant.proposedAction?.requiresConfirmation ? `\n\n🔐 *Confirmação necessária*\n${assistant.proposedAction.summary || assistant.proposedAction.label}\nResponda *CONFIRMAR* para autorizar ou *CANCELAR*.` : "";
          await sendWhatsAppMessage(fromPhone, `🧠 *Pulsinho*\n${assistant.reply}${confirmation}${followUps ? `\n\nVocê também pode perguntar:\n${followUps}` : ""}`);
          return respondOk();
        }
      }

      // intent "expense" (ou falha das camadas de compreensão) — mesmo fluxo seguro
      await finishParsedResult({
        fb, uid, fromPhone, categories, result, rawMessage: rawText,
        failureMsg: 'Não consegui entender essa mensagem 🤔 Manda "ajuda" pra ver o que eu entendo, ou descreve um gasto tipo "gastei 45 no mercado".',
      });
      return respondOk();
    }

    if (message.type === "image" || message.type === "document") {
      if (!aiEnabled || !mediaRecognitionEnabled) {
        await sendWhatsAppMessage(fromPhone, "A leitura de fotos/PDF está pausada no seu plano. Você ainda pode registrar em texto, por exemplo: *gastei 45 no mercado*.");
        return respondOk();
      }
      const mediaId = message.image?.id || message.document?.id;
      const media = await timeStage("media_download", message.id, () => downloadWhatsAppMedia(mediaId));
      if (!media) {
        await sendWhatsAppMessage(fromPhone, "Não consegui baixar esse arquivo 😕 Tente enviar a foto ou o PDF novamente.");
        return respondOk();
      }
      if (!/^image\//.test(media.mimeType) && media.mimeType !== "application/pdf") {
        await sendWhatsAppMessage(fromPhone, "Consigo ler imagens ou PDF. Envie o arquivo nesses formatos.");
        return respondOk();
      }
      const caption = String(message.image?.caption || message.document?.caption || "").trim().slice(0, 300);
      const token = crypto.createHash("sha256").update(message.id).digest("hex").slice(0, 10);
      const rawMessage = `${message.type === "document" ? "[PDF de documento financeiro]" : "[foto de documento financeiro]"}${caption ? ` ${caption}` : ""}`;
      const noteRequested = isPhotoNoteRequest(caption);
      if (noteRequested) {
        const noteResult = await timeStage("note_ocr", message.id, () => parseNoteImage({ imageBase64: media.base64, mimeType: media.mimeType, caption }));
        if (!noteResult.ok) {
          await sendWhatsAppMessage(fromPhone, "Não consegui transcrever essa anotação com segurança. Tente uma foto mais nítida ou envie o texto digitado.");
          return respondOk();
        }
        await savePendingMediaEntry(fb, uid, { token, note: noteResult.note });
        await sendWhatsAppButtons(fromPhone, `📝 Encontrei esta anotação:\n*${noteResult.note.title}*\n${noteResult.note.description.slice(0, 380)}${noteResult.note.description.length > 380 ? "…" : ""}\n\nConfere?`, [
          { id: `media:note:${token}`, title: "Salvar nota" },
          { id: `media:cancel:${token}`, title: "Cancelar" },
        ]);
        return respondOk();
      }

      // A foto também entra no histórico: "na verdade foi 40" logo depois
      // precisa saber de qual comprovante a pessoa está falando.
      const mediaStore = messageContext.getStore();
      if (mediaStore) {
        mediaStore.turn = {
          fb, uid, history: await loadWhatsAppAssistantHistory(fb, uid),
          question: `[Enviei ${message.type === "document" ? "o PDF" : "a foto"} de um comprovante]${caption ? ` ${caption}` : ""}`,
        };
      }
      const result = await timeStage("media_parse", message.id, () => parseTransactionImage({
        imageBase64: media.base64, mimeType: media.mimeType, categories, today, caption,
      }));
      if (!result.ok && result.status !== 422) {
        await sendWhatsAppMessage(fromPhone, phrase("photoFailed", voiceFromContext()));
        return respondOk();
      }
      if (!result.ok) {
        await sendWhatsAppMessage(fromPhone, "Não consegui identificar um valor total confiável nessa foto/PDF. Envie uma imagem mais nítida, informe o valor em texto ou mande com legenda *nota* para tentar salvar a transcrição.");
        return respondOk();
      }
      const assessment = result.mediaAssessment || {};
      result.entry.paymentMethod = paymentMethodForMedia(assessment, caption);
      const needsConfirmation = assessment.paymentStatus !== "pago";
      if (needsConfirmation) {
        await savePendingMediaEntry(fb, uid, { token, entry: result.entry, assessment, rawMessage });
        // Boleto com vencimento legível vira CONTA AGENDADA (entra em
        // "Próximos 30 dias", na projeção do mês e no "Posso gastar?"). Antes
        // a opção era só "Criar tarefa", que ficava fora das Finanças.
        const schedulable = /^\d{4}-\d{2}-\d{2}$/.test(String(assessment.dueDate || "")) && result.entry.type !== "receita";
        await sendWhatsAppButtons(fromPhone,
          formatUnpaidDocument(result.entry, assessment, categories, today), schedulable ? [
            { id: `media:sched:${token}`, title: "Agendar conta" },
            { id: `media:save:${token}`, title: "Já paguei" },
            { id: `media:cancel:${token}`, title: "Cancelar" },
          ] : [
            { id: `media:task:${token}`, title: "Criar tarefa" },
            { id: `media:save:${token}`, title: "Registrar gasto" },
            { id: `media:cancel:${token}`, title: "Cancelar" },
          ], "Nada é lançado sem sua escolha.");
        return respondOk();
      }
      await finishParsedResult({ fb, uid, fromPhone, categories, result, rawMessage, fromReceipt: true,
        failureMsg: "Não consegui ler o total dessa foto/PDF. Envie um arquivo mais nítido." });
      return respondOk();
    }

    await sendWhatsAppMessage(fromPhone, "Consigo entender texto, áudio, foto e PDF de boleto/comprovante. Mande “ajuda” para ver exemplos.");
    return respondOk();
  } catch (err) {
    console.error("whatsapp_webhook_failed", { error: err?.name || "error", code: err?.code || null });
    if (claimedMessageId && fbForMessage) {
      try { await releaseMessageClaim(fbForMessage, claimedMessageId); }
      catch (releaseError) { console.error("whatsapp_claim_release_failed", { error: releaseError?.name || "error" }); }
    }
    logStage("total_failed", inboundStartedAt, claimedMessageId);
    return res.status(503).end();
  }
};

// Desliga o parse automático de body da Vercel — precisamos dos bytes
// BRUTOS da requisição pra verificar a assinatura HMAC da Meta antes de
// qualquer parse (ver readRawBody()/verifyMetaSignature() acima).
module.exports.config = { api: { bodyParser: false } };
// Superfície pequena e sem I/O para os testes de regressão do formato de
// resposta. A função HTTP continua sendo o export principal da Vercel.
module.exports._test = {
  withUserData,
  withDeletedKeys,
  handleToneCommand,
  handleNicknameAnswer,
  formatWhatsAppFinanceConfirmation, formatUnpaidDocument, inferPaymentMethod, paymentMethodForEntry,
  inferMediaCaptionPaymentMethod, paymentMethodForMedia, formatWhatsAppAmount,
  isPhotoNoteRequest, isDestructiveAudioIntent, buttonFallbackText,
  parseFinanceReferenceCommand, sendWhatsAppDocument, findUidForPhone, confirmWhatsAppLink,
  deleteTaskByQuery, deleteNoteByQuery, selectPendingDelete, clearPendingDelete, formatDeleteChoices,
  financeDeletionTarget, deleteLastWhatsAppEntry,
  normalizeMetaDeliveryStatus, shouldApplyProviderStatus, recordMetaDeliveryStatuses,
  buildWelcomeMessages, HELP_MESSAGE,
  tryHabitWhatsApp, handleHabitButton, sendWhatsAppList,
  getUserCategoriesAndContext, messageContext,
};
