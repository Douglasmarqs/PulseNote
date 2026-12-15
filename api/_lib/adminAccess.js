"use strict";

// Leituras do painel "Acessos em tempo real". Tudo sai das coleções
// agregadas gravadas por usageTracking.js; nenhuma lê conteúdo de usuário.

const { saoPauloParts } = require("./usageTracking");

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const DAY_MS = 86400000;

function shiftDay(day, delta) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function num(value) {
  return Number(value) || 0;
}

function hoursArray(map) {
  return Array.from({ length: 24 }, (_, hour) => num(map?.[hour] ?? map?.[String(hour)]));
}

function dailySummary(data = {}) {
  return {
    day: data.day || "",
    hours: hoursArray(data.hours),
    userHours: hoursArray(data.userHours),
    views: num(data.views),
    messages: num(data.messages),
    ai: num(data.ai),
    sessions: num(data.sessions),
    sessionSeconds: num(data.sessionSeconds),
    uniqueUsers: num(data.uniqueUsers),
    newUsers: num(data.newUsers),
    returningUsers: num(data.returningUsers),
    devices: Object.fromEntries(Object.entries(data.devices || {}).map(([key, value]) => [key, num(value)])),
    channels: Object.fromEntries(Object.entries(data.channels || {}).map(([key, value]) => [key, num(value)])),
    areas: Object.fromEntries(Object.entries(data.areas || {}).map(([key, value]) => [key, num(value)])),
  };
}

// Nome e foto de cada uid, em lotes de 100 (limite do Firebase Auth).
async function profiles(firebase, uids) {
  const unique = [...new Set(uids.filter(Boolean))];
  const byUid = new Map();
  for (let index = 0; index < unique.length; index += 100) {
    const batch = unique.slice(index, index + 100).map((uid) => ({ uid }));
    const result = await firebase.auth().getUsers(batch);
    for (const user of result.users || []) {
      byUid.set(user.uid, {
        name: user.displayName || "",
        email: user.email || "",
        photoURL: /^https:\/\//.test(user.photoURL || "") ? user.photoURL : "",
        disabled: user.disabled === true,
      });
    }
  }
  return byUid;
}

function onlineRow(uid, usage, nowMs) {
  return {
    uid,
    area: usage.lastArea || "",
    device: usage.sessionDevice || usage.lastDevice || "other",
    channel: usage.sessionChannel || usage.lastChannel || "app",
    sessionStartAt: usage.sessionStartAt || usage.lastSeenAt || null,
    lastSeenAt: usage.lastSeenAt || null,
    seconds: Math.max(0, Math.round((nowMs - (Date.parse(usage.sessionStartAt || usage.lastSeenAt || "") || nowMs)) / 1000)),
  };
}

function logRow(id, data, usageByUid, nowMs) {
  const usage = usageByUid.get(data.uid);
  // Sessão ainda aberta: a duração vem do estado atual da pessoa.
  const current = data.open && usage?.sessionId === id;
  const lastAt = current ? usage.lastSeenAt : data.lastAt;
  const seconds = current
    ? Math.max(0, Math.round(((Date.parse(usage.lastSeenAt || "") || 0) - (Date.parse(data.startAt || "") || 0)) / 1000))
    : num(data.seconds);
  const online = current && nowMs - (Date.parse(usage.lastSeenAt || "") || 0) <= ONLINE_WINDOW_MS;
  return {
    id,
    uid: data.uid || "",
    startAt: data.startAt || null,
    lastAt: lastAt || null,
    seconds,
    device: data.device || "other",
    channel: data.channel || "app",
    area: data.area || "",
    views: current ? num(usage.sessionViews) : num(data.views),
    online,
  };
}

async function liveSnapshot(firebase, db, { cursor = "", nowMs = Date.now() } = {}) {
  const now = new Date(nowMs);
  const { day: today, hour } = saoPauloParts(now);
  const yesterday = shiftDay(today, -1);
  const since = new Date(nowMs - ONLINE_WINDOW_MS).toISOString();
  const safeCursor = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(cursor) ? cursor : "";
  let logQuery = db.collection("adminAccessLog").orderBy("startAt", "desc");
  if (safeCursor) logQuery = logQuery.where("startAt", ">", safeCursor);
  const [onlineSnap, todaySnap, yesterdaySnap, logSnap] = await Promise.all([
    db.collection("adminUsage").where("lastSeenAt", ">=", since).limit(300).get(),
    db.collection("adminUsageDaily").doc(today).get(),
    db.collection("adminUsageDaily").doc(yesterday).get(),
    logQuery.limit(safeCursor ? 40 : 60).get(),
  ]);
  const usageByUid = new Map(onlineSnap.docs.map((entry) => [entry.id, entry.data() || {}]));
  // Linhas ainda abertas de quem já saiu: lê o estado atual para a duração.
  const missing = [...new Set(logSnap.docs.map((entry) => entry.data() || {})
    .filter((data) => data.open && data.uid && !usageByUid.has(data.uid)).map((data) => data.uid))];
  if (missing.length && typeof db.getAll === "function") {
    const docs = await db.getAll(...missing.map((uid) => db.collection("adminUsage").doc(uid)));
    for (const entry of docs) if (entry.exists) usageByUid.set(entry.id, entry.data() || {});
  }
  const online = onlineSnap.docs.map((entry) => onlineRow(entry.id, entry.data() || {}, nowMs))
    .sort((a, b) => String(b.sessionStartAt || "").localeCompare(String(a.sessionStartAt || "")));
  const log = logSnap.docs.map((entry) => logRow(entry.id, entry.data() || {}, usageByUid, nowMs));
  const people = await profiles(firebase, [...online.map((row) => row.uid), ...log.map((row) => row.uid)]);
  const withProfile = (row) => ({ ...row, ...(people.get(row.uid) || { name: "", email: "", photoURL: "", disabled: false }) });
  return {
    now: now.toISOString(),
    hour,
    today: dailySummary(todaySnap.exists ? todaySnap.data() : { day: today }),
    yesterday: dailySummary(yesterdaySnap.exists ? yesterdaySnap.data() : { day: yesterday }),
    online: online.map(withProfile),
    log: log.map(withProfile),
    cursor: log[0]?.startAt || safeCursor || "",
    incremental: Boolean(safeCursor),
  };
}

