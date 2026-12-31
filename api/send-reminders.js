// api/send-reminders.js
// ============================================================
// Roda periodicamente (ver .github/workflows/send-reminders.yml) e
// replica, no servidor, as MESMAS checagens que src/notifications.js já
// faz no navegador (tarefa atrasada/vence hoje, compromisso perto da
// hora, meta quase batida, orçamento no limite) — só que aqui o
// resultado vira um PUSH (Firebase Cloud Messaging) e/ou uma mensagem de
// WhatsApp, que chegam mesmo com o app fechado.
//
// Por que não um Cron Job nativo da Vercel: o plano Hobby só permite
// 1 execução por dia (e olhe lá, só com precisão de "algum minuto dentro
// da hora marcada") — não serve pra lembrete de compromisso, que precisa
// disparar minutos antes do horário certo. Por isso o "relógio" é
// externo: o QStash chama esta rota a cada 5 minutos. O GitHub Actions
// fica disponível apenas como contingência manual.
//
// Idempotência: cada aviso sai uma única vez por "ocorrência" — resumo de
// tarefas 1x por dia (entre 8h e 22h), orçamento 1x por mês por nível, meta
// 1x ao chegar perto do alvo, lembretes com hora 1x por horário marcado.
// Tudo isso fica guardado em reminderDeliveries (fora do snapshot do app) —
// sem isso, rodar a cada 5 min mandaria a mesma notificação repetida
// sem parar.
//
// Variáveis de ambiente necessárias (Vercel > Settings > Environment
// Variables):
//   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
//     — as mesmas já usadas em api/whatsapp-webhook.js
//   REMINDERS_CRON_SECRET
//     — uma string aleatória qualquer (ex.: `openssl rand -hex 32`).
//       Mantida para o fallback atual do GitHub Actions.
//   QSTASH_CURRENT_SIGNING_KEY / QSTASH_NEXT_SIGNING_KEY
//     — chaves server-side do QStash usadas para confirmar que o POST
//       realmente veio do agendador. Nunca devem ir para o navegador.
//   QSTASH_DESTINATION_URL
//     — URL exata cadastrada no schedule, incluindo protocolo e caminho.
//   WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN
//     — as mesmas do webhook. Pra alcançar QUALQUER usuário (não só os 5
//       números de teste), o número precisa estar em modo produção
//       (verificação de negócio feita no Meta Business Manager).
//   WHATSAPP_REMINDER_TEMPLATE_NAME / WHATSAPP_REMINDER_TEMPLATE_LANG
//     — nome e idioma (ex.: "pt_BR") de um template aprovado no Meta
//       Business Manager, categoria "Utilidade", com EXATAMENTE UMA
//       variável no corpo (ex.: "🔔 PulseNote: {{1}}"). Sem essa env var,
//       o canal WhatsApp registra falha de configuração, enquanto o push
//       continua funcionando de forma independente.
// ============================================================

const { FieldValue, getFirebaseAdmin } = require("./_lib/firebaseAdmin");
const { withoutDashes } = require("./_lib/plainDash");
const { isNotificationEnabled } = require("./_lib/notificationPrefs");
const { buildBudgetAlerts, mergeBudgetAlerts, categoryName } = require("./_lib/budgetPace");
const { buildMonthlyReport, reportPlainText, shiftMonth } = require("../src/monthly-insights.js");
const { buildHabitNotifications } = require("./_lib/habitMessages");
const crypto = require("node:crypto");
const { Receiver } = require("@upstash/qstash");
const { getRuntimeConfig } = require("./_lib/adminConfig");
const { getUserEntitlements } = require("./_lib/admin");
const { META_GRAPH_VERSION } = require("./_lib/metaGraph");
const { dueRenewals } = require("./_lib/renewals");
const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

// "em 15 min", "em 2 h", "em 1 dia": o tempo que falta, em vez de "em breve".
function whenLabel(minutes, past) {
  const min = Math.round(minutes);
  if (min < -4) return `${past} há ${-min} min`;
  if (min < 1) return "agora";
  if (min < 60) return `em ${min} min`;
  if (min < 1440) return min % 60 ? `em ${Math.floor(min / 60)} h ${min % 60} min` : `em ${min / 60} h`;
  const days = Math.round(min / 1440);
  return days === 1 ? "em 1 dia" : `em ${days} dias`;
}

