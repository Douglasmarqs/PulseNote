"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { liveSnapshot, accessStats, weeklyCohorts, recentActivity, dailySummary, weekStart } = require("../api/_lib/adminAccess");

const NOW = Date.parse("2026-12-15T15:00:00Z"); // 12h em São Paulo

function fakeDb(collections) {
  const docSnap = (name, id) => {
    const data = collections[name]?.[id];
    return { id, exists: data !== undefined, data: () => data };
  };
  const query = (name, filters = [], order = null, max = Infinity) => ({
    where: (field, op, value) => query(name, [...filters, [field, op, value]], order, max),
    orderBy: (field, dir = "asc") => query(name, filters, [field, dir], max),
    limit: (n) => query(name, filters, order, n),
    get: async () => {
      let rows = Object.entries(collections[name] || {}).map(([id, data]) => ({ id, data }));
      for (const [field, op, value] of filters) {
        rows = rows.filter(({ data }) => (op === ">=" ? data[field] >= value : op === ">" ? data[field] > value : data[field] === value));
      }
      if (order) rows.sort((a, b) => String(a.data[order[0]]).localeCompare(String(b.data[order[0]])) * (order[1] === "desc" ? -1 : 1));
      return { docs: rows.slice(0, max).map(({ id, data }) => ({ id, exists: true, data: () => data })) };
    },
  });
  return {
    collection: (name) => ({
      ...query(name),
      doc: (id) => ({ name, id, get: async () => docSnap(name, id) }),
    }),
    getAll: async (...refs) => refs.map((ref) => docSnap(ref.name, ref.id)),
  };
}

const firebase = {
  auth: () => ({
    getUsers: async (ids) => ({ users: ids.map(({ uid }) => ({ uid, displayName: `Pessoa ${uid}`, email: `${uid}@exemplo.com`, photoURL: "http://inseguro" })) }),
  }),
};

test("ao vivo: online, horas de hoje e ontem, últimas sessões com duração", async () => {
  const db = fakeDb({
    adminUsage: {
      a: { lastSeenAt: "2026-12-15T14:58:00Z", lastArea: "finances", sessionDevice: "ios", sessionChannel: "app", sessionStartAt: "2026-12-15T14:40:00Z", sessionId: "l2", sessionViews: 5 },
      b: { lastSeenAt: "2026-12-15T13:00:00Z", sessionId: "l1", sessionStartAt: "2026-12-15T12:50:00Z", sessionViews: 2 },
    },
    adminUsageDaily: {
      "2026-12-15": { day: "2026-12-15", hours: { 9: 2, 11: 3 }, uniqueUsers: 4, views: 20 },
      "2026-12-14": { day: "2026-12-14", hours: { 20: 7 } },
    },
    adminAccessLog: {
      l1: { uid: "b", startAt: "2026-12-15T12:50:00Z", lastAt: "2026-12-15T12:50:00Z", device: "android", channel: "app", area: "notes", open: true },
      l2: { uid: "a", startAt: "2026-12-15T14:40:00Z", lastAt: "2026-12-15T14:40:00Z", device: "ios", channel: "app", area: "planner", open: true },
      l0: { uid: "b", startAt: "2026-12-14T10:00:00Z", lastAt: "2026-12-14T10:12:00Z", seconds: 720, device: "whatsapp", channel: "whatsapp", open: false },
    },
  });
  const live = await liveSnapshot(firebase, db, { nowMs: NOW });
  assert.equal(live.hour, 12);
  assert.deepEqual(live.online.map((row) => row.uid), ["a"]);
  assert.equal(live.online[0].area, "finances");
  assert.equal(live.online[0].seconds, 20 * 60);
  assert.equal(live.online[0].photoURL, "", "foto sem https não passa");
  assert.equal(live.today.hours[11], 3);
  assert.equal(live.yesterday.hours[20], 7);
  assert.deepEqual(live.log.map((row) => row.id), ["l2", "l1", "l0"]);
  assert.equal(live.log[0].online, true);
  assert.equal(live.log[0].seconds, 18 * 60, "sessão aberta usa o último sinal");
  assert.equal(live.log[1].seconds, 10 * 60, "quem saiu sem fechar usa o estado atual");
  assert.equal(live.log[1].online, false);
  assert.equal(live.log[2].seconds, 720);
  assert.equal(live.cursor, "2026-12-15T14:40:00Z");

  const next = await liveSnapshot(firebase, db, { cursor: live.cursor, nowMs: NOW });
  assert.equal(next.incremental, true);
  assert.equal(next.log.length, 0);
  assert.equal(next.cursor, live.cursor);
  const bad = await liveSnapshot(firebase, db, { cursor: "x' OR 1", nowMs: NOW });
  assert.equal(bad.incremental, false, "cursor inválido é ignorado");
});

test("estatísticas: pessoas por dia, semana e mês, aparelhos, mapa de calor e turmas", async () => {
  const db = fakeDb({
    adminUsage: {
      a: { lastSeenAt: "2026-12-15T14:00:00Z", firstSeenAt: "2026-12-08T13:00:00Z", days: { "2026-12-08": 3, "2026-12-15": 2 } },
      b: { lastSeenAt: "2026-12-01T14:00:00Z", firstSeenAt: "2026-11-20T13:00:00Z", firstSeenLegacy: true, days: { "2026-12-01": 1 } },
    },
    adminUsageDaily: {
      "2026-12-14": { day: "2026-12-14", hours: { 20: 4 }, uniqueUsers: 3, sessions: 4, sessionSeconds: 1200, devices: { ios: 3, desktop: 1 }, channels: { app: 4 } },
      "2026-12-15": { day: "2026-12-15", hours: { 9: 1 }, uniqueUsers: 1, sessions: 1, sessionSeconds: 0, devices: { android: 1 }, channels: { whatsapp: 1 }, ai: 6 },
    },
  });
  const stats = await accessStats(firebase, db, { nowMs: NOW });
  assert.equal(stats.days.length, 30);
  assert.equal(stats.days.at(-1).day, "2026-12-15");
  assert.equal(stats.days.at(-1).ai, 6);
  assert.equal(stats.dau, 1);
  assert.equal(stats.wau, 1);
  assert.equal(stats.mau, 2);
  assert.equal(stats.avgSessionSeconds, 240);
  assert.deepEqual(stats.devices, { ios: 3, desktop: 1, android: 1 });
  assert.equal(stats.heat[0][20], 4, "segunda 14/12 às 20h");
  assert.equal(stats.trackingSince, "2026-12-14");
  const cohort = stats.cohorts.find((item) => item.week === "2026-12-07");
  assert.deepEqual({ size: cohort.size, retained: cohort.retained }, { size: 1, retained: [1, 1] });
});

test("auxiliares de atividade", () => {
  assert.equal(weekStart("2026-12-15"), "2026-12-14");
  assert.deepEqual(recentActivity({ days: { "2026-12-15": 4, "2026-12-13": 1 } }, "2026-12-15", 3), [1, 0, 4]);
  assert.deepEqual(dailySummary({}).hours.length, 24);
  assert.equal(weeklyCohorts([], "2026-12-15", 8).length, 8);
});
