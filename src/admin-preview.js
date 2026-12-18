// ════════════════════════════════════════════════════════════════════
// PulseNote · Painel — prévia local com dados fictícios
// ────────────────────────────────────────────────────────────────────
// Só é carregado com ?designPreview=1 em localhost ou nas prévias do
// projeto (nunca no domínio oficial — ver console/core.js). Responde no lugar do
// servidor com dados INVENTADOS e simula as ações em memória, para revisar
// cada tela e fluxo sem login. Nada aqui toca dados ou pagamentos reais.
// ════════════════════════════════════════════════════════════════════

const DAY = 86400000;
const now = Date.now();
const iso = (offsetDays = 0, hour = 12) => new Date(now - offsetDays * DAY + (hour - 12) * 3600000).toISOString();
const day = (offsetDays = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(now + offsetDays * DAY));
let seed = 20261128;
const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (list) => list[Math.floor(rand() * list.length)];
const clone = (value) => JSON.parse(JSON.stringify(value));

const FIRST = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Felipe", "Gabriela", "Heitor", "Isabela", "João", "Karina", "Lucas", "Marina", "Nicolas", "Olívia", "Pedro", "Quésia", "Rafael", "Sofia", "Tiago", "Ursula", "Vitor", "Wesley", "Yasmin", "Zeca", "Beatriz", "Caio", "Débora", "Enzo", "Fernanda", "Gustavo", "Helena", "Igor", "Júlia", "Leonardo", "Manuela", "Otávio", "Paula", "Renata", "Samuel", "Talita", "Valentina", "William", "Luana", "Mateus", "Alice", "Davi", "Lorena"];
const LAST = ["Silva", "Souza", "Oliveira", "Santos", "Lima", "Costa", "Ferreira", "Almeida", "Ribeiro", "Carvalho", "Gomes", "Martins", "Araújo", "Barbosa", "Rocha", "Moura"];

const plans = [
  { id: "gratis", name: "Essencial", description: "Para organizar o dia a dia.", tagline: "Para organizar o dia a dia", priceCents: 0, billingInterval: "month", currency: "BRL", active: true, visibility: "public", accent: "slate", order: 10, highlight: false, badge: "", ctaLabel: "", trialDays: 0, yearlyPriceCents: null, stripePriceId: null, stripePriceIdYear: null, aiDailyLimit: 50,
    benefits: ["Planner, notas, finanças e metas", "Pulsinho com IA · 50 conversas/dia", "Backup e sincronização", "Lembretes no aparelho"],
    features: { whatsapp: false, aiParsing: false, reminders: true, autopilot: false, mediaRecognition: false, whatsappReminders: false, pushNotifications: true, pdfReports: false }, updatedAt: iso(12) },
  { id: "pro", name: "Pro", description: "Tudo para quem quer ir além.", tagline: "Tudo para quem quer ir além", priceCents: 2990, billingInterval: "month", currency: "BRL", active: true, visibility: "public", accent: "violet", order: 20, highlight: true, badge: "Mais popular", ctaLabel: "Assinar o Pro", trialDays: 7, yearlyPriceCents: 29900, stripePriceId: "price_demoPro", stripePriceIdYear: "price_demoProYear", aiDailyLimit: 200,
    benefits: ["Tudo do Essencial", "Pulsinho com IA · 200 conversas/dia", "Pulsinho no WhatsApp", "Lançamentos por foto, áudio e PDF", "Lembretes no WhatsApp", "Relatórios em PDF"],
    features: { whatsapp: true, aiParsing: true, reminders: true, autopilot: false, mediaRecognition: true, whatsappReminders: true, pushNotifications: true, pdfReports: true }, updatedAt: iso(3) },
  { id: "familia", name: "Família", description: "Finanças da casa, juntas.", tagline: "Finanças da casa, juntas", priceCents: 4990, billingInterval: "month", currency: "BRL", active: true, visibility: "public", accent: "green", order: 30, highlight: false, badge: "", ctaLabel: "", trialDays: 0, yearlyPriceCents: 47900, stripePriceId: "price_demoFam", stripePriceIdYear: null, aiDailyLimit: 0,
    benefits: ["Tudo do Pro", "Espaços financeiros compartilhados", "IA sem limite", "Sugestões inteligentes pelo WhatsApp", "Suporte prioritário"],
    features: { whatsapp: true, aiParsing: true, reminders: true, autopilot: true, mediaRecognition: true, whatsappReminders: true, pushNotifications: true, pdfReports: true }, updatedAt: iso(20) },
  { id: "casal", name: "Casal", description: "Finanças a dois, metas e listas juntas.", tagline: "Finanças a dois", priceCents: 3990, yearlyPriceCents: 38900, billingInterval: "month", currency: "BRL", active: true, visibility: "private", accent: "rose", order: 40, highlight: false, trialDays: 0,
    benefits: ["Tudo do Pro para duas pessoas", "Metas e listas compartilhadas"],
    features: { whatsapp: true, aiParsing: true, reminders: true, autopilot: false, mediaRecognition: true, whatsappReminders: true, pushNotifications: true, pdfReports: true }, updatedAt: iso(2) },
  { id: "parceria", name: "Parceria", description: "Cortesia para parceiros e criadores.", tagline: "Acesso cortesia", priceCents: 0, billingInterval: "month", currency: "BRL", active: true, visibility: "private", accent: "amber", order: 90, highlight: false, badge: "", ctaLabel: "", trialDays: 0, yearlyPriceCents: null, stripePriceId: null, stripePriceIdYear: null, aiDailyLimit: 0,
    benefits: ["Tudo do Família", "Acesso antecipado a novidades"],
    features: { whatsapp: true, aiParsing: true, reminders: true, autopilot: true, mediaRecognition: true, whatsappReminders: true, pushNotifications: true, pdfReports: true }, updatedAt: iso(40) },
];

