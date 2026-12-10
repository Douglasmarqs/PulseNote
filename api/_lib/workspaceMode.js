"use strict";
// api/_lib/workspaceMode.js
// ============================================================
// Modo financeiro (Pessoal, Casal, Família, Empresa ou um espaço
// compartilhado) para o WhatsApp e a IA:
//  • O app guarda o modo escolhido em state.preferredWorkspace.
//  • O WhatsApp lança, lê e responde no MESMO modo — antes ele sempre
//    usava "Pessoal" e não reconhecia Casal/Família/Empresa.
//  • "modo casal", "modo família", "modo empresa", "modo pessoal" e
//    "qual modo?" trocam/mostram o modo direto pelo WhatsApp.
//  • Espaço compartilhado (com outra pessoa): grava no documento do
//    espaço, só se a pessoa for membro com permissão de edição.
// ============================================================

const { canEditFinanceSpace, sanitizeFinanceSpaceData } = require("./financeSpaces");

const FIXED_WORKSPACES = Object.freeze({ personal: "Pessoal", couple: "Casal", family: "Família", business: "Empresa" });
const SPACE_TYPE_LABEL = Object.freeze({ couple: "Casal", family: "Família", group: "Grupo" });
const SPACE_ID_RE = /^[A-Za-z0-9_-]{6,128}$/;

