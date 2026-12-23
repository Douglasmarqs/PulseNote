// ════════════════════════════════════════════════════════════════════
// PulseNote · Convite para o endereço novo
// ────────────────────────────────────────────────────────────────────
// Uma linha no Início, só para quem ainda abre o app pelo endereço
// antigo. Fechou uma vez, não volta mais neste aparelho. Nunca aparece
// junto com a faixa do teste grátis: o teste tem a vez.
// Usa o mesmo desenho da faixa do teste (.tn, em plan-checkout.css).
// ════════════════════════════════════════════════════════════════════
export const LEGACY_HOST = "pulse-note-5erj.vercel.app";
export const NEW_APP_URL = "https://pulsenote.com.br/app";
const CLOSED_KEY = "pn-new-address-closed";

const svg = (body) => `<svg class="tn-i" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

export function newAddressHtml() {
  return `<section class="tn tn-move pc-scope" aria-label="Novo endereço do PulseNote">
    <span class="tn-ico" aria-hidden="true">${svg('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.6 5.3 3.6 8.5s-1.2 6-3.6 8.5c-2.4-2.5-3.6-5.3-3.6-8.5s1.2-6 3.6-8.5z"/>')}</span>
    <div class="tn-txt"><b>pulsenote.com.br</b><small>Novo endereço<span class="tn-same">, mesma conta</span></small></div>
    <a class="tn-cta" href="${NEW_APP_URL}" aria-label="Abrir o PulseNote em pulsenote.com.br">Abrir</a>
    <button type="button" class="tn-x" data-move="close" aria-label="Fechar e não mostrar mais">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button>
  </section>`;
}

export function createNewAddressNotice({ host, after = "", hostname = "", force = false, storage, reduced = () => false }) {
  const allowed = force || hostname === LEGACY_HOST;
  let closed = false; // vale na sessão mesmo sem armazenamento (modo privado)
  const isClosed = () => { try { return closed || storage?.getItem(CLOSED_KEY) === "1"; } catch { return closed; } };

  function close() {
    closed = true;
    try { storage?.setItem(CLOSED_KEY, "1"); } catch { /* modo privado */ }
    const el = host()?.querySelector(".tn-move");
    if (!el) return;
    if (reduced() || !el.animate) { el.remove(); return; }
    el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], { duration: 200 }).onfinish = () => el.remove();
  }

  function update() {
    if (!allowed) return false;
    const box = host();
    if (!box) return false;
    const current = box.querySelector(".tn-move");
    if (isClosed() || box.querySelector(".tn:not(.tn-move)")) { current?.remove(); return false; }
    if (current) return true; // já está na tela: não repete a entrada
    const anchor = after ? box.querySelector(`:scope > ${after}`) : null;
    if (anchor) anchor.insertAdjacentHTML("afterend", newAddressHtml());
    else box.insertAdjacentHTML("afterbegin", newAddressHtml());
    const el = box.querySelector(".tn-move");
    el?.querySelector('[data-move="close"]')?.addEventListener("click", close);
    if (el && !reduced()) el.animate?.([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: "cubic-bezier(.16, 1, .3, 1)" });
    return true;
  }
  return { update };
}