// Usuários com situações variadas (plano, teste, vencido, pausado, gratuito).
const users = FIRST.map((first, index) => {
  const last = pick(LAST);
  const created = Math.round(2 + rand() * 170);
  const lastActive = rand() < 0.82 ? Math.round(rand() * Math.min(created, 25)) : null;
  const roll = rand();
  let planId = null, segment = "none", source = null, validUntil = null, status = "none", daysLeft = null;
  if (roll < 0.34) { planId = rand() < 0.75 ? "pro" : "familia"; segment = "plan"; source = rand() < 0.6 ? "stripe" : "manual"; status = "active"; if (source === "manual") { daysLeft = Math.round(rand() * 40); validUntil = day(daysLeft); } }
  else if (roll < 0.48) { planId = "pro"; segment = "trial"; source = "trial"; status = "active"; daysLeft = Math.round(rand() * 7); validUntil = day(daysLeft); }
  else if (roll < 0.55) { planId = "pro"; segment = rand() < 0.5 ? "expired" : "trial_ended"; source = segment === "trial_ended" ? "trial" : "manual"; status = "active"; daysLeft = -Math.round(1 + rand() * 20); validUntil = day(daysLeft); }
  else if (roll < 0.59) { planId = "pro"; segment = "paused"; source = "manual"; status = "paused"; }
  else if (roll < 0.61) { planId = "parceria"; segment = "plan"; source = "manual"; status = "active"; }
  const disabled = index === 17;
  return {
    uid: `demo-${String(index + 1).padStart(3, "0")}`,
    email: `${first.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}.${last.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}@exemplo.com`,
    displayName: `${first} ${last}`, photoURL: "", provider: rand() < 0.55 ? "google" : "email", emailVerified: rand() < 0.93, disabled,
    createdAt: iso(created, 9), lastSignInAt: lastActive === null ? iso(created, 10) : iso(lastActive, 20), lastActiveAt: lastActive === null ? null : iso(lastActive, 21),
    planId, planName: planId ? plans.find((plan) => plan.id === planId)?.name : null, status, source, validUntil,
    segment: disabled ? "disabled" : segment, daysLeft, pending: { count: 0, cents: 0 }, admin: index === 0,
  };
});
users[0].displayName = "Lucas Martins";
users[0].email = "lucas.martins@exemplo.com";

// Uso do app (fictício): dias ativos, aparelho, canal e áreas por pessoa.
const AREAS = ["dashboard", "planner", "notes", "finances", "profile", "settings"];
const DEVICES = ["ios", "android", "desktop"]; // mesmos valores gravados pelo servidor
for (const user of users) {
  const active = user.lastActiveAt !== null;
  const level = active ? rand() : 0;
  const days = {};
  if (active) for (let offset = 0; offset < 90; offset++) if (rand() < level * 0.7 && offset <= Math.round((now - new Date(user.createdAt).getTime()) / DAY)) days[day(-offset)] = 1 + Math.round(rand() * 9 * level);
  const lastOffset = Math.round((now - new Date(user.lastActiveAt || user.createdAt).getTime()) / DAY);
  if (active && !days[day(-lastOffset)]) days[day(-lastOffset)] = 2;
  const areaCounts = {};
  if (active) for (const area of AREAS) { const n = Math.round(rand() * 60 * level); if (n) areaCounts[area] = n; }
  Object.assign(user, {
    usageDays: days, areaCounts, firstSeenAt: active ? iso(Math.min(60, Math.round((now - new Date(user.createdAt).getTime()) / DAY)), 9) : null,
    activity14: Array.from({ length: 14 }, (_, index) => days[day(index - 13)] || 0),
    activeDays30: Object.keys(days).filter((d) => d >= day(-29)).length,
    lastDevice: active ? pick(DEVICES) : null, lastChannel: active ? (rand() < 0.3 ? "whatsapp" : "app") : null,
    lastArea: active ? pick(AREAS) : null, totalViews: Object.values(areaCounts).reduce((a, b) => a + b, 0),
    whatsappMessages: active ? Math.round(rand() * 80 * level) : 0, whatsappLinked: active && rand() < 0.5,
  });
}
const publicUser = (user) => { const { usageDays, areaCounts, firstSeenAt, ...rest } = user; return rest; };