function validTimeZone(value) {
  if (typeof value !== "string" || !value.trim()) return DEFAULT_TIME_ZONE;
  const timeZone = value.trim();
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date(0));
    return timeZone;
  } catch {
    // Um fuso antigo/incorreto salvo por um cliente não deve interromper
    // os lembretes de todos os outros usuários nesta execução.
    return DEFAULT_TIME_ZONE;
  }
}

// The phone mirrored in userData is client-writable. Only the server-owned
// whatsappLinks index proves that this account linked the destination number.
async function verifiedReminderWhatsAppPhone(db, uid, phone) {
  if (typeof uid !== "string" || !uid || typeof phone !== "string" || !/^\d{8,15}$/.test(phone)) return null;
  const link = await db.collection("whatsappLinks").doc(phone).get();
  return link.exists && link.data()?.uid === uid ? phone : null;
}

// Cooldown (em horas) até poder notificar de novo o MESMO tipo de aviso
// pro MESMO usuário. 0 = avisa só uma vez e nunca mais repete (é o caso
// de eventos: são pontuais, não faz sentido lembrar de novo depois que
// já avisou que está perto).
// Anti-spam (19/11/2026): antes "atrasadas" repetia a cada 4 h, "hoje" e
// "orçamento" a cada 6 h e "meta quase lá" a cada 12 h — em push E WhatsApp.
// Agora cada aviso tem uma "ocorrência" (dia, mês ou alvo da meta) e sai UMA
// vez por ocorrência: resumo de tarefas 1x por dia, orçamento 1x por mês por
// nível, hábito 1x por dia. Lembretes com hora marcada
// (tarefa/compromisso) continuam exatamente como a pessoa configurou.
const COOLDOWN_HOURS = {
  tasksOverdue: 0,
  tasksToday: 0,
  event: 0,
  financeWarning: 0,
  financeCritical: 0,
};

function cooldownHoursFor(key) {
  if (key.startsWith("planRenewal")) return 0;
  if (key.startsWith("task_") || key.startsWith("budget") || key === "monthlyReport" || key.startsWith("habit")) return 0;
  if (key.startsWith("event_")) return COOLDOWN_HOURS.event;
  return COOLDOWN_HOURS[key] ?? 24;
}

// Avisos de resumo (não têm hora marcada pela pessoa) só saem entre 8h e
// 22h no fuso dela — nada de "tarefas atrasadas" de madrugada.
const DIGEST_START_HOUR = 8;
const DIGEST_END_HOUR = 22;
function isTimedReminder(key) {
  return /^(task_|event_|habit_)/.test(String(key || ""));
}
function digestWindowOpen(now, timeZone) {
  const { hour } = partsInTimeZone(now, timeZone);
  return hour >= DIGEST_START_HOUR && hour < DIGEST_END_HOUR;
}

// "Atrasadas" e "para hoje" viram um único aviso de tarefas do dia.
function bundleDailyTasks(notifications) {
  const overdue = notifications.find((n) => n.key === "tasksOverdue");
  const today = notifications.find((n) => n.key === "tasksToday");
  if (!overdue || !today) return notifications;
  const merged = {
    ...overdue,
    title: "Suas tarefas de hoje",
    body: `${overdue.body} ${today.body}`,
    plain: `${overdue.plain} Além disso, ${today.plain}`,
    itemId: null,
  };
  return notifications.filter((n) => n !== today).map((n) => (n === overdue ? merged : n));
}

// Datas de tarefas e compromissos são criadas no fuso local da pessoa.
// A function da Vercel, porém, roda em UTC. Não podemos passar uma string
// "2026-09-10T09:00" para new Date() e tratá-la como Brasil, porque no
// servidor ela vira 09:00 UTC (três horas antes em São Paulo).
function partsInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: value("year"), month: value("month"), day: value("day"), hour: value("hour"), minute: value("minute"), second: value("second") };
}

