"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { memoryFirestore } = require("./helpers/memoryFirestore");
const team = require("../api/_lib/adminTeam");
const { hasPermission, roleGrantActive, requireAdmin } = require("../api/_lib/admin");
const { _test: admin } = require("../api/admin");

const OWNER = { uid: "owner", email: "dono@exemplo.com", isOwner: true, role: "owner" };
const FIN = { uid: "fin", email: "fin@exemplo.com", isOwner: false, role: "finance" };

test("permissões: ver o painel sempre, gerenciar equipe só o dono", () => {
  const config = team.normalizeTeamConfig({ rolePermissions: { support: ["users.status", "admins.manage", "lixo"] } });
  assert.deepEqual(config.rolePermissions.support, ["view", "users.status"]);
  assert.ok(team.permissionsFor("owner", config).includes("admins.manage"));
  assert.equal(hasPermission({ role: "admin", permissions: ["view", "admins.manage"] }, "admins.manage"), false);
  assert.equal(hasPermission({ role: "owner", permissions: [] }, "admins.manage"), true);
  assert.equal(hasPermission({ role: "support", permissions: ["view", "users.status"] }, "users.status"), true);
  assert.equal(hasPermission({ role: "support" }, "users.status"), false, "sem lista usa o padrão do papel");
});

test("papel criado vale até ser apagado; depois cai para leitura", () => {
  const config = team.normalizeTeamConfig({ customRoles: { custom_parceiros: { label: "Parceiros", permissions: ["users.access"] }, invalido: { label: "x" } } });
  assert.deepEqual(Object.keys(config.customRoles), ["custom_parceiros"]);
  assert.equal(team.resolveRole("custom_parceiros", config), "custom_parceiros");
  assert.deepEqual(team.permissionsFor("custom_parceiros", config), ["view", "users.access"]);
  assert.equal(team.resolveRole("custom_apagado", config), "viewer");
  assert.equal(team.resolveRole(undefined, config), "admin", "registro antigo continua admin");
});

test("prazo de acesso: vale até o dia marcado", () => {
  assert.equal(roleGrantActive({ enabled: true }), true);
  assert.equal(roleGrantActive({ enabled: true, accessUntil: "2026-12-15" }, "2026-12-15"), true);
  assert.equal(roleGrantActive({ enabled: true, accessUntil: "2026-12-14" }, "2026-12-15"), false);
  assert.equal(roleGrantActive({ enabled: false, suspended: true }), false);
});

test("requireAdmin recusa membro com prazo vencido e aplica permissões editadas", async () => {
  const { firestore } = memoryFirestore({
    adminRoles: { a: { enabled: true, role: "support", accessUntil: "2000-01-01" }, b: { enabled: true, role: "support" } },
    systemConfig: { adminTeam: { rolePermissions: { support: ["view", "charges.manage"] } } },
  });
  const firebase = {
    firestore,
    auth: () => ({
      verifyIdToken: async (token) => ({ uid: token, auth_time: 1 }),
      getUser: async (uid) => ({ uid, email: `${uid}@exemplo.com`, emailVerified: true, disabled: false }),
    }),
  };
  await assert.rejects(requireAdmin({ headers: { authorization: "Bearer a" } }, firebase), (error) => error.status === 403 && error.code === "access_expired");
  const actor = await requireAdmin({ headers: { authorization: "Bearer b" } }, firebase);
  assert.deepEqual(actor.permissions, ["view", "charges.manage"]);
  assert.equal(actor.roleLabel, "Suporte");
});

test("só o dono muda permissões, cria papel e não apaga papel em uso", async () => {
  const { db } = memoryFirestore({ adminRoles: { x: { enabled: true, role: "custom_parceiros" } } });
  await assert.rejects(team.updateTeamConfig(db, FIN, { idleMinutes: 15 }), /owner_required/);
  await assert.rejects(team.updateTeamConfig(db, OWNER, { rolePermissions: { owner: ["view"] } }), /owner_permissions_fixed/);
  const created = await team.updateTeamConfig(db, OWNER, { createRole: { label: "Parceiros", permissions: ["users.access"] } });
  assert.equal(created.createdRole, "custom_parceiros");
  await assert.rejects(team.updateTeamConfig(db, OWNER, { createRole: { label: "suporte" } }), /role_label_taken/);
  await assert.rejects(team.updateTeamConfig(db, OWNER, { deleteRole: "custom_parceiros" }), /role_in_use/);
  const saved = await team.updateTeamConfig(db, OWNER, { approvalRules: { cancelCharge: true }, idleMinutes: 30 });
  assert.equal(saved.team.approvalRules.cancelCharge, true);
  assert.equal(saved.team.idleMinutes, 30);
  assert.ok([...db.data.keys()].some((key) => key.startsWith("adminAudit/")), "mudança fica na auditoria");
});