const charges = [];
const chargeFor = (user, cents, statusName, created, due, note, extra = {}) => charges.push({ id: `chg-${charges.length + 101}`, uid: user.uid, email: user.email, amountCents: cents, status: statusName, createdAt: iso(created), dueDate: due, note, source: "manual", ...extra });
users.slice(2, 26).forEach((user, index) => {
  if (index % 3 === 0) chargeFor(user, 2990, "manual_pending", index % 5, day(index % 4 === 0 ? -3 : 5 + index), "Plano Pro · dezembro", { planId: "pro", grantDays: 30 });
  else if (index % 3 === 1) chargeFor(user, index % 2 ? 4990 : 2990, rand() < 0.85 ? "paid" : "manual_received", 3 + index, day(-index), index % 2 ? "Plano Família · novembro" : "Plano Pro · novembro", { paidAt: iso(2 + index), provider: "stripe" });
  else if (index === 5) chargeFor(user, 1990, "manual_cancelled", 22, day(-15), "Cobrança avulsa · consultoria");
});
for (const charge of charges) if (charge.status === "manual_pending") { const u = users.find((item) => item.uid === charge.uid); u.pending = { count: u.pending.count + 1, cents: u.pending.cents + charge.amountCents }; }

const config = {
  features: { whatsapp: true, aiParsing: true, reminders: true, autopilot: true, mediaRecognition: true, whatsappReminders: true, pushNotifications: true, pdfReports: true },
  maintenance: { enabled: false, message: "Estamos melhorando o PulseNote. Voltamos já!", eta: "", allowAdmins: true, startedAt: "" },
  access: { noPlan: "plan", noPlanPlanId: "gratis" },
  trial: { enabled: true, planId: "pro", days: 7, enabledAt: iso(30) },
  payment: { pixKey: "financeiro@pulsenote.example", pixHolder: "PulseNote Tecnologia", pixCity: "Sao Paulo", instructions: "Envie o comprovante pelo WhatsApp do suporte.", methods: { card: true, pix: true, boleto: false } },
  supportEmail: "suporte@pulsenote.example",
};

const admins = [
  { uid: "demo-001", email: "lucas.martins@exemplo.com", displayName: "Lucas Martins", owner: true, role: "owner", roleLabel: "Proprietário", source: "environment" },
  { uid: "demo-adm-2", email: "marina.financeiro@exemplo.com", displayName: "Marina Rocha", owner: false, role: "finance", roleLabel: "Financeiro", source: "firestore", lastSignInAt: iso(1, 15) },
  { uid: "demo-adm-3", email: "suporte.caio@exemplo.com", displayName: "Caio Lima", owner: false, role: "support", roleLabel: "Suporte", source: "firestore", lastSignInAt: iso(4, 11) },
];

const audit = [
  ["plan_saved", "pro", { planId: "pro" }, 0.08], ["access_trial", "", { email: users[5].email, planId: "pro" }, 0.3], ["manual_charge_created", "", { email: users[8].email }, 0.9],
  ["manual_charge_updated", "", { email: users[11].email, status: "manual_received" }, 1.2], ["access_extend", "", { email: users[3].email, validUntil: day(30) }, 2.1],
  ["config_updated", "global", {}, 3.4], ["admin_access_granted", "", { email: "suporte.caio@exemplo.com" }, 4], ["access_assign", "", { email: users[14].email, planId: "familia" }, 5.5],
  ["plans_reordered", "plans", {}, 6], ["maintenance_disabled", "global", {}, 9], ["maintenance_enabled", "global", {}, 9.1], ["user_disabled", "", { email: users[17].email }, 12],
].map(([action, target, details, ago], index) => ({ id: `aud-${index}`, at: iso(ago, 14), actorUid: index % 3 ? "demo-adm-2" : "demo-001", actorEmail: index % 3 ? "marina.financeiro@exemplo.com" : "lucas.martins@exemplo.com", action, target, details }));

function segments() {
  const count = (fn) => users.filter(fn).length;
  const pending = charges.filter((charge) => charge.status === "manual_pending");
  return {
    plan: count((u) => u.segment === "plan"), trial: count((u) => u.segment === "trial"), none: count((u) => u.segment === "none"),
    paused: count((u) => ["paused", "cancelled"].includes(u.segment)), expired: count((u) => ["expired", "trial_ended"].includes(u.segment)),
    disabled: count((u) => u.segment === "disabled"),
    expiringSoon: count((u) => u.segment === "plan" && u.daysLeft !== null && u.daysLeft <= 7),
    trialEndingSoon: count((u) => u.segment === "trial" && u.daysLeft !== null && u.daysLeft <= 3),
    pendingCharges: pending.length, pendingCents: pending.reduce((sum, c) => sum + c.amountCents, 0),
    overdueCharges: pending.filter((c) => c.dueDate && c.dueDate < day(0)).length,
  };
}