function todayInTimeZone(date, timeZone = DEFAULT_TIME_ZONE) {
  const { year, month, day } = partsInTimeZone(date, timeZone);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function timeZoneOffsetMs(date, timeZone) {
  const parts = partsInTimeZone(date, timeZone);
  const representedAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return representedAsUtc - date.getTime();
}

function zonedDateTimeToUtc(dateIso, time, timeZone = DEFAULT_TIME_ZONE) {
  const match = String(dateIso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = String(time || "").match(/^(\d{2}):(\d{2})$/);
  if (!match || !timeMatch) return null;
  const wallClockAsUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(timeMatch[1]), Number(timeMatch[2]));
  let result = new Date(wallClockAsUtc - timeZoneOffsetMs(new Date(wallClockAsUtc), timeZone));
  // Recalcula o offset com o instante candidato. Isso também cobre regiões
  // que têm mudança de horário de verão.
  result = new Date(wallClockAsUtc - timeZoneOffsetMs(result, timeZone));
  return result;
}

// Mesmo bug de sempre com números BR (ver fixBrazilianMobileNumber em
// api/whatsapp-webhook.js): o número salvo em whatsappLinkedPhone chega
// sem o 9º dígito, e a Cloud API exige esse 9 presente pra aceitar o
// envio pro mesmo número.
function fixBrazilianMobileNumber(phone) {
  if (/^55\d{10}$/.test(phone)) {
    const ddd = phone.slice(2, 4);
    const subscriber = phone.slice(4);
    return `55${ddd}9${subscriber}`;
  }
  return phone;
}

// Mensagem "por iniciativa da empresa" (fora da janela de 24h desde a
// última mensagem do usuário) — a Meta EXIGE um template pré-aprovado
// pra isso, texto livre é bloqueado. Ver comentário no topo do arquivo.
async function sendWhatsAppReminder(phone, bodyText) {
  const templateName = process.env.WHATSAPP_REMINDER_TEMPLATE_NAME;
  if (!templateName || !process.env.WHATSAPP_ACCESS_TOKEN || !process.env.WHATSAPP_PHONE_NUMBER_ID) {
    throw new Error("whatsapp_configuration_missing");
  }
  const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: fixBrazilianMobileNumber(phone),
        type: "template",
        template: {
          name: templateName,
          language: { code: process.env.WHATSAPP_REMINDER_TEMPLATE_LANG || "pt_BR" },
          components: [{ type: "body", parameters: [{ type: "text", text: withoutDashes(bodyText) }] }],
        },
      }),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      throw new Error(`whatsapp_${res.status}_${error.error?.code || "rejected"}`);
    }
    const result = await res.json();
    if (!result.messages?.[0]?.id) throw new Error("whatsapp_missing_message_id");
    return result.messages[0].id;
  } catch (err) {
    throw err;
  }
}

// O envio de push (FCM) mora em _lib/pushSend.js, compartilhado com o
// "Enviar teste" do sininho no app.
const { sendPush, pushFailureError } = require("./_lib/pushSend");

// ── Checagens — mesma lógica de src/notifications.js, só que lendo o
//    state direto do Firestore (Admin SDK) em vez de window.PulseNoteState.
//    "plain" é a versão sem formatação/emoji, usada como {{1}} do
//    template do WhatsApp.
// Lembrete desligado: "none" (padrão dos formulários), false, ou os valores
// null/NaN que tarefas antigas com "Sem lembrete" acabaram guardando.
function reminderOff(value) {
  return value === false || value === "none" || value === null || (typeof value === "number" && Number.isNaN(value));
}

