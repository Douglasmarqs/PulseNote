"use strict";
// Executa o registro de push de verdade (com Firebase falso): ao abrir o app,
// o aparelho precisa salvar o token novo quando o servidor tirou o antigo.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "src/push-notifications.js"), "utf8")
  .replace(/^import [\s\S]*?;\r?$/gm, "");

async function openApp({ saved, tokens }) {
  const writes = [];
  let deleted = 0;
  let onAuth;
  const window = { PushManager: class {}, dispatchEvent() {} };
  const deps = {
    window,
    navigator: { serviceWorker: { ready: Promise.resolve({}) } },
    localStorage: { getItem: () => "1" },
    Notification: { permission: "granted" },
    CustomEvent: class {},
    console: { warn() {} },
    getMessaging: () => ({}),
    isSupported: async () => true,
    onMessage() {},
    getToken: async () => tokens[Math.min(deleted, tokens.length - 1)],
    deleteToken: async () => { deleted++; },
    doc: () => ({}),
    getDoc: async () => ({ data: () => ({ data: { fcmTokens: saved } }) }),
    setDoc: async (_ref, value) => { writes.push(value.data.fcmTokens); },
    updateDoc: async () => {},
    arrayUnion: (value) => value,
    arrayRemove: (value) => value,
    app: {},
    db: {},
    auth: { currentUser: { uid: "u1" }, onAuthStateChanged: (fn) => { onAuth = fn; } },
    firebaseConfig: { messagingVapidKey: "chave" },
  };
  window.Notification = deps.Notification;
  new Function(...Object.keys(deps), source)(...Object.values(deps));
  onAuth({ uid: "u1" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { writes, deleted, status: window.PulseNotePush.getRegistrationStatus() };
}

test("token retirado pelo servidor é trocado e o novo é salvo ao abrir o app", async () => {
  const result = await openApp({ saved: ["outro-aparelho"], tokens: ["morto", "novo"] });
  assert.equal(result.status.code, "registered");
  assert.equal(result.deleted, 1);
  assert.deepEqual(result.writes, ["novo"]);
});

test("token ainda válido continua o mesmo ao abrir o app", async () => {
  const result = await openApp({ saved: ["atual"], tokens: ["atual", "novo"] });
  assert.equal(result.status.code, "registered");
  assert.equal(result.deleted, 0);
  assert.deepEqual(result.writes, ["atual"]);
});

test("Configurações mostra o push deste aparelho, não o de outro da conta", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src/app.js"), "utf8");
  assert.match(app, /appReminderStatus\.textContent = deviceRegistered && state\.appReminderOptIn !== false/);
});
