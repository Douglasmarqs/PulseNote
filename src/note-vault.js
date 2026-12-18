// Notas trancadas — criptografia no próprio aparelho.
//
// Como funciona (o mesmo desenho das notas trancadas do iPhone):
// • Existe UMA chave das notas (AES-GCM 256, aleatória). Ela nunca é
//   gravada aberta: fica "embrulhada" pela senha das notas (PBKDF2-SHA256)
//   e, se a pessoa quiser, também pelo Face ID/digital deste aparelho.
// • Cada nota trancada guarda só o título, a pasta e as datas abertos; o
//   texto, o checklist e os demais campos de conteúdo viram um pacote
//   cifrado ("sealed"). O servidor, o WhatsApp e a IA só veem o título.
// • A chave aberta só existe na memória enquanto as notas estão
//   destrancadas. Esqueceu a senha? Ninguém (nem o suporte) consegue abrir.
//
// O módulo é puro (sem DOM) para rodar nos testes com o crypto do Node.

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const VAULT_VERSION = 1;
export const PBKDF2_ITERATIONS = 310000;
// Campos de conteúdo: tudo que é cifrado. O resto (título, pasta, cor,
// prioridade, favorita, datas) continua aberto para a lista funcionar.
export const NOTE_CONTENT_FIELDS = ["description", "descriptionHtml", "checklist", "attachments", "observations", "goal", "tags", "textColor"];
const EMPTY_CONTENT = { description: "", descriptionHtml: "", checklist: [], attachments: [], observations: "", goal: "", tags: [], textColor: "" };

export const MIN_PASSWORD_LENGTH = 4;