function buildNotifications(state, todayIso, now, timeZone = DEFAULT_TIME_ZONE) {
  const results = [];
  const isOpen = (item) => item.status !== "Concluida" && item.status !== "Cancelada";

  const tasks = Array.isArray(state.tasks) ? state.tasks : [];
  const overdue = tasks.filter((t) => t && isOpen(t) && !reminderOff(t.reminder) && t.dueDate && t.dueDate < todayIso);
  // Tarefas com hora própria recebem um único aviso na antecedência que a
  // pessoa escolheu. As sem hora continuam no resumo diário, para manter
  // compatibilidade com tarefas antigas e com quem só define o dia.
  const dueToday = tasks.filter((t) => t && isOpen(t) && !reminderOff(t.reminder) && t.dueDate === todayIso && !t.dueTime);
  if (overdue.length > 0) {
    results.push({
      key: "tasksOverdue",
      occurrence: todayIso,
      title: "Tarefas atrasadas",
      body: overdue.length === 1 ? `“${overdue[0].title}” está atrasada.` : `Você tem ${overdue.length} tarefas atrasadas.`,
      plain: overdue.length === 1 ? `sua tarefa “${overdue[0].title}” está atrasada.` : `você tem ${overdue.length} tarefas atrasadas.`,
      tag: "tasks-overdue",
      view: "planner",
      itemId: overdue.length === 1 ? overdue[0].id : null,
    });
  }
  if (dueToday.length > 0) {
    results.push({
      key: "tasksToday",
      occurrence: todayIso,
      title: "Tarefas para hoje",
      body: dueToday.length === 1 ? `“${dueToday[0].title}” vence hoje.` : `Você tem ${dueToday.length} tarefas vencendo hoje.`,
      plain: dueToday.length === 1 ? `sua tarefa “${dueToday[0].title}” vence hoje.` : `você tem ${dueToday.length} tarefas vencendo hoje.`,
      tag: "tasks-today",
      view: "planner",
      itemId: dueToday.length === 1 ? dueToday[0].id : null,
    });
  }

  tasks.forEach((task) => {
    if (!task || !isOpen(task) || !task.dueDate || !task.dueTime) return;
    const taskDateTime = zonedDateTimeToUtc(task.dueDate, task.dueTime, timeZone);
    if (!taskDateTime || Number.isNaN(taskDateTime.getTime())) return;
    const minutesUntil = (taskDateTime - now) / 60000;
    if (reminderOff(task.reminder)) return;
    const reminderMinutes = Number(task.reminder ?? 15);
    if (minutesUntil > -60 && minutesUntil <= reminderMinutes) {
      results.push({
        key: `task_${task.id}`,
        occurrence: `${task.dueDate}T${task.dueTime}_${reminderMinutes}`,
        title: `Tarefa ${whenLabel(minutesUntil, "venceu")}`,
        body: `“${task.title}” vence às ${task.dueTime}.`,
        plain: `sua tarefa “${task.title}” vence às ${task.dueTime}.`,
        tag: `task-${task.id}`,
        view: "planner",
        itemId: task.id,
      });
    }
  });

  (Array.isArray(state.events) ? state.events : []).forEach((event) => {
    if (!event || !event.date || !event.time || !isOpen(event) || reminderOff(event.reminder)) return;
    const eventDateTime = zonedDateTimeToUtc(event.date, event.time, timeZone);
    if (!eventDateTime || Number.isNaN(eventDateTime.getTime())) return;
    const minutesUntil = (eventDateTime - now) / 60000;
    const reminderMinutes = Number(event.reminder ?? 15);
    // A checagem roda a cada 5 min (ver .github/workflows/send-reminders.yml).
    // O mínimo acompanha a menor antecedência oferecida pela interface,
    // então “5 min antes” deixa de ser transformado silenciosamente em 15.
    // A janela de recuperação de até 60 minutos abaixo também cobre
    // atrasos/falhas pontuais do agendador; nesse caso o aviso chega tarde.
    if (minutesUntil > -60 && minutesUntil <= reminderMinutes) {
      results.push({
        key: `event_${event.id}`,
        occurrence: `${event.date}T${event.time}_${reminderMinutes}`,
        title: `Compromisso ${whenLabel(minutesUntil, "começou")}`,
        body: `“${event.title}” às ${event.time}${event.location ? " · " + event.location : ""}`,
        plain: `seu compromisso “${event.title}” é às ${event.time}${event.location ? " (" + event.location + ")" : ""}.`,
        tag: `event-${event.id}`,
        view: "planner",
        itemId: event.id,
      });
    }
  });

  const currentMonthKey = todayIso.slice(0, 7);
  const entries = (Array.isArray(state.finances) ? state.finances : [])
    .filter((f) => f && typeof f.date === "string" && f.date.startsWith(currentMonthKey));
  const receitas = entries.filter((f) => f.type === "receita").reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const despesas = entries.filter((f) => f.type === "despesa").reduce((s, f) => s + (Number(f.amount) || 0), 0);
  if (receitas > 0) {
    const usedPct = Math.round((despesas / receitas) * 100);
    if (usedPct >= 90) {
      results.push({
        key: "financeCritical",
        occurrence: currentMonthKey,
        title: "Orçamento no limite",
        body: `Você já usou ${usedPct}% das receitas deste mês.`,
        plain: `você já usou ${usedPct}% das receitas deste mês.`,
        tag: "finance-critical",
        view: "finances",
      });
    } else if (usedPct >= 70) {
      results.push({
        key: "financeWarning",
        occurrence: currentMonthKey,
        title: "Atenção ao orçamento",
        body: `Você já usou ${usedPct}% das receitas deste mês.`,
        plain: `você já usou ${usedPct}% das receitas deste mês.`,
        tag: "finance-warning",
        view: "finances",
      });
    }
  }

  // Ritmo do orçamento por categoria (sub-opção de "Alertas de gastos").
  results.push(...buildBudgetAlerts(state, todayIso));

  // Relatório do mês anterior: sai uma vez, nos 3 primeiros dias do mês
  // (se a pessoa estiver sem sinal no dia 1, ainda chega depois).
  const monthlyReport = buildMonthlyReportNotification(state, todayIso);
  if (monthlyReport) results.push(monthlyReport);

  // Hábitos: lembrete na hora escolhida (se ainda não marcou), o que falta
  // às 21h e o resumo da semana no domingo à noite.
  results.push(...buildHabitNotifications(state, todayIso, partsInTimeZone(now, timeZone)));

  return results.filter((item) => isNotificationEnabled(state.notificationPrefs, item.key));
}