const integrations = {
  integrations: [
    { id: "firebase", label: "Firebase", configured: true, detail: "Credenciais do servidor" },
    { id: "whatsapp", label: "WhatsApp", configured: true, detail: "Webhook ativo", lastEventAt: iso(0.02), recentFailures: 1 },
    { id: "gemini", label: "Gemini", configured: true, detail: "Interpretação de texto" },
    { id: "web-search", label: "Pesquisa na internet", configured: true, detail: "Pulsinho pesquisa qualquer assunto: Vercel AI Gateway (Parallel), Google (Gemini) e Google Notícias. Use “Testar pesquisa” abaixo para ver cada uma." },
    { id: "ai-gateway", label: "Pulsinho GPT / Claude", configured: true, detail: "Modelos OpenAI e Anthropic configurados via Vercel AI Gateway" },
    { id: "qstash", label: "QStash / lembretes", configured: true, detail: "Execução a cada 5 min", lastRunAt: iso(0.004), runStatus: "ok" },
    { id: "stripe", label: "Stripe Billing", configured: false, detail: "Defina STRIPE_SECRET_KEY e STRIPE_WEBHOOK_SECRET na Vercel para ativar cobranças automáticas" },
  ],
  reminderDeliveries: users.slice(0, 7).map((user, index) => ({ id: `rd${index}`, uid: user.uid, channel: index % 3 ? "whatsapp" : "push", notificationKey: ["Pagar boleto da internet", "Reunião às 15h", "Meta de economia", "Tomar remédio", "Revisar orçamento", "Aniversário da Ana", "Fatura do cartão"][index], status: index === 4 ? "failed" : "accepted", attemptedAt: iso(index * 0.1), providerStatus: index === 4 ? "failed" : ["delivered", "read", "sent"][index % 3], providerUpdatedAt: iso(index * 0.1), error: index === 4 ? "Número sem WhatsApp" : null })),
  note: "Prévia local: integrações e entregas fictícias.",
};

function dashboard() {
  const accountsByDay = Array.from({ length: 90 }, (_, index) => {
    const offset = 89 - index;
    return { date: day(-offset), total: users.filter((u) => new Date(u.createdAt).getTime() <= now - offset * DAY).length };
  });
  const lastAccessByDay = Array.from({ length: 30 }, (_, index) => {
    const offset = 29 - index;
    return { date: day(-offset), users: users.filter((u) => u.lastActiveAt && Math.round((now - new Date(u.lastActiveAt).getTime()) / DAY) === offset).length };
  });
  const active = users.filter((u) => ["plan"].includes(u.segment) && u.planId);
  const byPlan = new Map();
  for (const user of active) byPlan.set(user.planId, (byPlan.get(user.planId) || 0) + 1);
  const planBreakdown = [...byPlan.entries()].map(([planId, count]) => { const plan = plans.find((p) => p.id === planId); return { planId, name: plan?.name || planId, count, monthlyCents: plan?.priceCents || 0 }; }).sort((a, b) => b.count - a.count);
  const paid = charges.filter((c) => ["paid", "manual_received"].includes(c.status));
  const since = now - 30 * DAY;
  return {
    periodDays: 30, segments: segments(),
    metrics: { users: users.length, activeUsers30d: users.filter((u) => u.lastActiveAt && new Date(u.lastActiveAt).getTime() >= since).length, activeSubscriptions: active.length,
      revenueCents30d: paid.filter((c) => new Date(c.createdAt).getTime() >= since).reduce((s, c) => s + c.amountCents, 0), revenuePrevCents30d: 21890,
      integrationsHealthy: 6, integrationsTotal: 7, usersWithSavedChanges30d: 31, whatsappReceived30d: 1284, reminderDeliveriesAccepted30d: 642,
      newUsers30d: users.filter((u) => new Date(u.createdAt).getTime() >= since).length, newUsersPrev30d: 9,
      mrrCents: planBreakdown.reduce((s, item) => s + item.count * item.monthlyCents, 0), totalTasks: 1830, totalNotes: 744, totalFinances: 3920, totalEvents: 512 },
    lastAccessByDay, accountsByDay, planBreakdown,
    integrations: integrations.integrations.map(({ id, label, configured }) => ({ id, label, configured })),
    journey: { accounts: users.length, savedData: 41, whatsappLinked: 23, remindersConfigured: 29, planAssigned: active.length },
    usageFlow: { trackedUsers: 39, topAreas: [{ key: "dashboard", count: 1820 }, { key: "finances", count: 1340 }, { key: "planner", count: 1102 }, { key: "notes", count: 760 }, { key: "settings", count: 210 }, { key: "profile", count: 168 }],
      topTransitions: [{ key: "dashboard>finances", count: 640 }, { key: "dashboard>planner", count: 512 }, { key: "planner>notes", count: 240 }] },
    recentAudit: audit.slice(0, 6),
    // Histórico diário de MRR (fictício): crescimento com pequenas quedas.
    mrrHistory: Array.from({ length: 120 }, (_, index) => {
      const offset = 119 - index, mrr = planBreakdown.reduce((s, item) => s + item.count * item.monthlyCents, 0);
      const k = 0.45 + 0.55 * (index / 119) + Math.sin(index / 6) * 0.025;
      return { day: day(-offset), mrrCents: Math.round(mrr * k), activeSubscriptions: Math.round(active.length * k), users: Math.round(users.length * (0.5 + 0.5 * index / 119)) };
    }),
    revenueByMonth: Array.from({ length: 12 }, (_, index) => {
      const date = new Date(now); date.setUTCDate(15); date.setUTCMonth(date.getUTCMonth() - (11 - index));
      const k = 0.35 + 0.65 * index / 11, pro = Math.round(26 * k) * 2990, familia = Math.round(9 * k) * 4990, avulsa = index % 4 === 1 ? 1990 : 0;
      return { month: date.toISOString().slice(0, 7), totalCents: pro + familia + avulsa, byPlan: { pro, familia, ...(avulsa ? { avulsa } : {}) } };
    }),
  };
}