function plain(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

const TARGET_WORDS = [
  ["personal", /^(?:pessoal|individual|so meu|meu|minhas? financas)$/],
  ["couple", /^(?:casal|a dois|namoro|nos dois)$/],
  ["family", /^(?:familia|da familia|casa)$/],
  ["business", /^(?:empresa|trabalho|negocio|negocios|cnpj|mei)$/],
];

// "modo casal", "mudar para família", "usar empresa", "qual modo?"
function parseWorkspaceCommand(text) {
  const t = plain(text).replace(/[!?.]+$/g, "").replace(/\s+/g, " ");
  if (!t || t.length > 40) return null;
  if (/^(?:modo|qual (?:e )?(?:o )?modo|qual (?:o )?espaco|em que modo(?: estou| eu estou)?|modo atual)$/.test(t)) return { kind: "show" };
  const m = t.match(/^(?:modo|espaco|usar(?: o| a)?|lancar no|lancar na|trocar (?:para|pro|pra)(?: o| a)?|mudar (?:para|pro|pra)(?: o| a)?|muda (?:para|pro|pra)(?: o| a)?|troca (?:para|pro|pra)(?: o| a)?|ir (?:para|pro|pra)(?: o| a)?)\s+(?:modo\s+)?(.+)$/);
  if (!m) return null;
  const word = m[1].trim();
  for (const [target, re] of TARGET_WORDS) if (re.test(word)) return { kind: "set", target };
  return null;
}

function isFixedWorkspace(id) {
  return Object.prototype.hasOwnProperty.call(FIXED_WORKSPACES, id);
}

// Espaços compartilhados de que a pessoa participa (mesma consulta do app).
async function listMemberSpaces(db, uid) {
  const snap = await db.collection("financeSpaces").where("memberUids", "array-contains", uid).limit(30).get();
  return snap.docs.map((doc) => {
    const space = doc.data() || {};
    return { id: doc.id, name: String(space.name || "Espaço compartilhado").slice(0, 70), type: space.type, canEdit: canEditFinanceSpace(space, uid) };
  });
}

// Para "modo casal"/"modo família": o espaço compartilhado daquele tipo
// (se existir e der para editar) vale mais que o privado de mesmo nome.
function chooseWorkspaceForTarget(target, spaces = []) {
  if (target === "couple" || target === "family") {
    const shared = spaces.find((space) => space.type === target && space.canEdit);
    if (shared) return { id: shared.id, label: `${FIXED_WORKSPACES[target]} · ${shared.name}`, shared: true };
  }
  return { id: target, label: FIXED_WORKSPACES[target] || "Pessoal", shared: false };
}

// Modo em uso nesta mensagem. Espaço compartilhado: lê o documento uma vez
// (dados para respostas) e confere a permissão; sem permissão, volta para
// o Pessoal e avisa (`notice`).
async function resolveWorkspace(db, uid, state) {
  const wanted = typeof state?.preferredWorkspace === "string" ? state.preferredWorkspace : "personal";
  if (isFixedWorkspace(wanted)) return { id: wanted, label: FIXED_WORKSPACES[wanted], shared: false };
  if (!SPACE_ID_RE.test(wanted)) return { id: "personal", label: "Pessoal", shared: false };
  const snap = await db.collection("financeSpaces").doc(wanted).get();
  const space = snap.exists ? snap.data() : null;
  if (!space?.members?.[uid]) {
    return { id: "personal", label: "Pessoal", shared: false, notice: "O espaço compartilhado que estava em uso não está mais disponível para você, então lancei no Pessoal." };
  }
  const label = `${SPACE_TYPE_LABEL[space.type] || "Grupo"} · ${String(space.name || "Espaço compartilhado").slice(0, 70)}`;
  if (!canEditFinanceSpace(space, uid)) {
    return { id: "personal", label: "Pessoal", shared: false, notice: `Você só pode ver o espaço “${label}”, então lancei no Pessoal.` };
  }
  return { id: wanted, label, shared: true, data: space.data || {} };
}

// Lançamentos que pertencem ao modo (no Pessoal, quem não tem
// workspaceId conta como pessoal — mesmo critério do app).
function inWorkspace(item, workspaceId) {
  return (typeof item?.workspaceId === "string" && item.workspaceId ? item.workspaceId : "personal") === workspaceId;
}

function workspaceFinances(state, workspace) {
  if (workspace?.shared) return Array.isArray(workspace.data?.finances) ? workspace.data.finances : [];
  const id = workspace?.id || "personal";
  return (Array.isArray(state?.finances) ? state.finances : []).filter((item) => inWorkspace(item, id));
}

// Estado para a IA: no espaço compartilhado, as finanças do espaço
// substituem as pessoais (tarefas, notas e agenda continuam as da pessoa).
function stateForWorkspace(state, workspace) {
  if (!workspace?.shared) return state || {};
  const merged = { ...(state || {}) };
  for (const field of ["finances", "financeAccounts", "finGoals", "finRecurrents", "creditCards", "scheduledFinances", "monthClosures"]) {
    merged[field] = Array.isArray(workspace.data?.[field]) ? workspace.data[field] : [];
  }
  return merged;
}

// Linha extra nas confirmações quando o lançamento não foi no Pessoal.
function workspaceLine(workspace) {
  return workspace && workspace.id !== "personal" ? `📂 Espaço: ${workspace.label}` : "";
}

// Transação no documento do espaço compartilhado (mesmo formato que o app
// salva). A revisão sobe: o app de quem estiver com o espaço aberto
// recarrega antes de salvar por cima.
async function withSpaceData(db, uid, workspace, mutator, { appliedRef = null, FieldValue = null } = {}) {
  const ref = db.collection("financeSpaces").doc(workspace.id);
  let result;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const applied = appliedRef ? await tx.get(appliedRef) : null;
    if (applied?.exists) { result = applied.data().result; return; }
    if (!snap.exists) throw Object.assign(new Error("space_not_found"), { code: "space_not_found" });
    const space = snap.data();
    if (!canEditFinanceSpace(space, uid)) throw Object.assign(new Error("space_forbidden"), { code: "space_forbidden" });
    const data = { ...(space.data || {}) };
    result = await mutator(data);
    if (result === undefined) return;
    const revision = Number.isInteger(space.revision) ? space.revision : 0;
    tx.update(ref, {
      data: sanitizeFinanceSpaceData(data, workspace.id),
      revision: revision + 1,
      updatedAt: FieldValue?.serverTimestamp ? FieldValue.serverTimestamp() : new Date().toISOString(),
    });
    if (appliedRef) tx.create(appliedRef, { uid, result, appliedAt: new Date().toISOString() });
  });
  return result;
}

const FINANCE_ACTION_TYPES = new Set(["add_transaction", "edit_transaction", "delete_transaction"]);
function isFinanceAction(action) {
  return FINANCE_ACTION_TYPES.has(action?.type);
}

module.exports = {
  FIXED_WORKSPACES,
  parseWorkspaceCommand,
  listMemberSpaces,
  chooseWorkspaceForTarget,
  resolveWorkspace,
  inWorkspace,
  workspaceFinances,
  stateForWorkspace,
  workspaceLine,
  withSpaceData,
  isFinanceAction,
};