function buildMonthlyReportNotification(state, todayIso) {
  if (Number(todayIso.slice(8, 10)) > 3) return null;
  const monthKey = shiftMonth(todayIso.slice(0, 7), -1);
  const report = buildMonthlyReport({
    finances: state.finances,
    finGoals: state.finGoals,
    monthKey,
    categoryName: (id) => categoryName(state, id),
  });
  if (!report || !report.ready || !report.insights.length) return null;
  const month = report.monthName.charAt(0).toUpperCase() + report.monthName.slice(1);
  return {
    key: "monthlyReport",
    occurrence: monthKey,
    title: `${month} em 3 aprendizados`,
    body: report.insights.map((item) => item.title).join(" · "),
    plain: `${reportPlainText(report)} Para não receber o relatório: Configurações › Notificações.`,
    tag: "monthly-report",
    view: "finances",
    itemId: `report:${monthKey}`,
  };
}

// Receipts live outside the app snapshot, so a stale browser cannot erase them.
// Claim each channel transactionally; simultaneous cron invocations share a lease.
function receiptRef(db, uid, notification, channel) {
  const id = crypto.createHash("sha256").update(JSON.stringify([
    uid, notification.key, notification.occurrence || "", channel,
  ])).digest("hex");
  return db.collection("reminderDeliveries").doc(id);
}

async function deliverChannel(db, uid, notification, channel, now, send) {
  const ref = receiptRef(db, uid, notification, channel);
  const leaseId = crypto.randomUUID();
  const claimed = await db.runTransaction(async (tx) => {
    const previous = (await tx.get(ref)).data() || {};
    const cooldown = cooldownHoursFor(notification.key);
    if (previous.acceptedAt && (cooldown === 0 || now - new Date(previous.acceptedAt) < cooldown * 3600000)) return false;
    if (previous.retryAfter > now.getTime()) return false;
    if (previous.leaseUntil > now.getTime()) return false;
    tx.set(ref, {
      leaseId,
      leaseUntil: now.getTime() + 300000,
      updatedAt: now.toISOString(),
      uid,
      channel,
      notificationKey: String(notification.key || "unknown").slice(0, 120),
      status: "processing",
    }, { merge: true });
    return true;
  });
  if (!claimed) return false;
  try {
    const providerMessageId = await send();
    const acceptedUpdate = { acceptedAt: now.toISOString(), updatedAt: new Date().toISOString(), status: "accepted", leaseUntil: 0, retryAfter: 0, lastError: null };
    if (channel === "whatsapp" && typeof providerMessageId === "string" && providerMessageId) {
      const providerMessageIdHash = crypto.createHash("sha256").update(providerMessageId).digest("hex");
      acceptedUpdate.providerMessageIdHash = providerMessageIdHash;
      // A confirmação da Meta pode chegar ao webhook antes de esta função
      // terminar de persistir o ID. Reconciliar o evento elimina essa corrida.
      const statusSnapshot = await db.collection("whatsappDeliveryStatuses").doc(providerMessageIdHash).get();
      if (statusSnapshot.exists) {
        const provider = statusSnapshot.data() || {};
        if (["sent", "delivered", "read", "failed"].includes(provider.providerStatus)) {
          acceptedUpdate.providerStatus = provider.providerStatus;
          acceptedUpdate.providerUpdatedAt = provider.providerUpdatedAt || acceptedUpdate.updatedAt;
          if (provider.providerStatus === "failed") {
            acceptedUpdate.status = "failed";
            acceptedUpdate.lastError = provider.providerError || "meta_delivery_failed";
          }
        }
      }
    }
    await ref.set(acceptedUpdate, { merge: true });
    return true;
  } catch (error) {
    const retryDelayMs = error.message === "whatsapp_configuration_missing"
      || /^whatsapp_(400|404)_132001$/.test(error.message)
      ? 30 * 60 * 1000
      : 0;
    await ref.set({
      leaseUntil: 0,
      status: "failed",
      lastError: error.message,
      retryAfter: retryDelayMs ? now.getTime() + retryDelayMs : 0,
      updatedAt: now.toISOString(),
    }, { merge: true });
    error.retryDeferred = retryDelayMs > 0;
    throw error;
  }
}

