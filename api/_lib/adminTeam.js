"use strict";

// Equipe do painel: permissões por papel (editáveis pelo dono), papéis
// criados, prazo de acesso, suspensão, sessões e aprovações do dono.
//
// Regras fixas, que nenhuma configuração muda:
// - o dono tem tudo e é o único que gerencia a equipe ("admins.manage");
// - "Ver o painel" faz parte de todo papel;
// - o servidor confere a permissão em toda chamada; a interface só esconde.

const TEAM_DOC = ["systemConfig", "adminTeam"];

const PERMISSIONS = Object.freeze(["view", "users.access", "users.status", "plans.manage", "charges.manage", "config.manage"]);
const PERMISSION_LABELS = Object.freeze({
  view: "Ver painel e números",
  "users.access": "Dar teste, trocar e estender plano",
  "users.status": "Desativar e reativar contas",
  "plans.manage": "Criar e editar planos",
  "charges.manage": "Cobranças e Pix",
  "config.manage": "Recursos, integrações e operação",
  "admins.manage": "Gerenciar equipe (só o dono)",
});
const BUILTIN_DEFAULTS = Object.freeze({
  admin: ["view", "users.access", "users.status", "plans.manage", "charges.manage", "config.manage"],
  finance: ["view", "users.access", "plans.manage", "charges.manage"],
  support: ["view", "users.access"],
  viewer: ["view"],
});
const BUILTIN_LABELS = Object.freeze({ owner: "Proprietário", admin: "Administrador", finance: "Financeiro", support: "Suporte", viewer: "Leitura" });
const APPROVAL_RULES = Object.freeze({
  disableAccount: "Desativar a conta de alguém",
  cancelCharge: "Cancelar uma cobrança",
  planPrice: "Mudar o preço de um plano",
  longAccess: "Teste ou extensão com mais de 30 dias",
});
const IDLE_OPTIONS = Object.freeze([0, 15, 30, 60, 240]);
const MAX_CUSTOM_ROLES = 8;

function cleanPermissions(list) {
  const set = new Set(Array.isArray(list) ? list.filter((item) => PERMISSIONS.includes(item)) : []);
  set.add("view");
  return PERMISSIONS.filter((item) => set.has(item));
}

function cleanLabel(value) {
  return typeof value === "string" ? value.replace(/[<>]/g, "").trim().slice(0, 40) : "";
}

