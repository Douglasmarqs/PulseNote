// Notas trancadas: destrancar com o bloqueio do próprio aparelho (Face ID,
// digital ou o código/senha do celular), por uma chave de acesso (WebAuthn).
//
// O sistema só entrega um segredo de 32 bytes depois de reconhecer a pessoa;
// é ele que abre a cópia da chave das notas guardada neste aparelho (box).
// Sem o segredo, o que fica no navegador não abre nada. Dois caminhos:
// • "prf": o autenticador calcula o segredo (iOS 18+, navegadores recentes);
// • "handle": o segredo é o identificador aleatório gravado DENTRO da chave
//   de acesso, devolvido só depois da verificação. Vale para os celulares sem
//   PRF, e por isso a chave precisa ser "residente" (residentKey: required).
//   No Android a chave não residente nem oferece PRF: era por isso que
//   ativar falhava lá.

const random = (length) => crypto.getRandomValues(new Uint8Array(length));
const enc = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const dec = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const fail = (message, code) => Object.assign(new Error(message), { code });

// Nome do desbloqueio como a pessoa conhece no aparelho dela.
export function bioLabel({ userAgent = "", maxTouchPoints = 0 } = globalThis.navigator || {}) {
  if (/iPhone|iPod/.test(userAgent)) return "Face ID ou código do iPhone";
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "Face ID, Touch ID ou código do iPad";
  if (/Android/.test(userAgent)) return "digital, rosto ou senha do celular";
  if (/Macintosh/.test(userAgent)) return "Touch ID ou senha do Mac";
  if (/Windows/.test(userAgent)) return "Windows Hello";
  return "biometria ou senha do aparelho";
}

// O aparelho tem bloqueio de tela que o navegador consegue usar?
export async function bioAvailable() {
  try {
    if (!globalThis.PublicKeyCredential || !globalThis.isSecureContext) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch { return false; }
}

// Bit UV: o sistema confirmou rosto, digital ou código (não só um toque).
function assertVerified(assertion) {
  const data = assertion?.response?.authenticatorData;
  if (!data || !(new Uint8Array(data)[32] & 0x04)) throw fail("O aparelho não confirmou que é você. Use a senha das notas.", "not-verified");
}

// Cria a chave de acesso. Uma confirmação só, em qualquer aparelho.
// Devolve { record, secret }; quem chama embrulha a chave das notas.
export async function createBio() {
  const handle = random(32);
  const salt = random(32);
  const credential = await navigator.credentials.create({ publicKey: {
    rp: { name: "PulseNote", id: location.hostname },
    user: { id: handle, name: "Notas trancadas", displayName: "Notas trancadas do PulseNote" },
    challenge: random(32),
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "required", requireResidentKey: true },
    timeout: 60000,
    extensions: { prf: { eval: { first: salt } } },
  } });
  if (!credential) throw fail("", "cancelled");
  const prf = credential.getClientExtensionResults?.()?.prf?.results?.first;
  const record = { id: enc(credential.rawId), kind: prf ? "prf" : "handle" };
  if (prf) record.salt = enc(salt);
  return { record, secret: prf ? new Uint8Array(prf) : handle };
}

// Pede o rosto/digital/código e devolve o segredo. onPick avisa quando este
// aparelho só devolve o segredo sem a lista de chaves (gravar em record.pick).
export async function readBioSecret(record, { onPick } = {}) {
  const prf = record.kind !== "handle"; // registros antigos não têm kind
  const ask = async (pick) => {
    const assertion = await navigator.credentials.get({ publicKey: {
      challenge: random(32),
      rpId: location.hostname,
      ...(pick ? {} : { allowCredentials: [{ type: "public-key", id: dec(record.id), transports: ["internal"] }] }),
      userVerification: "required",
      timeout: 60000,
      ...(prf ? { extensions: { prf: { eval: { first: dec(record.salt) } } } } : {}),
    } });
    assertVerified(assertion);
    return assertion;
  };
  if (prf) {
    const secret = (await ask(false)).getClientExtensionResults?.()?.prf?.results?.first;
    if (!secret) throw fail("Este aparelho não liberou as notas. Use a senha das notas.", "no-secret");
    return new Uint8Array(secret);
  }
  let assertion = await ask(Boolean(record.pick));
  if (!assertion.response.userHandle?.byteLength && !record.pick) {
    onPick?.();
    assertion = await ask(true);
  }
  if (enc(assertion.rawId) !== record.id) throw fail("Essa chave é de outro aparelho ou de outra conta. Tente de novo ou use a senha das notas.", "other-key");
  if (!assertion.response.userHandle?.byteLength) throw fail("Este aparelho não liberou as notas. Use a senha das notas.", "no-secret");
  return new Uint8Array(assertion.response.userHandle);
}

// Ao desligar: pede ao gerenciador de senhas para esconder a chave que não
// serve mais (só os navegadores novos têm isso; nos outros nada acontece).
export function forgetBio(record) {
  try {
    const id = String(record?.id || "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (id) globalThis.PublicKeyCredential?.signalUnknownCredential?.({ rpId: location.hostname, credentialId: id })?.catch?.(() => {});
  } catch { /* sem suporte */ }
}

// Mensagem para a pessoa. Cancelar ao destrancar não é erro (fica a senha).
export function bioErrorMessage(error, { creating = false } = {}) {
  if (error?.code) return error.message;
  if (error?.name === "NotAllowedError" || error?.name === "AbortError") return creating ? "Não foi ativado. Toque em Ativar para tentar de novo." : "";
  if (error?.name === "NotSupportedError" || error?.name === "ConstraintError") return "Este aparelho não permite. Confira se ele tem bloqueio de tela (rosto, digital ou senha) e se o navegador está atualizado.";
  return creating ? "Não foi possível ativar neste aparelho. A senha das notas continua valendo." : "Não foi possível usar o desbloqueio do aparelho. Use a senha das notas.";
}