// Alertas de orçamento de várias categorias que ficam prontos juntos saem
// numa mensagem só, por canal. Cada categoria/nível continua com o próprio
// recibo: o que já foi avisado não volta, mesmo dentro de um grupo novo.
async function deliverBudgetAlerts(db, uid, alerts, channel, now, sendFor) {
  if (!alerts.length) return false;
  const refs = alerts.map((alert) => receiptRef(db, uid, alert, channel));
  const receipts = await Promise.all(refs.map((ref) => ref.get()));
  const pending = alerts.filter((_, i) => !(receipts[i].exists && receipts[i].data()?.acceptedAt));
  if (!pending.length) return false;
  if (pending.length === 1) return deliverChannel(db, uid, pending[0], channel, now, sendFor(pending[0]));
  const merged = mergeBudgetAlerts(pending);
  if (!(await deliverChannel(db, uid, merged, channel, now, sendFor(merged)))) return false;
  const acceptedAt = now.toISOString();
  await Promise.all(pending.map((alert) => receiptRef(db, uid, alert, channel).set({
    acceptedAt,
    updatedAt: acceptedAt,
    uid,
    channel,
    notificationKey: String(alert.key).slice(0, 120),
    status: "accepted",
    bundled: true,
    leaseUntil: 0,
    retryAfter: 0,
    lastError: null,
  }, { merge: true })));
  return true;
}

function hasValidLegacySecret(req) {
  const authHeader = req.headers.authorization || "";
  const secret = process.env.REMINDERS_CRON_SECRET;
  if (!secret) return false;
  const authBuf = Buffer.from(authHeader);
  const expectedBuf = Buffer.from(`Bearer ${secret}`);
  return authBuf.length === expectedBuf.length && crypto.timingSafeEqual(authBuf, expectedBuf);
}

