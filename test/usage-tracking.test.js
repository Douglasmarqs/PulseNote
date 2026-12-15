"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  deviceFromUserAgent, planUsageUpdate, pruneDays, saoPauloParts, dailyPatch, recordUsage, SESSION_IDLE_MS,
} = require("../api/_lib/usageTracking");

const T0 = Date.parse("2026-12-15T13:00:00Z"); // 10h em São Paulo

test("aparelho vem só da categoria do User-Agent", () => {
  assert.equal(deviceFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148"), "ios");
  assert.equal(deviceFromUserAgent("Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131 Mobile"), "android");
  assert.equal(deviceFromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131"), "desktop");
  assert.equal(deviceFromUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Safari/605"), "desktop");
  assert.equal(deviceFromUserAgent(""), "other");
});

test("dia e hora seguem o fuso de São Paulo", () => {
  assert.deepEqual(saoPauloParts(new Date(T0)), { day: "2026-12-15", hour: 10 });
  assert.deepEqual(saoPauloParts(new Date("2026-12-16T02:30:00Z")), { day: "2026-12-15", hour: 23 });
});

test("primeiro acesso abre sessão, conta pessoa nova e não fecha nada", () => {
  const plan = planUsageUpdate({}, { kind: "view", area: "planner", device: "ios", channel: "app", nowMs: T0 });
  assert.equal(plan.daily.newSession, true);
  assert.equal(plan.daily.newUser, true);
  assert.equal(plan.daily.uniqueUser, true);
  assert.equal(plan.daily.returningUser, false);
  assert.equal(plan.daily.hour, 10);
  assert.equal(plan.closePrevious, null);
  assert.equal(plan.openLog.area, "planner");
  assert.equal(plan.openLog.device, "ios");
  assert.equal(plan.user.firstSeenAt, new Date(T0).toISOString());
  assert.deepEqual(plan.user.days, { "2026-12-15": 1 });
  assert.equal(plan.user.totalViews, 1);
});

test("acesso dentro de 30 min continua a sessão e soma a duração", () => {
  const first = planUsageUpdate({}, { kind: "view", area: "dashboard", device: "desktop", channel: "app", nowMs: T0 });
  const current = { ...first.user, sessionId: "s1" };
  const next = planUsageUpdate(current, { kind: "view", area: "notes", device: "desktop", channel: "app", nowMs: T0 + 5 * 60_000 });
  assert.equal(next.daily.newSession, false);
  assert.equal(next.daily.sessionSeconds, 300);
  assert.equal(next.daily.uniqueUser, false);
  assert.equal(next.openLog, null);
  assert.equal(next.user.sessionId, "s1");
  assert.equal(next.user.transitions["dashboard>notes"], 1);
  assert.equal(next.user.sessionViews, 2);
});

test("depois de 30 min parado abre sessão nova e fecha a anterior com a duração", () => {
  const current = {
    sessionId: "s1", sessionChannel: "app", sessionStartAt: new Date(T0).toISOString(),
    lastSeenAt: new Date(T0 + 600_000).toISOString(), sessionViews: 4, totalViews: 4,
    firstSeenAt: new Date(T0).toISOString(), days: { "2026-12-15": 4 }, lastArea: "notes",
  };
  const plan = planUsageUpdate(current, { kind: "view", area: "planner", device: "android", channel: "app", nowMs: T0 + 600_000 + SESSION_IDLE_MS + 1000 });
  assert.equal(plan.daily.newSession, true);
  assert.deepEqual(plan.closePrevious, { id: "s1", lastAt: current.lastSeenAt, seconds: 600, views: 4 });
  assert.equal(plan.daily.newUser, false);
  assert.equal(plan.daily.uniqueUser, false, "mesma pessoa no mesmo dia não conta duas vezes");
  assert.equal(plan.user.transitions?.["notes>planner"], undefined, "troca entre sessões não é caminho");
});

test("batida não conta visualização e é ignorada se vier cedo demais", () => {
  const current = { sessionId: "s1", sessionChannel: "app", sessionStartAt: new Date(T0).toISOString(), lastSeenAt: new Date(T0).toISOString(), days: { "2026-12-15": 1 }, totalViews: 1 };
  assert.equal(planUsageUpdate(current, { kind: "beat", area: "notes", device: "ios", channel: "app", nowMs: T0 + 30_000 }), null);
  const plan = planUsageUpdate(current, { kind: "beat", area: "notes", device: "ios", channel: "app", nowMs: T0 + 120_000 });
  assert.equal(plan.daily.views, 0);
  assert.equal(plan.daily.sessionSeconds, 120);
  assert.equal(plan.user.totalViews, undefined, "batida não mexe no total de visualizações");
});

test("mensagem pelo WhatsApp abre sessão própria do canal", () => {
  const current = { sessionId: "s1", sessionChannel: "app", sessionStartAt: new Date(T0).toISOString(), lastSeenAt: new Date(T0).toISOString(), days: { "2026-12-15": 1 }, totalViews: 1, firstSeenAt: new Date(T0).toISOString() };
  const plan = planUsageUpdate(current, { kind: "message", area: "", device: "whatsapp", channel: "whatsapp", nowMs: T0 + 60_000 });
  assert.equal(plan.daily.newSession, true);
  assert.equal(plan.daily.channel, "whatsapp");
  assert.equal(plan.daily.messages, 1);
  assert.equal(plan.user.whatsappMessages, 1);
});

test("histórico por dia guarda só os últimos 90 dias", () => {
  const kept = pruneDays({ "2026-09-16": 2, "2026-09-17": 3, "2026-12-15": 1, lixo: 9 }, "2026-12-15");
  assert.deepEqual(kept, { "2026-09-17": 3, "2026-12-15": 1 });
});

test("totais do dia usam incremento atômico", () => {
  const FieldValue = { increment: (n) => ({ inc: n }) };
  const patch = dailyPatch(FieldValue, { day: "2026-12-15", views: 1, messages: 0, area: "notes", sessionSeconds: 0, newSession: true, hour: 9, device: "ios", channel: "app", uniqueUser: true, newUser: false, returningUser: true });
  assert.deepEqual(patch.hours, { 9: { inc: 1 } });
  assert.deepEqual(patch.devices, { ios: { inc: 1 } });
  assert.deepEqual(patch.areas, { notes: { inc: 1 } });
  assert.deepEqual(patch.returningUsers, { inc: 1 });
  assert.equal(patch.newUsers, undefined);
});

function fakeFirebase(store = new Map()) {
  let auto = 0;
  const ref = (collection, id) => ({ collection, id, path: `${collection}/${id}` });
  const db = {
    collection: (name) => ({ doc: (id) => ref(name, id || `auto${++auto}`) }),
    runTransaction: async (fn) => fn({
      get: async (r) => ({ data: () => store.get(r.path) }),
      set: (r, value, options) => {
        const previous = options?.merge ? store.get(r.path) || {} : {};
        store.set(r.path, { ...previous, ...value });
      },
    }),
  };
  const firestore = () => db;
  firestore.FieldValue = { increment: (n) => ({ inc: n }) };
  return { store, firebase: { firestore } };
}

test("recordUsage grava pessoa, dia e linha da sessão sem conteúdo do usuário", async () => {
  const { store, firebase } = fakeFirebase();
  await recordUsage(firebase, { uid: "u1", kind: "view", area: "finances", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", nowMs: T0 });
  const user = store.get("adminUsage/u1");
  assert.equal(user.lastDevice, "ios");
  assert.equal(user.sessionId, "auto1");
  const log = store.get("adminAccessLog/auto1");
  assert.equal(log.uid, "u1");
  assert.equal(log.area, "finances");
  assert.equal(log.open, true);
  assert.ok(store.get("adminUsageDaily/2026-12-15"));
  const serialized = JSON.stringify([...store.values()]);
  assert.doesNotMatch(serialized, /Mozilla|iPhone OS/, "User-Agent completo nunca é gravado");
});

test("app manda batida só com a área, e o WhatsApp registra o canal", () => {
  const app = fs.readFileSync(path.join(__dirname, "../src/app.js"), "utf8");
  const beat = app.match(/function sendUsageBeat[\s\S]*?\n}/)?.[0] || "";
  assert.match(beat, /JSON\.stringify\(\{ area, beat: true \}\)/);
  assert.match(beat, /visibilityState !== "visible"/);
  const webhook = fs.readFileSync(path.join(__dirname, "../api/whatsapp-webhook.js"), "utf8");
  assert.match(webhook, /recordUsage\(fb, \{ uid, kind: "message", channel: "whatsapp" \}\)/);
});
