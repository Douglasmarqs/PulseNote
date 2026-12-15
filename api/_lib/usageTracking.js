"use strict";

// Registro agregado de acessos para o painel de administração.
//
// Guarda somente metadados operacionais: quando a pessoa usou o PulseNote,
// por qual canal (app ou WhatsApp), em que tipo de aparelho (categoria tirada
// do User-Agent: iPhone, Android ou computador) e qual área abriu. Nunca grava
// conteúdo, endereço IP, cidade ou o User-Agent completo.
//
// Coleções:
// - adminUsage/{uid}        estado atual da pessoa (sessão aberta, dias ativos)
// - adminUsageDaily/{dia}   totais do dia em São Paulo (por hora, aparelho, canal)
// - adminAccessLog/{auto}   uma linha por sessão (início, fim, duração)

const { FieldValue: AdminFieldValue } = require("./firebaseAdmin");

const SESSION_IDLE_MS = 30 * 60 * 1000;
const BEAT_MIN_INTERVAL_MS = 60 * 1000;
const DAYS_KEPT = 90;
const AREAS = ["dashboard", "planner", "notes", "finances", "autopilot", "profile", "settings"];
const DEVICES = ["ios", "android", "desktop", "whatsapp", "other"];
const CHANNELS = ["app", "whatsapp"];

const spFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Sao_Paulo",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

function saoPauloParts(date = new Date()) {
  const parts = spFormatter.formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value || "00";
  return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) % 24 };
}

function deviceFromUserAgent(userAgent) {
  const ua = String(userAgent || "");
  if (!ua) return "other";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile\//i.test(ua))) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Windows|Macintosh|Mac OS X|Linux|CrOS/i.test(ua)) return "desktop";
  return "other";
}