test("suspender, retomar e prazo de um membro encerram sessões quando preciso", async () => {
  const { db } = memoryFirestore({ adminRoles: { m: { enabled: true, role: "support" } } });
  const revoked = [];
  const firebase = { auth: () => ({ getUser: async (uid) => ({ uid, email: `${uid}@exemplo.com` }), revokeRefreshTokens: async (uid) => revoked.push(uid) }) };
  const deps = { configuredAdminEmails: () => new Set(["dono@exemplo.com"]), configuredPrimaryAdminEmail: () => "dono@exemplo.com", today: () => "2026-12-15" };
  await team.updateTeamMember(firebase, db, OWNER, { op: "suspend", uid: "m" }, deps);
  assert.deepEqual(db.read("adminRoles/m"), { ...db.read("adminRoles/m"), enabled: false, suspended: true, role: "support" });
  assert.deepEqual(revoked, ["m"]);
  await team.updateTeamMember(firebase, db, OWNER, { op: "resume", uid: "m" }, deps);
  assert.equal(db.read("adminRoles/m").enabled, true);
  await assert.rejects(team.updateTeamMember(firebase, db, OWNER, { op: "until", uid: "m", until: "2026-12-01" }, deps), /invalid_access_until/);
  await team.updateTeamMember(firebase, db, OWNER, { op: "until", uid: "m", until: "2027-01-31" }, deps);
  assert.equal(db.read("adminRoles/m").accessUntil, "2027-01-31");
  await assert.rejects(team.updateTeamMember(firebase, db, FIN, { op: "remove", uid: "m" }, deps), /owner_required/);
  await assert.rejects(team.updateTeamMember(firebase, db, OWNER, { op: "remove", uid: "owner" }, deps), /cannot_change_owner/);
});

test("aprovação: ação coberta vira pedido; dono aprova uma única vez", async () => {
  const { db } = memoryFirestore({
    adminCharges: { c1: { source: "manual", status: "manual_pending", amountCents: 2990, uid: "u1" } },
    adminPlans: { pro: { priceCents: 2990 } },
  });
  const rules = team.normalizeTeamConfig({ approvalRules: { cancelCharge: true, planPrice: true, longAccess: true } });
  assert.equal(await team.approvalRuleFor(db, OWNER, "charge-update", { id: "c1", status: "manual_cancelled" }, rules), null, "dono não precisa pedir");
  assert.equal(await team.approvalRuleFor(db, FIN, "charge-update", { id: "c1", status: "manual_received" }, rules), null);
  assert.equal(await team.approvalRuleFor(db, FIN, "access-apply", { op: "trial", days: 30 }, rules), null);
  assert.equal(await team.approvalRuleFor(db, FIN, "access-apply", { op: "extend", days: 31 }, rules), "longAccess");
  assert.equal(await team.approvalRuleFor(db, FIN, "plan-save", { id: "pro", priceCents: 2990 }, rules), null);
  assert.equal(await team.approvalRuleFor(db, FIN, "plan-save", { id: "pro", priceCents: 3490 }, rules), "planPrice");
  const rule = await team.approvalRuleFor(db, FIN, "charge-update", { id: "c1", status: "manual_cancelled" }, rules);
  const pending = await team.requestApproval(db, FIN, "charge-update", { id: "c1", status: "manual_cancelled" }, rule);
  assert.equal(pending.pendingApproval, true);
  assert.equal(db.read("adminCharges/c1").status, "manual_pending", "nada muda antes da aprovação");
  await assert.rejects(admin.runPost({}, db, FIN, "approval-decide", { id: pending.approvalId, decision: "approve" }), /owner_required/);
  const approved = await admin.runPost({}, db, OWNER, "approval-decide", { id: pending.approvalId, decision: "approve" });
  assert.equal(approved.status, "approved");
  assert.equal(db.read("adminCharges/c1").status, "manual_cancelled");
  await assert.rejects(admin.runPost({}, db, OWNER, "approval-decide", { id: pending.approvalId, decision: "approve" }), /approval_already_decided/);
  const list = await team.listApprovals(db);
  assert.equal(list[0].status, "approved");
  assert.equal(list[0].requestedByEmail, "fin@exemplo.com");
});
