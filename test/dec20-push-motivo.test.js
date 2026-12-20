"use strict";
// Lembrete por push que "Falhou": motivo claro no recibo e no painel,
// limpeza de token morto e app pedindo token novo quando o antigo caiu.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { sendPush, pushFailureError, isDeadTokenCode } = require("../api/_lib/pushSend");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const fbWith = (responses) => ({ messaging: () => ({ sendEachForMulticast: async () => ({
  successCount: responses.filter((r) => r.success).length,
  failureCount: responses.filter((r) => !r.success).length,
  responses,
}) }) });

test("sendPush trata invalid-registration-token como token morto e devolve só o código curto", async () => {
  const fb = fbWith([
    { success: false, error: { code: "messaging/invalid-registration-token", message: "token abc" } },
    { success: false, error: { code: "messaging/registration-token-not-registered" } },
  ]);
  const result = await sendPush(fb, ["t1-dead", "t2-dead"], { title: "T", body: "B", tag: "x" });
  assert.equal(result.accepted, 0);
  assert.deepEqual(result.invalidTokens, ["t1-dead", "t2-dead"]);
  assert.deepEqual(result.errorCodes, ["invalid-registration-token", "registration-token-not-registered"]);
  assert.ok(!JSON.stringify(result.errorCodes).includes("t1-dead"));
});

test("pushFailureError: aparelho desligado vira push_device_gone; outro motivo leva o código do FCM", () => {
  assert.equal(pushFailureError({ failed: 2, invalid: 2, errorCodes: ["registration-token-not-registered"] }).message, "push_device_gone");
  assert.equal(pushFailureError({ failed: 2, invalid: 1, errorCodes: ["registration-token-not-registered", "third-party-auth-error"] }).message, "push_rejected_third-party-auth-error");
  assert.equal(pushFailureError({ failed: 0, invalid: 0, errorCodes: [] }).message, "push_rejected_unknown");
  assert.equal(pushFailureError({ failed: 1, invalid: 0, errorCodes: ["a b/<x>"] }).message, "push_rejected_abx");
  assert.ok(isDeadTokenCode("messaging/invalid-registration-token"));
  assert.ok(!isDeadTokenCode("messaging/internal-error"));
});

test("lembretes usam o motivo novo nos dois envios e limpam token morto na renovação de plano", () => {
  const src = read("api/send-reminders.js");
  assert.doesNotMatch(src, /throw new Error\("push_no_tokens_accepted"\)/);
  assert.equal((src.match(/throw pushFailureError\(/g) || []).length, 2);
  assert.match(src, /userSnap\.ref\.update\(\{ "data\.fcmTokens": FieldValue\.arrayRemove\(\.\.\.result\.invalidTokens\) \}\)/);
});

test("lembrete com todos os tokens mortos grava push_device_gone no recibo", async () => {
  const { deliverChannel } = require("../api/send-reminders")._test;
  const writes = [];
  const ref = { set: async (data) => { writes.push(data); } };
  const db = {
    collection: () => ({ doc: () => ref }),
    runTransaction: async (fn) => fn({ get: async () => ({ data: () => ({}) }), set: (_r, data) => writes.push(data) }),
  };
  const fb = fbWith([{ success: false, error: { code: "messaging/registration-token-not-registered" } }]);
  const send = async () => {
    const result = await sendPush(fb, ["dead-token"], { title: "T", body: "B", tag: "t" });
    if (!result.accepted) throw pushFailureError({ failed: result.failed, invalid: result.invalidTokens.length, errorCodes: result.errorCodes });
  };
  await assert.rejects(deliverChannel(db, "u1", { key: "task-1" }, "push", new Date("2026-12-20T12:00:00Z"), send), /push_device_gone/);
  const last = writes[writes.length - 1];
  assert.equal(last.status, "failed");
  assert.equal(last.lastError, "push_device_gone");
});

test("painel traduz o motivo da falha e mantém o código no title", () => {
  const src = read("src/console/admin-pages.js");
  const def = src.match(/const whyFail=e=>\{[\s\S]*?\n return e\};/);
  assert.ok(def, "whyFail definida");
  const whyFail = vm.runInNewContext(`(${def[0].replace(/^const whyFail=/, "").replace(/;$/, "")})`);
  assert.match(whyFail("push_device_gone"), /abrir o app e permitir notificações/);
  assert.match(whyFail("push_no_tokens_accepted"), /Nenhum aparelho aceitou/);
  assert.match(whyFail("push_rejected_third-party-auth-error"), /recusou o aviso \(third-party-auth-error\)/);
  assert.match(whyFail("meta_delivery_failed"), /WhatsApp não conseguiu entregar/);
  assert.match(whyFail("whatsapp_400_132001"), /código 132001/);
  assert.equal(whyFail("algo_novo"), "algo_novo");
  assert.match(src, /<small class="why" title="\$\{esc\(d\.error\)\}">\$\{esc\(whyFail\(d\.error\)\)\}<\/small>/);
  assert.match(read("src/console-org.css"), /\.task small\.why\{display:block/);
  const html = read("src/console.html");
  assert.match(html, /admin-pages\.js\?v=6/);
  assert.match(html, /console-org\.css\?v=6/);
});

test("app pede token novo quando o servidor tirou o token deste aparelho", () => {
  const src = read("src/push-notifications.js");
  assert.match(src, /import \{ getMessaging, getToken, deleteToken, onMessage, isSupported \}/);
  assert.match(src, /async function refreshIfDropped\(messaging, registration, token\)/);
  assert.match(src, /saved\.includes\(token\)\) return token;\s*await deleteToken\(messaging\)/);
  assert.match(src, /if \(alreadyEnabled\) enablePushNotifications\(\{ heal: true \}\);/);
  assert.match(read("src/index.html"), /push-notifications\.js\?v=37/);
});