function pruneDays(days, today) {
  const cutoff = new Date(`${today}T12:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - (DAYS_KEPT - 1));
  const limit = cutoff.toISOString().slice(0, 10);
  const kept = {};
  for (const [day, count] of Object.entries(days || {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day >= limit) kept[day] = Number(count) || 0;
  }
  return kept;
}

// Calcula o que muda a partir do estado anterior. Função pura, testável.
// kind: "view" (abriu uma área), "beat" (app aberto e visível) ou
// "message" (mensagem recebida pelo WhatsApp).
function planUsageUpdate(current, { kind, area, device, channel, nowMs }) {
  const now = new Date(nowMs);
  const nowIso = now.toISOString();
  const { day, hour } = saoPauloParts(now);
  const lastMs = Date.parse(current?.lastSeenAt || "") || 0;
  const sinceLast = lastMs ? nowMs - lastMs : Infinity;
  const sameChannel = (current?.sessionChannel || "app") === channel;
  const sessionOpen = Boolean(current?.sessionId) && sinceLast <= SESSION_IDLE_MS && sameChannel;

  // Batidas muito próximas não geram escrita nenhuma.
  if (kind === "beat" && sessionOpen && sinceLast < BEAT_MIN_INTERVAL_MS) return null;

  const isView = kind === "view";
  const isMessage = kind === "message";
  const newSession = !sessionOpen;
  const days = pruneDays(current?.days, day);
  const firstActivityToday = !Object.hasOwn(current?.days || {}, day);
  const isNewPerson = !current?.firstSeenAt && !(Number(current?.totalViews) > 0);
  days[day] = (days[day] || 0) + (isView || isMessage ? 1 : 0);

  const sessionStartMs = newSession ? nowMs : (Date.parse(current.sessionStartAt || "") || nowMs);
  const addSeconds = newSession ? 0 : Math.max(0, Math.round(sinceLast / 1000));

  const user = {
    lastSeenAt: nowIso,
    lastDevice: device,
    lastChannel: channel,
    firstSeenAt: current?.firstSeenAt || nowIso,
    // Quem já usava antes deste registro não entra nas turmas de chegada.
    ...(!current?.firstSeenAt && !isNewPerson ? { firstSeenLegacy: true } : {}),
    days,
    sessionId: newSession ? null : current.sessionId,
    sessionStartAt: new Date(sessionStartMs).toISOString(),
    sessionChannel: channel,
    sessionDevice: device,
    sessionViews: newSession ? (isView || isMessage ? 1 : 0) : (Number(current.sessionViews) || 0) + (isView || isMessage ? 1 : 0),
  };
  if (isView) {
    const previousArea = AREAS.includes(current?.lastArea) ? current.lastArea : "";
    const areaCounts = { ...(current?.areaCounts || {}) };
    areaCounts[area] = (Number(areaCounts[area]) || 0) + 1;
    const transitions = { ...(current?.transitions || {}) };
    if (previousArea && previousArea !== area && !newSession) {
      const key = `${previousArea}>${area}`;
      transitions[key] = (Number(transitions[key]) || 0) + 1;
    }
    Object.assign(user, { lastArea: area, totalViews: (Number(current?.totalViews) || 0) + 1, areaCounts, transitions });
  } else if (kind === "beat" && AREAS.includes(area)) {
    user.lastArea = area;
  }
  if (isMessage) user.whatsappMessages = (Number(current?.whatsappMessages) || 0) + 1;

  const daily = {
    day,
    views: isView ? 1 : 0,
    messages: isMessage ? 1 : 0,
    area: isView ? area : "",
    sessionSeconds: addSeconds,
    newSession,
    hour,
    device,
    channel,
    uniqueUser: firstActivityToday,
    newUser: isNewPerson,
    returningUser: firstActivityToday && !isNewPerson,
  };

  // Sessão anterior encerrada: fecha a linha do registro com a duração final.
  const closePrevious = newSession && current?.sessionId ? {
    id: current.sessionId,
    lastAt: current.lastSeenAt || nowIso,
    seconds: Math.max(0, Math.round(((Date.parse(current.lastSeenAt || "") || 0) - (Date.parse(current.sessionStartAt || "") || 0)) / 1000)),
    views: Number(current.sessionViews) || 0,
  } : null;

  const openLog = newSession ? {
    startAt: nowIso,
    lastAt: nowIso,
    day,
    hour,
    device,
    channel,
    area: isView || kind === "beat" ? (AREAS.includes(area) ? area : "") : "",
    seconds: 0,
    views: user.sessionViews,
    open: true,
  } : null;

  return { user, daily, closePrevious, openLog };
}

function dailyPatch(FieldValue, daily) {
  const inc = (value) => FieldValue.increment(value);
  const patch = { day: daily.day, updatedAt: new Date().toISOString() };
  if (daily.views) patch.views = inc(daily.views);
  if (daily.messages) patch.messages = inc(daily.messages);
  if (daily.area) patch.areas = { [daily.area]: inc(1) };
  if (daily.sessionSeconds) patch.sessionSeconds = inc(daily.sessionSeconds);
  if (daily.newSession) {
    patch.sessions = inc(1);
    patch.hours = { [String(daily.hour)]: inc(1) };
    patch.devices = { [daily.device]: inc(1) };
    patch.channels = { [daily.channel]: inc(1) };
  }
  if (daily.uniqueUser) {
    patch.uniqueUsers = inc(1);
    patch.userHours = { [String(daily.hour)]: inc(1) };
  }
  if (daily.newUser) patch.newUsers = inc(1);
  if (daily.returningUser) patch.returningUsers = inc(1);
  return patch;
}

async function recordUsage(firebase, { uid, kind = "view", area = "", userAgent = "", channel = "app", nowMs = Date.now() }) {
  if (!uid) return null;
  const db = firebase.firestore();
  const FieldValue = firebase.firestore.FieldValue || AdminFieldValue;
  const safeChannel = CHANNELS.includes(channel) ? channel : "app";
  const device = safeChannel === "whatsapp" ? "whatsapp" : deviceFromUserAgent(userAgent);
  const userRef = db.collection("adminUsage").doc(uid);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(userRef);
    const current = snapshot.data() || {};
    const plan = planUsageUpdate(current, { kind, area, device, channel: safeChannel, nowMs });
    if (!plan) return null;
    const logs = db.collection("adminAccessLog");
    if (plan.closePrevious) {
      const { id, ...closed } = plan.closePrevious;
      tx.set(logs.doc(id), { ...closed, open: false }, { merge: true });
    }
    if (plan.openLog) {
      const logRef = logs.doc();
      plan.user.sessionId = logRef.id;
      tx.set(logRef, { uid, ...plan.openLog });
    }
    // Sem merge: os mapas (dias, áreas) precisam ser substituídos inteiros
    // para que dias antigos realmente saiam do documento.
    tx.set(userRef, { ...current, ...plan.user });
    tx.set(db.collection("adminUsageDaily").doc(plan.daily.day), dailyPatch(FieldValue, plan.daily), { merge: true });
    return plan;
  });
}

module.exports = {
  AREAS,
  DEVICES,
  CHANNELS,
  SESSION_IDLE_MS,
  DAYS_KEPT,
  saoPauloParts,
  deviceFromUserAgent,
  pruneDays,
  planUsageUpdate,
  dailyPatch,
  recordUsage,
};