function weekStart(day) {
  const date = new Date(`${day}T12:00:00Z`);
  const offset = (date.getUTCDay() + 6) % 7; // segunda-feira
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

// Retenção por semana de chegada: das pessoas que chegaram na semana X,
// quantas voltaram em cada semana seguinte (dias ativos guardados por pessoa).
function weeklyCohorts(usages, today, weeks = 8) {
  const thisWeek = weekStart(today);
  const cohorts = [];
  for (let index = weeks - 1; index >= 0; index--) {
    const start = shiftDay(thisWeek, -7 * index);
    cohorts.push({ week: start, size: 0, retained: Array.from({ length: index + 1 }, () => 0) });
  }
  const byWeek = new Map(cohorts.map((cohort) => [cohort.week, cohort]));
  for (const usage of usages) {
    const first = String(usage.firstSeenAt || "").slice(0, 10);
    if (!first || usage.firstSeenLegacy) continue;
    const cohort = byWeek.get(weekStart(saoPauloParts(new Date(usage.firstSeenAt)).day));
    if (!cohort) continue;
    cohort.size++;
    const activeWeeks = new Set(Object.keys(usage.days || {}).map(weekStart));
    cohort.retained.forEach((_, offset) => {
      if (activeWeeks.has(shiftDay(cohort.week, 7 * offset))) cohort.retained[offset]++;
    });
  }
  return cohorts;
}

async function accessStats(firebase, db, { nowMs = Date.now() } = {}) {
  const { day: today } = saoPauloParts(new Date(nowMs));
  const days = Array.from({ length: 30 }, (_, index) => shiftDay(today, index - 29));
  const refs = days.map((day) => db.collection("adminUsageDaily").doc(day));
  const since90 = new Date(nowMs - 90 * DAY_MS).toISOString();
  const [dailyDocs, usageSnap, firstDaily] = await Promise.all([
    typeof db.getAll === "function" ? db.getAll(...refs) : Promise.all(refs.map((ref) => ref.get())),
    db.collection("adminUsage").where("lastSeenAt", ">=", since90).limit(5000).get(),
    db.collection("adminUsageDaily").orderBy("day", "asc").limit(1).get(),
  ]);
  const daily = dailyDocs.map((entry, index) => dailySummary(entry.exists ? entry.data() : { day: days[index] }))
    .map((summary, index) => ({ ...summary, day: days[index] }));
  const sum = (key) => daily.reduce((total, item) => total + item[key], 0);
  const merge = (key) => daily.reduce((total, item) => {
    for (const [name, value] of Object.entries(item[key])) total[name] = (total[name] || 0) + value;
    return total;
  }, {});
  const usages = usageSnap.docs.map((entry) => entry.data() || {});
  const activeWithin = (count) => {
    const from = shiftDay(today, -(count - 1));
    return usages.filter((usage) => Object.entries(usage.days || {}).some(([day]) => day >= from && day <= today)).length;
  };
  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const item of daily) {
    const weekday = (new Date(`${item.day}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = segunda
    item.hours.forEach((value, hour) => { heat[weekday][hour] += value; });
  }
  const sessions = sum("sessions");
  const trackingSince = firstDaily.docs[0]?.data()?.day || null;
  return {
    today,
    trackingSince,
    days: daily.map((item) => ({ day: item.day, users: item.uniqueUsers, sessions: item.sessions, views: item.views,
      messages: item.messages, ai: item.ai, newUsers: item.newUsers, returningUsers: item.returningUsers, sessionSeconds: item.sessionSeconds })),
    dau: daily[daily.length - 1].uniqueUsers,
    wau: activeWithin(7),
    mau: activeWithin(30),
    sessions30d: sessions,
    avgSessionSeconds: sessions ? Math.round(sum("sessionSeconds") / sessions) : 0,
    devices: merge("devices"),
    channels: merge("channels"),
    areas: merge("areas"),
    heat,
    cohorts: weeklyCohorts(usages, today),
  };
}

// Atividade dos últimos N dias de uma pessoa (para a coluna "14 dias").
function recentActivity(usage, today, count = 14) {
  return Array.from({ length: count }, (_, index) => num(usage?.days?.[shiftDay(today, index - (count - 1))]));
}

module.exports = { ONLINE_WINDOW_MS, shiftDay, dailySummary, liveSnapshot, accessStats, weeklyCohorts, recentActivity, weekStart };