// Equipe (fictícia): papéis, permissões, regras de aprovação e pedidos.
const PERMISSION_LABELS = { view: "Ver painel e números", "users.access": "Dar teste, trocar e estender plano", "users.status": "Desativar e reativar contas", "plans.manage": "Criar e editar planos", "charges.manage": "Cobranças e Pix", "config.manage": "Recursos, integrações e operação", "admins.manage": "Gerenciar equipe (só o dono)" };
const APPROVAL_RULE_LABELS = { disableAccount: "Desativar a conta de alguém", cancelCharge: "Cancelar uma cobrança", planPrice: "Mudar o preço de um plano", longAccess: "Teste ou extensão com mais de 30 dias" };
const ALL_PERMS = ["view", "users.access", "users.status", "plans.manage", "charges.manage", "config.manage"];
const team = {
  roles: {
    owner: { label: "Proprietário", permissions: [...ALL_PERMS, "admins.manage"], builtin: true, editable: false },
    admin: { label: "Administrador", permissions: [...ALL_PERMS], builtin: true, editable: true },
    finance: { label: "Financeiro", permissions: ["view", "users.access", "plans.manage", "charges.manage"], builtin: true, editable: true },
    support: { label: "Suporte", permissions: ["view", "users.access"], builtin: true, editable: true },
    viewer: { label: "Leitura", permissions: ["view"], builtin: true, editable: true },
  },
  approvalRules: { disableAccount: true, cancelCharge: false, planPrice: true, longAccess: false },
  idleMinutes: 30,
};
const approvals = [
  { id: "apr-1", status: "pending", rule: "planPrice", action: "plan-save", summary: { planId: "pro", priceCents: 3490 }, requestedAt: iso(0.1), requestedByEmail: "marina.financeiro@exemplo.com", decidedAt: null, decidedByEmail: "", error: null },
  { id: "apr-2", status: "pending", rule: "disableAccount", action: "user-update", summary: { uid: users[9].uid, email: users[9].email, disabled: true }, requestedAt: iso(0.6), requestedByEmail: "suporte.caio@exemplo.com", decidedAt: null, decidedByEmail: "", error: null },
  { id: "apr-3", status: "approved", rule: "longAccess", action: "access-apply", summary: { op: "extend", days: 60, count: 1 }, requestedAt: iso(3), requestedByEmail: "marina.financeiro@exemplo.com", decidedAt: iso(2.9), decidedByEmail: "lucas.martins@exemplo.com", error: null },
];
const adminRows = () => admins.map((admin, index) => ({ photoURL: "", status: admin.suspended ? "suspended" : admin.accessUntil && admin.accessUntil < day(0) ? "expired" : "active", accessUntil: null,
  lastPanelAt: index === 0 ? new Date(now).toISOString() : iso(index, 10 + index), lastPanelDevice: ["desktop", "ios", "android"][index % 3], ...admin, roleLabel: team.roles[admin.role]?.label || admin.role }));

// Acessos (fictícios): resumo por hora, pessoas online e registro de sessões.
const hourCurve = [1, 0, 0, 0, 0, 1, 3, 7, 11, 13, 12, 10, 12, 11, 10, 11, 12, 13, 15, 18, 20, 16, 9, 4];
function daySummary(offset, uptoHour = 23) {
  const scale = 0.8 + (offset % 3) * 0.12;
  const hours = hourCurve.map((v, h) => (h <= uptoHour ? Math.round(v * scale) : 0));
  const sessions = hours.reduce((a, b) => a + b, 0);
  return { day: day(-offset), hours, userHours: hours.map((v) => Math.ceil(v * 0.7)), views: sessions * 6, messages: Math.round(sessions * 1.4), ai: Math.round(sessions * 0.9),
    sessions, sessionSeconds: sessions * 260, uniqueUsers: Math.min(34, Math.round(sessions * 0.3)), newUsers: offset % 4 === 0 ? 2 : 1, returningUsers: Math.min(32, Math.round(sessions * 0.27)),
    devices: { ios: Math.round(sessions * 0.32), android: Math.round(sessions * 0.28), desktop: Math.round(sessions * 0.2), whatsapp: Math.round(sessions * 0.2) }, channels: { app: Math.round(sessions * 0.8), whatsapp: Math.round(sessions * 0.2) },
    areas: { dashboard: sessions * 2, finances: sessions * 2, planner: Math.round(sessions * 1.4), notes: sessions, settings: Math.round(sessions * 0.3), profile: Math.round(sessions * 0.2) } };
}
const spHour = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
const profileOf = (user) => ({ name: user.displayName, email: user.email, photoURL: "", disabled: user.disabled });
let liveLog = users.filter((u) => u.lastActiveAt).slice(0, 30).map((user, index) => {
  const start = new Date(now - (index * 23 + 4) * 60000), seconds = 30 + ((index * 97) % 900);
  return { id: `log-${index}`, uid: user.uid, startAt: start.toISOString(), lastAt: new Date(start.getTime() + seconds * 1000).toISOString(), seconds, device: user.lastDevice, channel: user.lastChannel, area: user.lastArea, views: 2 + (index % 9), online: index < 4, ...profileOf(user) };
});
let liveTicks = 0;
function liveSnapshot(cursor) {
  const nowIso = new Date().toISOString();
  liveTicks++;
  const fresh = [];
  // A cada atualização entra, de vez em quando, um acesso novo (para ver o "ao vivo").
  if (cursor && liveTicks % 2 === 0) {
    const user = users.filter((u) => u.lastActiveAt)[liveTicks % 20];
    const row = { id: `log-n${liveTicks}`, uid: user.uid, startAt: nowIso, lastAt: nowIso, seconds: 0, device: user.lastDevice, channel: user.lastChannel, area: user.lastArea, views: 1, online: true, ...profileOf(user) };
    liveLog.unshift(row); fresh.push(row);
  }
  const online = liveLog.filter((row) => row.online).slice(0, 6).map((row) => ({ uid: row.uid, area: row.area, device: row.device, channel: row.channel, sessionStartAt: row.startAt, lastSeenAt: nowIso, seconds: Math.round((Date.now() - Date.parse(row.startAt)) / 1000), name: row.name, email: row.email, photoURL: "", disabled: false }));
  return { now: nowIso, hour: spHour(), today: daySummary(0, spHour()), yesterday: daySummary(1), online, log: cursor ? fresh : liveLog.slice(0, 60), cursor: liveLog[0]?.startAt || cursor || "", incremental: Boolean(cursor) };
}
function accessStats() {
  const days = Array.from({ length: 30 }, (_, index) => daySummary(29 - index, index === 29 ? spHour() : 23));
  const merge = (key) => days.reduce((total, item) => { for (const [k, v] of Object.entries(item[key])) total[k] = (total[k] || 0) + v; return total; }, {});
  const heat = Array.from({ length: 7 }, (_, weekday) => hourCurve.map((v) => Math.round(v * (weekday >= 5 ? 2.2 : 3.4))));
  const sessions = days.reduce((a, d) => a + d.sessions, 0);
  return { today: day(0), trackingSince: day(-45),
    days: days.map((d) => ({ day: d.day, users: d.uniqueUsers, sessions: d.sessions, views: d.views, messages: d.messages, ai: d.ai, newUsers: d.newUsers, returningUsers: d.returningUsers, sessionSeconds: d.sessionSeconds })),
    dau: days[29].uniqueUsers, wau: 31, mau: 39, sessions30d: sessions, avgSessionSeconds: 260, devices: merge("devices"), channels: merge("channels"), areas: merge("areas"), heat,
    cohorts: Array.from({ length: 8 }, (_, index) => { const size = 3 + ((index * 5) % 7); return { week: day(-7 * (7 - index) - ((new Date(now).getUTCDay() + 6) % 7)), size, retained: Array.from({ length: 8 - index }, (_, w) => Math.max(0, Math.round(size * (w ? 0.75 - w * 0.08 : 1)))) }; }) };
}