function normalizeTeamConfig(raw = {}) {
  const rolePermissions = {};
  for (const role of Object.keys(BUILTIN_DEFAULTS)) {
    rolePermissions[role] = cleanPermissions(raw.rolePermissions?.[role] ?? BUILTIN_DEFAULTS[role]);
  }
  const customRoles = {};
  for (const [key, value] of Object.entries(raw.customRoles || {}).slice(0, MAX_CUSTOM_ROLES)) {
    const label = cleanLabel(value?.label);
    if (/^custom_[a-z0-9_]{2,30}$/.test(key) && label) customRoles[key] = { label, permissions: cleanPermissions(value.permissions) };
  }
  const approvalRules = {};
  for (const key of Object.keys(APPROVAL_RULES)) approvalRules[key] = raw.approvalRules?.[key] === true;
  const idle = Number(raw.idleMinutes);
  return {
    rolePermissions,
    customRoles,
    approvalRules,
    idleMinutes: IDLE_OPTIONS.includes(idle) ? idle : 0,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

async function getTeamConfig(db) {
  try {
    const snapshot = await db.collection(TEAM_DOC[0]).doc(TEAM_DOC[1]).get();
    return normalizeTeamConfig(snapshot?.exists ? snapshot.data() || {} : {});
  } catch {
    return normalizeTeamConfig({});
  }
}

function roleExists(role, team) {
  return Object.hasOwn(BUILTIN_DEFAULTS, role) || Object.hasOwn(team.customRoles, role);
}

// Papel salvo → papel efetivo. Ausente = registro antigo (admin, como sempre
// foi). Desconhecido ou papel criado que foi apagado = o menor acesso.
function resolveRole(raw, team) {
  if (raw === undefined || raw === null || raw === "") return "admin";
  return roleExists(raw, team) ? raw : "viewer";
}

function permissionsFor(role, team) {
  if (role === "owner") return [...PERMISSIONS, "admins.manage"];
  if (Object.hasOwn(team.customRoles, role)) return [...team.customRoles[role].permissions];
  return [...(team.rolePermissions[role] || ["view"])];
}

function roleLabel(role, team) {
  return BUILTIN_LABELS[role] || team.customRoles[role]?.label || BUILTIN_LABELS.viewer;
}

function roleCatalog(team) {
  const entries = Object.keys(BUILTIN_LABELS).map((key) => [key, {
    label: BUILTIN_LABELS[key], permissions: permissionsFor(key, team), builtin: true, editable: key !== "owner",
  }]);
  for (const [key, value] of Object.entries(team.customRoles)) entries.push([key, { label: value.label, permissions: [...value.permissions], builtin: false, editable: true }]);
  return Object.fromEntries(entries);
}

function fail(status, code) {
  const error = new Error(code);
  error.status = status;
  error.code = code;
  throw error;
}

function slug(label) {
  return label.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "papel";
}

async function updateTeamConfig(db, actor, body) {
  if (!actor.isOwner) fail(403, "owner_required");
  const current = await getTeamConfig(db);
  const next = JSON.parse(JSON.stringify(current));
  const changed = [];
  if (body.rolePermissions !== undefined) {
    if (!body.rolePermissions || typeof body.rolePermissions !== "object") fail(400, "invalid_role_permissions");
    for (const [role, list] of Object.entries(body.rolePermissions)) {
      if (role === "owner") fail(403, "owner_permissions_fixed");
      if (Object.hasOwn(BUILTIN_DEFAULTS, role)) next.rolePermissions[role] = cleanPermissions(list);
      else if (Object.hasOwn(next.customRoles, role)) next.customRoles[role].permissions = cleanPermissions(list);
      else fail(400, "unknown_role");
    }
    changed.push("rolePermissions");
  }
  if (body.createRole !== undefined) {
    const label = cleanLabel(body.createRole?.label);
    if (!label) fail(400, "role_label_required");
    if (Object.keys(next.customRoles).length >= MAX_CUSTOM_ROLES) fail(400, "too_many_roles");
    const taken = new Set([...Object.values(BUILTIN_LABELS), ...Object.values(next.customRoles).map((role) => role.label)].map((item) => item.toLowerCase()));
    if (taken.has(label.toLowerCase())) fail(409, "role_label_taken");
    let key = `custom_${slug(label)}`;
    for (let index = 2; Object.hasOwn(next.customRoles, key); index++) key = `custom_${slug(label).slice(0, 26)}_${index}`;
    next.customRoles[key] = { label, permissions: cleanPermissions(body.createRole?.permissions) };
    changed.push("createRole");
    body.createdRoleKey = key;
  }
  if (body.deleteRole !== undefined) {
    const key = String(body.deleteRole || "");
    if (!Object.hasOwn(next.customRoles, key)) fail(400, "unknown_role");
    const inUse = await db.collection("adminRoles").where("role", "==", key).limit(1).get();
    if (inUse.docs.length) fail(409, "role_in_use");
    delete next.customRoles[key];
    changed.push("deleteRole");
  }
  if (body.approvalRules !== undefined) {
    for (const key of Object.keys(APPROVAL_RULES)) {
      if (body.approvalRules?.[key] !== undefined && typeof body.approvalRules[key] !== "boolean") fail(400, "invalid_approval_rules");
      if (typeof body.approvalRules?.[key] === "boolean") next.approvalRules[key] = body.approvalRules[key];
    }
    changed.push("approvalRules");
  }
  if (body.idleMinutes !== undefined) {
    if (!IDLE_OPTIONS.includes(Number(body.idleMinutes))) fail(400, "invalid_idle_minutes");
    next.idleMinutes = Number(body.idleMinutes);
    changed.push("idleMinutes");
  }
  if (!changed.length) fail(400, "nothing_to_update");
  const now = new Date().toISOString();
  const team = normalizeTeamConfig({ ...next, updatedAt: now });
  const batch = db.batch();
  batch.set(db.collection(TEAM_DOC[0]).doc(TEAM_DOC[1]), { ...team, updatedAt: now, updatedBy: actor.uid });
  batch.set(db.collection("adminAudit").doc(), { at: now, actorUid: actor.uid, actorEmail: actor.email,
    action: "team_settings_updated", target: "team", details: { sections: changed, ...(body.createdRoleKey ? { role: body.createdRoleKey } : {}) } });
  await batch.commit();
  return { team, roles: roleCatalog(team), createdRole: body.createdRoleKey || null };
}

const MEMBER_OPS = ["role", "until", "suspend", "resume", "remove", "signout"];

// Mudanças num membro já existente da equipe (convite usa admin-role-set).
async function updateTeamMember(firebase, db, actor, body, { configuredAdminEmails, configuredPrimaryAdminEmail, today }) {
  if (!actor.isOwner) fail(403, "owner_required");
  const op = body.op;
  if (!MEMBER_OPS.includes(op)) fail(400, "invalid_member_op");
  const uid = typeof body.uid === "string" ? body.uid.trim().slice(0, 128) : "";
  if (!uid) fail(400, "uid_required");
  if (uid === actor.uid) fail(403, "cannot_change_owner");
  const user = await firebase.auth().getUser(uid);
  const email = String(user.email || "").toLowerCase();
  if (email === configuredPrimaryAdminEmail()) fail(403, "cannot_change_owner");
  const listed = configuredAdminEmails().has(email);
  if (listed && op !== "signout") fail(409, "role_managed_by_server");
  const ref = db.collection("adminRoles").doc(uid);
  const snapshot = await ref.get();
  const current = snapshot.exists ? snapshot.data() || {} : null;
  if (!current && !listed) fail(404, "member_not_found");
  const now = new Date().toISOString();
  let patch = null;
  let revoke = false;
  if (op === "role") {
    const team = await getTeamConfig(db);
    if (body.role === "owner" || !roleExists(body.role, team)) fail(400, "invalid_admin_role");
    patch = { role: body.role };
    revoke = true;
  } else if (op === "until") {
    const until = body.until === "" || body.until === null ? null : String(body.until || "");
    if (until !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < today())) fail(400, "invalid_access_until");
    patch = { accessUntil: until };
  } else if (op === "suspend") {
    if (current.enabled !== true) fail(409, "member_not_active");
    patch = { enabled: false, suspended: true, suspendedAt: now };
    revoke = true;
  } else if (op === "resume") {
    if (current.suspended !== true) fail(409, "member_not_suspended");
    patch = { enabled: true, suspended: false, suspendedAt: null };
  } else if (op === "remove") {
    patch = { enabled: false, suspended: false, removedAt: now };
    revoke = true;
  } else {
    revoke = true;
  }
  const batch = db.batch();
  if (patch) batch.set(ref, { ...patch, updatedAt: now, updatedBy: actor.uid }, { merge: true });
  batch.set(db.collection("adminAudit").doc(), { at: now, actorUid: actor.uid, actorEmail: actor.email,
    action: `team_member_${op}`, target: uid, details: { email, ...(patch?.role ? { role: patch.role } : {}), ...(op === "until" ? { accessUntil: patch.accessUntil } : {}) } });
  await batch.commit();
  // Encerra as sessões abertas para a mudança valer na hora.
  if (revoke) await firebase.auth().revokeRefreshTokens(uid);
  return { uid, op, ...(patch || {}) };
}

// Registro leve de uso do painel por membro (última abertura e aparelho).
async function recordPanelSession(db, actor, userAgent = "") {
  try {
    const { deviceFromUserAgent } = require("./usageTracking");
    await db.collection("adminSessions").doc(actor.uid).set({
      lastPanelAt: new Date().toISOString(),
      device: deviceFromUserAgent(userAgent),
      authTime: actor.authTime ? new Date(actor.authTime * 1000).toISOString() : null,
    }, { merge: true });
  } catch { /* registro opcional */ }
}

// ── Aprovações do dono ─────────────────────────────────────────────
// Quando a regra está ligada, um membro que não é dono não executa a ação:
// ela vira um pedido. O dono aprova (a ação roda em nome dele, com o pedido
// registrado) ou recusa.
async function approvalRuleFor(db, actor, action, body, team) {
  if (actor.isOwner) return null;
  const rules = team.approvalRules || {};
  if (rules.disableAccount && action === "user-update" && body.disabled === true) return "disableAccount";
  if (rules.cancelCharge && action === "charge-update" && body.status === "manual_cancelled") return "cancelCharge";
  if (rules.longAccess && action === "access-apply" && ["trial", "extend"].includes(body.op) && Number(body.days) > 30) return "longAccess";
  if (rules.planPrice && action === "plan-save") {
    const id = typeof body.id === "string" ? body.id.trim().toLowerCase().slice(0, 40) : "";
    const snapshot = id ? await db.collection("adminPlans").doc(id).get() : null;
    const before = snapshot?.exists ? snapshot.data() || {} : null;
    const priceChanged = (key) => before && body[key] !== undefined && Number(body[key] || 0) !== Number(before[key] || 0);
    if (priceChanged("priceCents") || priceChanged("yearlyPriceCents")) return "planPrice";
  }
  return null;
}

function approvalSummary(action, body) {
  if (action === "user-update") return { kind: "disableAccount", uid: String(body.uid || "").slice(0, 128) };
  if (action === "charge-update") return { kind: "cancelCharge", chargeId: String(body.id || "").slice(0, 128) };
  if (action === "access-apply") return { kind: "longAccess", op: body.op, days: Number(body.days) || 0, count: Array.isArray(body.uids) ? body.uids.length : 1 };
  if (action === "plan-save") return { kind: "planPrice", planId: String(body.id || "").slice(0, 40), priceCents: Number(body.priceCents) || 0 };
  return { kind: action };
}

async function requestApproval(db, actor, action, body, rule) {
  const now = new Date().toISOString();
  const ref = db.collection("adminApprovals").doc();
  const summary = approvalSummary(action, body);
  const batch = db.batch();
  batch.set(ref, { status: "pending", rule, action, body, summary, requestedAt: now, requestedBy: actor.uid, requestedByEmail: actor.email });
  batch.set(db.collection("adminAudit").doc(), { at: now, actorUid: actor.uid, actorEmail: actor.email,
    action: "approval_requested", target: ref.id, details: { rule, ...summary } });
  await batch.commit();
  return { pendingApproval: true, approvalId: ref.id, rule };
}

async function listApprovals(db) {
  const snapshot = await db.collection("adminApprovals").orderBy("requestedAt", "desc").limit(50).get();
  return snapshot.docs.map((entry) => {
    const data = entry.data() || {};
    return { id: entry.id, status: data.status, rule: data.rule, action: data.action, summary: data.summary || {},
      requestedAt: data.requestedAt, requestedByEmail: data.requestedByEmail || "", decidedAt: data.decidedAt || null,
      decidedByEmail: data.decidedByEmail || "", error: data.error || null };
  });
}

async function decideApproval(db, actor, body, execute) {
  if (!actor.isOwner) fail(403, "owner_required");
  const id = typeof body.id === "string" ? body.id.trim().slice(0, 128) : "";
  if (!id || !["approve", "reject"].includes(body.decision)) fail(400, "invalid_approval_decision");
  const ref = db.collection("adminApprovals").doc(id);
  // Marca como "em decisão" numa transação: dois cliques não executam duas vezes.
  const request = await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) fail(404, "approval_not_found");
    const data = snapshot.data() || {};
    if (data.status !== "pending") fail(409, "approval_already_decided");
    tx.update(ref, { status: body.decision === "approve" ? "approving" : "rejected", decidedAt: new Date().toISOString(), decidedBy: actor.uid, decidedByEmail: actor.email });
    return data;
  });
  const now = new Date().toISOString();
  if (body.decision === "reject") {
    await db.collection("adminAudit").add({ at: now, actorUid: actor.uid, actorEmail: actor.email, action: "approval_rejected", target: id,
      details: { rule: request.rule, requestedBy: request.requestedByEmail || "" } });
    return { id, status: "rejected" };
  }
  try {
    const result = await execute(request.action, request.body || {}, { ...actor, approvedRequestBy: request.requestedByEmail || "" });
    await ref.update({ status: "approved" });
    await db.collection("adminAudit").add({ at: now, actorUid: actor.uid, actorEmail: actor.email, action: "approval_approved", target: id,
      details: { rule: request.rule, requestedBy: request.requestedByEmail || "" } });
    return { id, status: "approved", result };
  } catch (error) {
    await ref.update({ status: "failed", error: String(error.code || error.message || "failed").slice(0, 80) });
    throw error;
  }
}

module.exports = {
  PERMISSIONS,
  PERMISSION_LABELS,
  BUILTIN_DEFAULTS,
  BUILTIN_LABELS,
  APPROVAL_RULES,
  IDLE_OPTIONS,
  normalizeTeamConfig,
  getTeamConfig,
  resolveRole,
  roleExists,
  permissionsFor,
  roleLabel,
  roleCatalog,
  updateTeamConfig,
  updateTeamMember,
  recordPanelSession,
  approvalRuleFor,
  requestApproval,
  listApprovals,
  decideApproval,
};
