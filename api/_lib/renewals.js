"use strict";

// ════════════════════════════════════════════════════════════════════
// Renovação de quem paga por período (Pix ou cobrança confirmada)
// ────────────────────────────────────────────────────────────────────
// Pix não renova sozinho. Quando um pagamento libera o plano até uma data,
// guardamos esse vencimento em billingRenewals/{uid}; o send-reminders
// (a cada 5 min) avisa uma vez, 3 dias antes, por push e WhatsApp.
// ════════════════════════════════════════════════════════════════════

const REMIND_DAYS_BEFORE = 3;

function addDaysIso(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function renewalRecord(granted, charge = {}) {
  return {
    planId: granted.planId,
    validUntil: granted.validUntil,
    remindOn: addDaysIso(granted.validUntil, -REMIND_DAYS_BEFORE),
    method: charge.method || (charge.source === "manual" ? "pix_manual" : "pix"),
    interval: charge.interval || (Number(charge.grantDays) >= 365 ? "year" : "month"),
    remindedFor: null,
    updatedAt: new Date().toISOString(),
  };
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
function shortDate(iso) {
  const [, month, day] = String(iso).split("-").map(Number);
  return `${day} de ${MONTHS[month - 1] || ""}`.trim();
}

function renewalNotification(record, planName, todayIso) {
  const name = planName ? `Plano ${planName}` : "Seu plano";
  const days = Math.round((new Date(`${record.validUntil}T12:00:00Z`) - new Date(`${todayIso}T12:00:00Z`)) / 86400000);
  const when = days <= 0 ? "vence hoje" : days === 1 ? "vence amanhã" : `vence em ${days} dias (${shortDate(record.validUntil)})`;
  return {
    key: `planRenewal_${record.validUntil}`,
    title: `${name} ${when}`,
    body: "Renove por Pix em Configurações → Plano para não perder os recursos.",
    plain: `${planName ? `seu plano ${planName}` : "seu plano"} ${when}. Para renovar, abra o PulseNote em Configurações → Plano e pague o Pix do próximo período.`,
    tag: "plan-renewal",
    view: "settings",
    itemId: "billing:renew",
  };
}

// Quem precisa do aviso hoje: lembrete devido, ainda não avisado para este
// vencimento e com o mesmo vencimento ainda valendo no acesso da pessoa.
async function dueRenewals(db, todayIso) {
  const snapshot = await db.collection("billingRenewals").where("remindOn", "<=", todayIso).limit(500).get();
  const out = [];
  for (const doc of snapshot.docs) {
    const record = doc.data() || {};
    if (!record.validUntil || record.remindedFor === record.validUntil || record.validUntil < todayIso) continue;
    const entitlement = (await db.collection("adminEntitlements").doc(doc.id).get()).data() || {};
    // Trocou para cartão, foi cancelado ou já renovou: não há o que lembrar.
    if (entitlement.validUntil !== record.validUntil || (entitlement.status || "active") !== "active") {
      await doc.ref.delete().catch(() => {});
      continue;
    }
    const plan = (await db.collection("adminPlans").doc(record.planId).get()).data() || {};
    out.push({ uid: doc.id, ref: doc.ref, record, notification: renewalNotification(record, plan.name, todayIso) });
  }
  return out;
}

module.exports = { REMIND_DAYS_BEFORE, renewalRecord, renewalNotification, dueRenewals, shortDate };
