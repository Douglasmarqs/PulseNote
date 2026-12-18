"use strict";

// ════════════════════════════════════════════════════════════════════
// Pix "copia e cola" (BR Code, padrão EMV do Banco Central)
// ────────────────────────────────────────────────────────────────────
// Usado quando o Pix do Stripe não está disponível: monta o código com a
// chave cadastrada no painel, o valor exato e um identificador da
// cobrança (txid), para o banco da pessoa já preencher tudo. Quem confirma
// o recebimento é o administrador (Cobranças → Recebida).
// ════════════════════════════════════════════════════════════════════

const field = (id, value) => {
  const text = String(value);
  if (text.length > 99) throw new Error("pix_field_too_long");
  return `${id}${String(text.length).padStart(2, "0")}${text}`;
};

// CRC16/CCITT-FALSE (polinômio 0x1021, início 0xFFFF), exigido no campo 63.
function crc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

// Nome e cidade: só letras sem acento, números e espaço, em maiúsculas.
function plainUpper(value, max) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().toUpperCase().slice(0, max).trim();
}

// A chave precisa chegar exatamente como está registrada no banco.
function normalizePixKey(raw) {
  const key = String(raw || "").trim();
  if (!key) return "";
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key)) return key.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return key.toLowerCase();
  if (/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(key) || /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(key)) return key.replace(/\D/g, "");
  if (/^\+\d{12,13}$/.test(key)) return key;
  // Telefone escrito com máscara: "(11) 91234-5678" vira "+5511912345678".
  if (/^[\d\s()+-]+$/.test(key) && /[()\s-]/.test(key)) {
    const digits = key.replace(/\D/g, "");
    if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return `+${digits}`;
  }
  return key;
}

// txid: até 25 letras/números (o banco mostra no extrato).
const cleanTxid = (value) => String(value || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";

function buildPixCode({ key, name, city, amountCents, txid, description = "" }) {
  const pixKey = normalizePixKey(key);
  if (!pixKey || pixKey.length > 77) throw new Error("pix_key_invalid");
  const cents = Number(amountCents);
  if (!Number.isSafeInteger(cents) || cents < 1) throw new Error("pix_amount_invalid");
  const merchant = plainUpper(name, 25) || "PULSENOTE";
  const town = plainUpper(city, 15) || "SAO PAULO";
  // Descrição só entra se couber no campo 26 (máximo 99 caracteres).
  const base = field("00", "br.gov.bcb.pix") + field("01", pixKey);
  const info = plainUpper(description, 40);
  const account = info && base.length + 4 + info.length <= 99 ? base + field("02", info) : base;
  const payload = field("00", "01")
    + field("26", account)
    + field("52", "0000")
    + field("53", "986")
    + field("54", (cents / 100).toFixed(2))
    + field("58", "BR")
    + field("59", merchant)
    + field("60", town)
    + field("62", field("05", cleanTxid(txid)))
    + "6304";
  return payload + crc16(payload);
}

module.exports = { buildPixCode, normalizePixKey, crc16, plainUpper };