async function hasValidQStashSignature(req) {
  const signature = req.headers["upstash-signature"];
  const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY;
  const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY;
  const destinationUrl = process.env.QSTASH_DESTINATION_URL;
  if (!signature || !currentSigningKey || !nextSigningKey || !destinationUrl) return false;

  const body = typeof req.body === "string"
    ? req.body
    : Buffer.isBuffer(req.body)
      ? req.body.toString("utf8")
      : req.body == null
        ? ""
        : null;
  if (body === null) return false;

  try {
    const receiver = new Receiver({ currentSigningKey, nextSigningKey });
    return await receiver.verify({ signature, body, url: destinationUrl });
  } catch (error) {
    console.warn("Assinatura do QStash rejeitada:", error?.message || error);
    return false;
  }
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json");

  const method = (req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  // GET é o fallback atual do GitHub; POST é reservado ao QStash e
  // validado pelo JWT enviado no cabeçalho Upstash-Signature.
  const isAuthorized = method === "GET"
    ? hasValidLegacySecret(req)
    : await hasValidQStashSignature(req);
  if (!isAuthorized) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const fb = getFirebaseAdmin();
  const db = fb.firestore();
  const now = new Date();
  const heartbeatRef = db.collection("systemHealth").doc("reminders");

  let checked = 0;
  let notified = 0;
  const accepted = { push: 0, whatsapp: 0 };
  let skippedNoChannel = 0;
  let skippedByPlan = 0;
  const errors = [];
  const deferredErrors = [];

  try {
    const runtime = await getRuntimeConfig(db);
    // O cron deve continuar respondendo ao QStash durante uma pausa
    // administrativa; ele simplesmente não envia mensagens nesta rodada.
    if (runtime.maintenance.enabled || !runtime.features.reminders) {
      await heartbeatRef.set({ lastRunAt: now.toISOString(), status: "skipped",
        reason: runtime.maintenance.enabled ? "maintenance" : "reminders_disabled" }, { merge: true });
      return res.status(200).json({ ok: true, skipped: runtime.maintenance.enabled ? "maintenance" : "reminders_disabled", checked: 0, notified: 0 });
    }
    const snap = await db.collection("userData").get();

    for (const docSnap of snap.docs) {
      checked++;
      const uid = docSnap.id;
      const state = docSnap.data()?.data || {};
      const timeZone = validTimeZone(state.timeZone);
      const todayIso = todayInTimeZone(now, timeZone);

      const windowOpen = digestWindowOpen(now, timeZone);
      const notifications = bundleDailyTasks(buildNotifications(state, todayIso, now, timeZone)
        .filter((n) => windowOpen || isTimedReminder(n.key)));
      if (notifications.length === 0) continue;

      const entitlement = await getUserEntitlements(db, uid);
      const planAllows = (feature) => entitlement.status === "unassigned"
        || (entitlement.status === "active" && entitlement.features[feature] === true);
      if (!planAllows("reminders")) {
        skippedByPlan++;
        continue;
      }

      const tokens = Array.isArray(state.fcmTokens) ? state.fcmTokens : [];
      let verifiedWhatsAppPhone = null;
      if (runtime.features.whatsapp && runtime.features.whatsappReminders
        && planAllows("whatsapp") && planAllows("whatsappReminders")
        && state.whatsappReminderOptIn && state.whatsappLinkedPhone) {
        try {
          verifiedWhatsAppPhone = await verifiedReminderWhatsAppPhone(db, uid, state.whatsappLinkedPhone);
        } catch (error) {
          // Fail closed for WhatsApp without interrupting push or other users.
          console.warn("Falha ao validar vínculo WhatsApp para lembrete:", error?.code || error?.name || "unknown");
          errors.push({ uid, key: "whatsapp_link", channel: "whatsapp", error: "whatsapp_link_lookup_failed" });
        }
      }
      let invalidTokens = [];
      const pushAllowed = runtime.features.pushNotifications && planAllows("pushNotifications")
        && state.appReminderOptIn !== false && tokens.length > 0;
      const senders = {
        push: (n) => async () => {
          let successes = 0, failed = 0, invalid = 0;
          const errorCodes = [];
          for (let i = 0; i < tokens.length; i += 500) {
            const result = await sendPush(fb, tokens.slice(i, i + 500), n);
            invalidTokens.push(...result.invalidTokens);
            successes += result.accepted || 0;
            failed += result.failed || 0;
            invalid += result.invalidTokens.length;
            errorCodes.push(...(result.errorCodes || []));
          }
          if (!successes) throw pushFailureError({ failed, invalid, errorCodes });
        },
        whatsapp: (n) => () => sendWhatsAppReminder(verifiedWhatsAppPhone, n.plain),
      };
      const channelNames = [...(pushAllowed ? ["push"] : []), ...(verifiedWhatsAppPhone ? ["whatsapp"] : [])];
      const budgetAlerts = notifications.filter((n) => n.budget);
      for (const n of notifications.filter((item) => !item.budget)) {
        let anyAccepted = false;
        if (!channelNames.length) skippedNoChannel++;
        for (const channel of channelNames) {
          try {
            if (await deliverChannel(db, uid, n, channel, now, senders[channel](n))) {
              accepted[channel]++;
              anyAccepted = true;
            }
          } catch (err) {
            const entry = { uid, key: n.key, channel, error: err.message };
            (err.retryDeferred ? deferredErrors : errors).push(entry);
          }
        }
        if (anyAccepted) notified++;
      }
      if (budgetAlerts.length) {
        let anyAccepted = false;
        if (!channelNames.length) skippedNoChannel++;
        for (const channel of channelNames) {
          try {
            if (await deliverBudgetAlerts(db, uid, budgetAlerts, channel, now, senders[channel])) {
              accepted[channel]++;
              anyAccepted = true;
            }
          } catch (err) {
            const entry = { uid, key: "budgetPace", channel, error: err.message };
            (err.retryDeferred ? deferredErrors : errors).push(entry);
          }
        }
        if (anyAccepted) notified++;
      }
      if (invalidTokens.length > 0) {
        await docSnap.ref.update({ "data.fcmTokens": FieldValue.arrayRemove(...invalidTokens) });
      }
    }

    // Pix não renova sozinho: aviso único 3 dias antes do vencimento.
    try {
      const renewals = await dueRenewals(db, todayInTimeZone(now, DEFAULT_TIME_ZONE));
      for (const item of renewals) {
        const userSnap = snap.docs.find((entry) => entry.id === item.uid);
        const state = userSnap?.data()?.data || {};
        const tokens = Array.isArray(state.fcmTokens) ? state.fcmTokens : [];
        const channelsFor = [];
        if (runtime.features.pushNotifications && state.appReminderOptIn !== false && tokens.length) channelsFor.push("push");
        let phone = null;
        if (runtime.features.whatsapp && state.whatsappLinkedPhone) {
          phone = await verifiedReminderWhatsAppPhone(db, item.uid, state.whatsappLinkedPhone).catch(() => null);
          if (phone) channelsFor.push("whatsapp");
        }
        let delivered = false;
        for (const channel of channelsFor) {
          try {
            const send = channel === "push"
              ? async () => {
                const result = await sendPush(fb, tokens.slice(0, 500), item.notification);
                // Mesma limpeza do laço principal: token morto sai do Firestore.
                if (result.invalidTokens?.length && userSnap?.ref) {
                  await userSnap.ref.update({ "data.fcmTokens": FieldValue.arrayRemove(...result.invalidTokens) }).catch(() => {});
                }
                if (!result.accepted) throw pushFailureError({ failed: result.failed, invalid: result.invalidTokens.length, errorCodes: result.errorCodes });
              }
              : () => sendWhatsAppReminder(phone, item.notification.plain);
            if (await deliverChannel(db, item.uid, item.notification, channel, now, send)) { accepted[channel]++; delivered = true; }
          } catch (err) {
            (err.retryDeferred ? deferredErrors : errors).push({ uid: item.uid, key: item.notification.key, channel, error: err.message });
          }
        }
        // Sem canal ligado, o aviso fica só no app (Configurações → Plano).
        if (delivered || !channelsFor.length) await item.ref.set({ remindedFor: item.record.validUntil, remindedAt: now.toISOString() }, { merge: true });
        if (delivered) notified++;
      }
    } catch (err) {
      errors.push({ uid: "-", key: "planRenewal", channel: "-", error: err.message });
    }

    if (errors.length || deferredErrors.length) {
      // Registra apenas identificadores internos e o código resumido do
      // provedor. Telefones, tokens e conteúdo dos lembretes não aparecem
      // nos logs da Vercel.
      console.error("Falhas ao enviar lembretes:", JSON.stringify({ errors, deferredErrors }));
    }
    await heartbeatRef.set({ lastRunAt: now.toISOString(),
      status: errors.length ? "error" : deferredErrors.length ? "degraded" : "ok",
      checked, notified, accepted, failures: errors.length, deferred: deferredErrors.length }, { merge: true });
    return res.status(errors.length ? 502 : 200).json({
      ok: errors.length === 0 && deferredErrors.length === 0,
      degraded: deferredErrors.length > 0,
      checked,
      notified,
      accepted,
      skippedNoChannel,
      skippedByPlan,
      errors,
      deferredErrors,
    });
  } catch (err) {
    console.error("Erro ao rodar send-reminders:", err);
    try { await heartbeatRef.set({ lastRunAt: now.toISOString(), status: "error", failures: 1 }, { merge: true }); }
    catch { /* a falha principal permanece visível no log e na resposta */ }
    return res.status(500).json({ error: "internal_error" });
  }
};

// Exportados como propriedades da function para testes determinísticos,
// sem expor nenhuma rota adicional em produção.
module.exports._test = { buildNotifications, buildMonthlyReportNotification, todayInTimeZone, zonedDateTimeToUtc, validTimeZone, verifiedReminderWhatsAppPhone, deliverChannel, deliverBudgetAlerts, sendWhatsAppReminder, sendPush, bundleDailyTasks, digestWindowOpen, isTimedReminder, cooldownHoursFor };