function subscribersFor(planId) {
  return { active: users.filter((u) => u.planId === planId && u.segment === "plan").length, trial: users.filter((u) => u.planId === planId && u.segment === "trial").length };
}
const sortedPlans = () => [...plans].sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.priceCents - b.priceCents);
const fail = (code, status = 400) => { const error = new Error(code); error.status = status; throw error; };

export async function previewRequest(action, body, query = {}) {
  await new Promise((resolve) => setTimeout(resolve, 120 + Math.round(rand() * 160)));
  switch (action) {
    case "dashboard": return clone(dashboard());
    case "me": return { isAdmin: true, isOwner: true, uid: "demo-001", email: users[0].email, role: "owner", roleLabel: "Proprietário", permissions: ["view", "users.access", "users.status", "plans.manage", "charges.manage", "config.manage", "admins.manage"] };
    case "directory": return { users: clone(users.map(publicUser)), today: day(0), truncated: false };
    case "plans": return { plans: clone(sortedPlans().map((plan) => ({ ...plan, subscribers: subscribersFor(plan.id) }))) };
    case "settings": case "features": return { config: clone(config) };
    case "charges": return { charges: clone([...charges].sort((a, b) => b.createdAt.localeCompare(a.createdAt))), stripeConfigured: false };
    case "integrations": return clone(integrations);
    case "web-search-check": return { search: {
      checkedAt: new Date(now).toISOString(), gatewayFree: true, freeUntil: "2027-02-01T00:00:00Z", paidAllowed: true,
      providers: [
        { id: "gateway", label: "Vercel AI Gateway (Parallel)", role: "principal · grátis", configured: true, ok: true, durationMs: 7065, status: 200, error: "", reason: "", quota: "", message: "", model: "openai/gpt-5-mini" },
        { id: "gemini", label: "Google Search (Gemini)", role: "reserva 1", configured: true, ok: false, durationMs: 84, status: 429, error: "ai_rate_limited", reason: "RESOURCE_EXHAUSTED", quota: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", message: "Quota exceeded", model: "gemini-3.8-flash" },
        { id: "tavily", label: "Tavily", role: "reserva · grátis até a franquia", configured: false, ok: false, durationMs: null, status: null, error: "not_configured", reason: "", quota: "", message: "", model: "" },
        { id: "news", label: "Google Notícias", role: "última reserva · grátis", configured: true, ok: true, durationMs: 412, status: 200, error: "", reason: "", quota: "", message: "", model: "" },
      ],
    } };
    case "audit": return { events: clone(audit) };
    case "admins": return { admins: clone(adminRows()), isOwner: true, roles: clone(team.roles), permissionLabels: PERMISSION_LABELS, approvalRules: clone(team.approvalRules), approvalRuleLabels: APPROVAL_RULE_LABELS, idleMinutes: team.idleMinutes, idleOptions: [0, 15, 30, 60, 240] };
    case "live": return clone(liveSnapshot(query.cursor || ""));
    case "access-stats": return clone(accessStats());
    case "approvals": return { approvals: clone(approvals) };
    case "team-settings": {
      if (body.rolePermissions) for (const [role, perms] of Object.entries(body.rolePermissions)) if (team.roles[role]?.editable) team.roles[role].permissions = ALL_PERMS.filter((p) => p === "view" || perms.includes(p));
      if (body.createRole) { const key = `custom_${body.createRole.label.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "_").slice(0, 24) || "papel"}`; team.roles[key] = { label: body.createRole.label, permissions: ALL_PERMS.filter((p) => p === "view" || (body.createRole.permissions || []).includes(p)), builtin: false, editable: true }; }
      if (body.deleteRole && team.roles[body.deleteRole] && !team.roles[body.deleteRole].builtin) delete team.roles[body.deleteRole];
      if (body.approvalRules) Object.assign(team.approvalRules, body.approvalRules);
      if (body.idleMinutes !== undefined) team.idleMinutes = body.idleMinutes;
      return { team: clone(team), roles: clone(team.roles) };
    }
    case "team-member": {
      const admin = admins.find((a) => a.uid === body.uid) || fail("admin_not_found", 404);
      if (admin.owner) fail("owner_protected", 403);
      if (body.op === "role") admin.role = body.role;
      if (body.op === "until") admin.accessUntil = body.until || null;
      if (body.op === "suspend") admin.suspended = true;
      if (body.op === "resume") admin.suspended = false;
      if (body.op === "remove") admins.splice(admins.indexOf(admin), 1);
      audit.unshift({ id: `aud-${audit.length}`, at: new Date().toISOString(), actorEmail: users[0].email, action: `team_member_${body.op}`, target: admin.uid, details: { email: admin.email } });
      return { ok: true };
    }
    case "approval-decide": {
      const item = approvals.find((a) => a.id === body.id) || fail("approval_not_found", 404);
      if (item.status !== "pending") fail("approval_already_decided", 409);
      item.status = body.decision === "approve" ? "approved" : "rejected"; item.decidedAt = new Date().toISOString(); item.decidedByEmail = users[0].email;
      return { status: item.status, result: null };
    }
    case "user-detail": {
      const user = users.find((u) => u.uid === query.uid) || fail("user_not_found", 404);
      // Números estáveis por pessoa (não mudam a cada recarga da ficha).
      let seed = [...user.uid].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 2147483647, 7);
      const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
      const seeded = [];
      const adm = ["lucas.martins@exemplo.com", "marina.financeiro@exemplo.com"];
      if (user.source === "trial") seeded.push({ action: "access_trial", at: user.createdAt, details: { planId: user.planId, days: 7 } });
      if (user.source === "manual" && user.planId) seeded.push({ action: "access_assign", at: iso(Math.round(10 + r() * 40), 11), details: { planId: user.planId } });
      if (user.source === "manual" && user.validUntil && r() < 0.6) seeded.push({ action: "access_extend", at: iso(Math.round(1 + r() * 9), 16), details: { days: 30, validUntil: user.validUntil } });
      if (user.status === "paused") seeded.push({ action: "access_pause", at: iso(Math.round(1 + r() * 5), 15), details: {} });
      if (user.disabled) seeded.push({ action: "user_disabled", at: iso(2, 10), details: {} });
      const history = [...audit.filter((e) => e.target === user.uid), ...seeded.map((e, i) => ({ id: `h-${i}`, actorEmail: adm[i % 2], ...e }))]
        .sort((a, b) => String(b.at).localeCompare(String(a.at)));
      return { user: clone(publicUser(user)), entitlement: user.planId ? { planId: user.planId, status: user.status, source: user.source, validUntil: user.validUntil, trialStartedAt: user.source === "trial" ? user.createdAt : undefined } : null,
        activity: { tasks: Math.round(r() * 90), notes: Math.round(r() * 40), events: Math.round(r() * 25), habits: Math.round(r() * 6), finances: Math.round(r() * 160) },
        whatsappLinked: r() < 0.5, whatsappReminderEnabled: r() < 0.4, pushEnabled: r() < 0.6, lastActiveAt: user.lastActiveAt, lastArea: ["dashboard", "finances", "planner", "notes"][Math.floor(r() * 4)],
        aiToday: Math.round(r() * 12), history: clone(history), charges: clone(charges.filter((c) => c.uid === user.uid)),
        activity90: clone(user.usageDays), areaCounts: clone(user.areaCounts), firstSeenAt: user.firstSeenAt, totalViews: user.totalViews,
        lastDevice: user.lastDevice, lastChannel: user.lastChannel, whatsappMessages: user.whatsappMessages,
        sessions: Object.keys(user.usageDays).sort().reverse().slice(0, 12).map((d, i) => { const start = new Date(`${d}T${String(8 + Math.floor(r() * 13)).padStart(2, "0")}:${String(Math.floor(r() * 60)).padStart(2, "0")}:00-03:00`); const seconds = 40 + Math.round(r() * 900);
          return { id: `s-${user.uid}-${i}`, startAt: start.toISOString(), lastAt: new Date(start.getTime() + seconds * 1000).toISOString(), seconds, device: i % 4 ? user.lastDevice : pick(DEVICES), channel: user.lastChannel === "whatsapp" && i % 2 ? "whatsapp" : "app", area: pick(AREAS), open: false }; }) };
    }
    case "plan-save": {
      const existing = plans.find((p) => p.id === body.id);
      const next = { ...(existing || {}), ...clone(body), currency: "BRL", updatedAt: new Date().toISOString() };
      if (existing) Object.assign(existing, next); else plans.push(next);
      audit.unshift({ id: `aud-${audit.length}`, at: new Date().toISOString(), actorEmail: users[0].email, action: "plan_saved", target: body.id, details: {} });
      return { plan: clone(next) };
    }
    case "plan-order": {
      (body.ids || []).forEach((id, index) => { const plan = plans.find((p) => p.id === id); if (plan) plan.order = (index + 1) * 10; });
      audit.unshift({ id: `aud-${audit.length}`, at: new Date().toISOString(), actorEmail: users[0].email, action: "plans_reordered", target: "plans", details: {} });
      return { order: body.ids.map((id, index) => ({ id, order: (index + 1) * 10 })) };
    }
    case "access-apply": {
      const applied = [];
      for (const uid of body.uids || []) {
        const user = users.find((u) => u.uid === uid);
        if (!user) continue;
        if (body.op === "assign") Object.assign(user, { planId: body.planId, planName: plans.find((p) => p.id === body.planId)?.name, segment: "plan", status: "active", source: "manual", validUntil: body.validUntil || null, daysLeft: null });
        if (body.op === "trial") Object.assign(user, { planId: body.planId, planName: plans.find((p) => p.id === body.planId)?.name, segment: "trial", status: "active", source: "trial", validUntil: day(body.days), daysLeft: body.days });
        if (body.op === "extend" && user.planId) { const left = Math.max(0, user.daysLeft || 0) + body.days; Object.assign(user, { validUntil: day(left), daysLeft: left, segment: user.source === "trial" ? "trial" : "plan" }); }
        if (body.op === "pause") Object.assign(user, { status: "paused", segment: "paused" });
        if (body.op === "resume") Object.assign(user, { status: "active", segment: "plan" });
        if (body.op === "remove") Object.assign(user, { planId: null, planName: null, segment: "none", status: "none", validUntil: null, daysLeft: null });
        applied.push(uid);
        audit.unshift({ id: `aud-${audit.length}`, at: new Date().toISOString(), actorUid: "demo-001", actorEmail: users[0].email, action: `access_${body.op}`, target: uid, details: { email: user.email, planId: user.planId || null, validUntil: user.validUntil || null, days: body.days || null } });
      }
      return { applied, skipped: [] };
    }
    case "charge-bulk": {
      const created = (body.uids || []).map((uid) => { const user = users.find((u) => u.uid === uid); const charge = { id: `chg-${charges.length + 101}`, uid, email: user?.email, amountCents: body.amountCents || plans.find((p) => p.id === body.planId)?.priceCents || 0, status: "manual_pending", createdAt: new Date().toISOString(), dueDate: body.dueDate, note: body.note || "Cobrança PulseNote", planId: body.planId || null, grantDays: body.grantDays || null, source: "manual" }; charges.unshift(charge); if (user) user.pending = { count: user.pending.count + 1, cents: user.pending.cents + charge.amountCents }; return { id: charge.id, uid }; });
      return { created, skipped: [] };
    }
    case "charge-update": {
      const charge = charges.find((c) => c.id === body.id) || fail("charge_not_found", 404);
      charge.status = body.status;
      const user = users.find((u) => u.uid === charge.uid);
      if (user) user.pending = { count: Math.max(0, user.pending.count - 1), cents: Math.max(0, user.pending.cents - charge.amountCents) };
      return { id: charge.id, status: charge.status, granted: body.status === "manual_received" && charge.planId ? { planId: charge.planId, validUntil: day(charge.grantDays || 30) } : null };
    }
    case "config-update": {
      if (body?.payment?.methods && !Object.values(body.payment.methods).some(Boolean)) return fail("payment_methods_empty", 400);
      for (const key of Object.keys(body || {})) config[key] = { ...(config[key] || {}), ...clone(body[key]) };
      if (body.maintenance) config.maintenance.startedAt = body.maintenance.enabled ? new Date().toISOString() : "";
      return { config: clone(config) };
    }
    case "user-update": { const user = users.find((u) => u.uid === body.uid); if (user) { user.disabled = body.disabled; user.segment = body.disabled ? "disabled" : (user.planId ? "plan" : "none"); } return { ok: true }; }
    case "admin-role-set": {
      if (body.enabled === false) { const index = admins.findIndex((a) => a.uid === body.uid); if (index >= 0) admins.splice(index, 1); }
      else if (body.email) admins.push({ uid: `demo-adm-${admins.length + 2}`, email: body.email, displayName: "", owner: false, role: body.role, source: "firestore", lastSignInAt: null });
      else { const admin = admins.find((a) => a.uid === body.uid); if (admin) admin.role = body.role; }
      return { ok: true };
    }
    default: return fail("unknown_action", 404);
  }
}

export const previewUser = {
  uid: "demo-001", email: "lucas.martins@exemplo.com", displayName: "Lucas Martins", emailVerified: true,
  getIdToken: async () => "preview",
};