function toB64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < view.length; i += 1) bin += String.fromCharCode(view[i]);
  return btoa(bin);
}
function fromB64(text) {
  const bin = atob(String(text || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
function randomBytes(length) {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

async function aesKey(raw, usages = ["encrypt", "decrypt"]) {
  return subtle().importKey("raw", raw, { name: "AES-GCM" }, false, usages);
}
async function encryptBytes(key, bytes, aad) {
  const iv = randomBytes(12);
  const params = { name: "AES-GCM", iv };
  if (aad) params.additionalData = enc.encode(aad);
  const ct = new Uint8Array(await subtle().encrypt(params, key, bytes));
  return { iv: toB64(iv), ct: toB64(ct) };
}
async function decryptBytes(key, box, aad) {
  const params = { name: "AES-GCM", iv: fromB64(box.iv) };
  if (aad) params.additionalData = enc.encode(aad);
  return new Uint8Array(await subtle().decrypt(params, key, fromB64(box.ct)));
}

async function passwordKey(password, salt, iterations) {
  const base = await subtle().importKey("raw", enc.encode(String(password)), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// Chave das notas destrancada: guarda os bytes (para poder embrulhar de
// novo ao trocar a senha ou ligar o Face ID) e a CryptoKey de uso.
async function openedKey(raw) {
  return { raw, key: await aesKey(raw) };
}

export function isVault(vault) {
  return Boolean(vault && typeof vault === "object" && vault.v === VAULT_VERSION && vault.salt && vault.wrap?.iv && vault.wrap?.ct);
}

export function passwordProblem(password, confirm) {
  const value = String(password || "");
  if (value.length < MIN_PASSWORD_LENGTH) return `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (confirm !== undefined && value !== String(confirm || "")) return "As senhas não são iguais.";
  return "";
}

// Cria o cofre: chave nova, embrulhada pela senha. Devolve o registro
// (vai para o estado sincronizado) e a chave já aberta.
export async function createVault(password, { hint = "", iterations = PBKDF2_ITERATIONS } = {}) {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const raw = randomBytes(32);
  const salt = randomBytes(16);
  const wrapping = await passwordKey(password, salt, iterations);
  const wrap = await encryptBytes(wrapping, raw, "pulsenote-vault");
  const vault = {
    v: VAULT_VERSION,
    kdf: "PBKDF2-SHA256",
    iter: iterations,
    salt: toB64(salt),
    wrap,
    hint: String(hint || "").trim().slice(0, 60),
    createdAt: new Date().toISOString(),
  };
  return { vault, opened: await openedKey(raw) };
}

// Senha errada → lança erro com code "wrong-password".
export async function unlockVault(vault, password) {
  if (!isVault(vault)) throw Object.assign(new Error("Cofre inválido."), { code: "no-vault" });
  let raw;
  try {
    const wrapping = await passwordKey(password, fromB64(vault.salt), vault.iter || PBKDF2_ITERATIONS);
    raw = await decryptBytes(wrapping, vault.wrap, "pulsenote-vault");
  } catch {
    throw Object.assign(new Error("Senha incorreta."), { code: "wrong-password" });
  }
  return openedKey(raw);
}

// Troca a senha: a chave das notas é a mesma, só o embrulho muda — por
// isso nenhuma nota precisa ser cifrada de novo.
export async function rewrapVault(vault, opened, newPassword, { hint, iterations = PBKDF2_ITERATIONS } = {}) {
  const problem = passwordProblem(newPassword);
  if (problem) throw new Error(problem);
  const salt = randomBytes(16);
  const wrapping = await passwordKey(newPassword, salt, iterations);
  const wrap = await encryptBytes(wrapping, opened.raw, "pulsenote-vault");
  return {
    ...vault,
    iter: iterations,
    salt: toB64(salt),
    wrap,
    hint: hint === undefined ? vault.hint || "" : String(hint || "").trim().slice(0, 60),
    updatedAt: new Date().toISOString(),
  };
}

// ── Face ID / digital (WebAuthn PRF) ────────────────────────────────
// O autenticador do aparelho devolve um segredo de 32 bytes só depois de
// reconhecer o rosto/digital; dele sai a chave que embrulha a chave das
// notas neste aparelho. Nada disso sai do aparelho.
export async function sealKeyForDevice(opened, secret) {
  const hk = await subtle().importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  const key = await subtle().deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("pulsenote-notes-biometric"), info: enc.encode("wrap") },
    hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
  return encryptBytes(key, opened.raw, "pulsenote-bio");
}
export async function openKeyForDevice(box, secret) {
  const hk = await subtle().importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  const key = await subtle().deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("pulsenote-notes-biometric"), info: enc.encode("wrap") },
    hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
  return openedKey(await decryptBytes(key, box, "pulsenote-bio"));
}

// ── Notas ───────────────────────────────────────────────────────────
export function noteContent(note) {
  const out = {};
  for (const field of NOTE_CONTENT_FIELDS) {
    const value = note?.[field];
    out[field] = value === undefined ? EMPTY_CONTENT[field] : value;
  }
  return out;
}
// Assinatura do conteúdo (para saber se o pacote cifrado está em dia).
export function contentSignature(note) {
  return JSON.stringify(noteContent(note));
}

// Cifra o conteúdo; o id da nota entra como dado autenticado, então um
// pacote copiado para outra nota não abre.
export async function sealContent(opened, note) {
  return { v: VAULT_VERSION, ...(await encryptBytes(opened.key, enc.encode(contentSignature(note)), `note:${note.id}`)) };
}
export async function openContent(opened, note) {
  const bytes = await decryptBytes(opened.key, note.sealed, `note:${note.id}`);
  const parsed = JSON.parse(dec.decode(bytes));
  return noteContent(parsed);
}

// Forma gravável de uma nota trancada: campos abertos + pacote, conteúdo vazio.
export function sealedNote(note, sealed) {
  const out = { ...note, ...EMPTY_CONTENT, checklist: [], attachments: [], tags: [], locked: true, sealed };
  delete out._open;
  return out;
}

export function isLockedNote(note) {
  return Boolean(note && note.locked && note.sealed && note.sealed.ct);
}
// Nota trancada cujo conteúdo está aberto na memória agora.
export function isOpenLockedNote(note) {
  return Boolean(isLockedNote(note) && note._open);
}
