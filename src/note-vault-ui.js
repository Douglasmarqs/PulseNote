// Janelas das notas trancadas: criar a senha, destrancar, trocar a senha
// e o painel "Senha das notas". Só desenha e coleta — quem cifra e grava
// é o app (note-vault.js + app.js).

const icon = (id) => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Cadeado desenhado: a alça sobe e gira quando destranca.
export function padlockSvg() {
  return `<svg class="pn-padlock" viewBox="0 0 48 48" aria-hidden="true">
    <path class="pn-padlock-shackle" d="M15 22v-6a9 9 0 0 1 18 0v6" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
    <rect class="pn-padlock-body" x="9" y="21" width="30" height="22" rx="7" fill="currentColor"/>
    <circle class="pn-padlock-hole" cx="24" cy="31" r="3" fill="var(--pn-vault-hole, #0b0d1c)"/>
    <rect class="pn-padlock-hole" x="22.6" y="32" width="2.8" height="5.5" rx="1.4" fill="var(--pn-vault-hole, #0b0d1c)"/>
  </svg>`;
}

let openSheet = null;

function mount(html, { onClose } = {}) {
  openSheet?.close(false);
  const opener = document.activeElement;
  const wrap = document.createElement("div");
  wrap.className = "pn-vault";
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  let closed = false;
  const api = {
    wrap,
    close(result) {
      if (closed) return;
      closed = true;
      if (openSheet === api) openSheet = null;
      document.removeEventListener("keydown", onKey, true);
      wrap.classList.add("is-leaving");
      setTimeout(() => wrap.remove(), reduced() ? 0 : 200);
      if (opener?.isConnected) opener.focus?.({ preventScroll: true });
      onClose?.(result);
    },
  };
  const onKey = (event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); api.close(false); return; }
    if (event.key !== "Tab") return;
    const focusables = [...wrap.querySelectorAll("button:not([disabled]), input:not([disabled]), a[href]")].filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const at = focusables.indexOf(document.activeElement);
    event.preventDefault();
    focusables[(at + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length].focus();
  };
  document.addEventListener("keydown", onKey, true);
  wrap.addEventListener("pointerdown", (event) => { if (event.target === wrap) api.close(false); });
  wrap.querySelectorAll("[data-vault-cancel]").forEach((button) => button.addEventListener("click", () => api.close(false)));
  openSheet = api;
  return api;
}

function passwordField(id, label, { autocomplete = "current-password", placeholder = "" } = {}) {
  return `<label class="pn-vault-field" for="${id}"><span>${esc(label)}</span>
    <span class="pn-vault-input"><input id="${id}" type="password" autocomplete="${autocomplete}" placeholder="${esc(placeholder)}" spellcheck="false" autocapitalize="off" enterkeyhint="go" />
    <button type="button" class="pn-vault-eye" data-eye="${id}" aria-label="Mostrar senha" aria-pressed="false">${icon("eye")}</button></span></label>`;
}

function bindEyes(wrap) {
  wrap.querySelectorAll("[data-eye]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = wrap.querySelector(`#${button.dataset.eye}`);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.setAttribute("aria-pressed", String(show));
      button.setAttribute("aria-label", show ? "Esconder senha" : "Mostrar senha");
      button.innerHTML = icon(show ? "eye-off" : "eye");
      input.focus({ preventScroll: true });
    });
  });
}

function showError(wrap, message) {
  const box = wrap.querySelector(".pn-vault-err");
  box.textContent = message || "";
  box.hidden = !message;
  if (message && !reduced()) {
    wrap.querySelector(".pn-vault-card")?.animate?.([
      { transform: "translateX(0)" }, { transform: "translateX(-8px)" }, { transform: "translateX(7px)" },
      { transform: "translateX(-4px)" }, { transform: "translateX(0)" },
    ], { duration: 340, easing: "ease-in-out" });
  }
}

function setBusy(wrap, busy, label) {
  const submit = wrap.querySelector("[data-vault-submit]");
  if (!submit) return;
  submit.disabled = busy;
  submit.classList.toggle("is-busy", busy);
  if (label) submit.querySelector("span").textContent = label;
}

// Mostra o cadeado abrindo e só então fecha a janela.
async function celebrateOpen(wrap) {
  wrap.querySelector(".pn-vault-lock")?.classList.add("is-open");
  await new Promise((resolve) => setTimeout(resolve, reduced() ? 0 : 420));
}

// mode: "create" | "unlock" | "change"
// onPassword(values) → Promise; lançar Error(msg) mostra a mensagem.
// bio: { label, onUse } quando o Face ID/digital deste aparelho está ligado.
export function askVaultPassword({ mode = "unlock", title, hint = "", noteTitle = "", bio = null, onPassword }) {
  const copy = {
    create: {
      title: title || "Crie a senha das notas",
      text: "Ela protege as notas que você trancar, aqui e nos seus outros aparelhos. O conteúdo fica cifrado: nem o PulseNote consegue ler.",
      submit: "Criar senha",
    },
    unlock: {
      title: title || "Nota trancada",
      text: `${bio ? `Use ${bio.label}, ou digite a senha das notas,` : "Digite a senha das notas"} para ver ${noteTitle ? `“${noteTitle}”` : "o conteúdo"}.`,
      submit: "Destrancar",
    },
    change: {
      title: title || "Alterar a senha das notas",
      text: "As notas trancadas continuam as mesmas; só a senha muda.",
      submit: "Salvar nova senha",
    },
  }[mode];

  const fields = mode === "create"
    ? `${passwordField("pnVaultPw", "Senha", { autocomplete: "new-password" })}
       ${passwordField("pnVaultPw2", "Repita a senha", { autocomplete: "new-password" })}
       <label class="pn-vault-field" for="pnVaultHint"><span>Dica <em>(opcional)</em></span>
         <span class="pn-vault-input"><input id="pnVaultHint" type="text" maxlength="60" autocomplete="off" placeholder="Algo que só você entenda" /></span></label>
       <p class="pn-vault-warn">${icon("alert")}<span>Se você esquecer a senha, não há como recuperar as notas trancadas.</span></p>`
    : mode === "change"
      ? `${passwordField("pnVaultOld", "Senha atual")}
         ${passwordField("pnVaultPw", "Nova senha", { autocomplete: "new-password" })}
         ${passwordField("pnVaultPw2", "Repita a nova senha", { autocomplete: "new-password" })}
         <label class="pn-vault-field" for="pnVaultHint"><span>Dica <em>(opcional)</em></span>
           <span class="pn-vault-input"><input id="pnVaultHint" type="text" maxlength="60" autocomplete="off" value="${esc(hint)}" /></span></label>`
      : `${passwordField("pnVaultPw", "Senha das notas")}
         ${hint ? `<button type="button" class="pn-vault-hintbtn" data-vault-hint>${icon("bulb")}<span>Ver dica</span></button><p class="pn-vault-hint" hidden>${esc(hint)}</p>` : ""}`;

  return new Promise((resolve) => {
    const sheet = mount(`<form class="pn-vault-card" role="dialog" aria-modal="true" aria-labelledby="pnVaultTitle" novalidate data-mode="${mode}">
        <div class="pn-vault-lock${mode === "create" ? " is-new" : ""}">${padlockSvg()}</div>
        <h2 id="pnVaultTitle">${esc(copy.title)}</h2>
        <p class="pn-vault-text">${esc(copy.text)}</p>
        ${bio && mode === "unlock" ? `<button type="button" class="pn-vault-btn is-ok pn-vault-bio" data-vault-bio>${icon("faceid")}<span>Usar o desbloqueio do aparelho</span></button><p class="pn-vault-or"><span>ou</span></p>` : ""}
        <div class="pn-vault-fields">${fields}</div>
        <p class="pn-vault-err" role="alert" hidden></p>
        <div class="pn-vault-actions">
          <button type="button" class="pn-vault-btn" data-vault-cancel>Cancelar</button>
          <button type="submit" class="pn-vault-btn is-ok" data-vault-submit><span>${esc(copy.submit)}</span></button>
        </div>
      </form>`, { onClose: (result) => resolve(result || false) });
    const { wrap } = sheet;
    bindEyes(wrap);
    wrap.querySelector("[data-vault-hint]")?.addEventListener("click", (event) => {
      event.currentTarget.hidden = true;
      wrap.querySelector(".pn-vault-hint").hidden = false;
    });
    const form = wrap.querySelector("form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = {
        password: wrap.querySelector("#pnVaultPw")?.value || "",
        confirm: wrap.querySelector("#pnVaultPw2")?.value,
        current: wrap.querySelector("#pnVaultOld")?.value,
        hint: wrap.querySelector("#pnVaultHint")?.value,
      };
      showError(wrap, "");
      setBusy(wrap, true, mode === "unlock" ? "Verificando…" : "Protegendo…");
      try {
        await onPassword(values);
        await celebrateOpen(wrap);
        sheet.close(true);
      } catch (error) {
        setBusy(wrap, false, copy.submit);
        showError(wrap, error?.message || "Não deu certo. Tente de novo.");
        const field = wrap.querySelector(error?.field ? `#${error.field}` : "#pnVaultPw");
        field?.select?.();
        field?.focus({ preventScroll: true });
      }
    });
    wrap.querySelector("[data-vault-bio]")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      if (button.disabled) return; // um pedido por vez
      button.disabled = true;
      showError(wrap, "");
      try {
        await bio.onUse();
        await celebrateOpen(wrap);
        sheet.close(true);
      } catch (error) {
        if (error?.message) showError(wrap, error.message);
      } finally {
        button.disabled = false;
      }
    });
    requestAnimationFrame(() => {
      if (bio?.auto && mode === "unlock") wrap.querySelector("[data-vault-bio]")?.click();
      else wrap.querySelector("#pnVaultOld, #pnVaultPw")?.focus({ preventScroll: true });
    });
  });
}

// Detalhes do clima do Início: "update" (conferir o lugar), "off" ou null.
export function weatherSheet({ temp, label }) {
  return new Promise((resolve) => {
    const sheet = mount(`<div class="pn-vault-card pn-vault-card--menu" role="dialog" aria-modal="true" aria-labelledby="pnVaultTitle">
        <div class="pn-vault-lock">${icon("cloud")}</div>
        <h2 id="pnVaultTitle">${esc(temp)}° · ${esc(label)}</h2>
        <p class="pn-vault-text">Previsão desta hora para onde você está. Sua localização fica só neste aparelho; para buscar o clima, enviamos a posição arredondada em cerca de 1 km.</p>
        <div class="pn-vault-list">
          <button type="button" class="pn-vault-row" data-vault-action="update"><span class="pn-vault-row-ico">${icon("refresh")}</span><span class="pn-vault-row-copy"><b>Atualizar minha localização</b><small>Se você mudou de lugar</small></span>${icon("chev-right")}</button>
          <button type="button" class="pn-vault-row" data-vault-action="off"><span class="pn-vault-row-ico">${icon("x")}</span><span class="pn-vault-row-copy"><b>Desligar o clima</b><small>Apaga a localização deste aparelho</small></span>${icon("chev-right")}</button>
        </div>
        <p class="pn-weather-credit">Baseado em dados do <a href="https://api.met.no/" target="_blank" rel="noopener">MET Norway</a> (<a href="https://creativecommons.org/licenses/by/4.0/deed.pt-br" target="_blank" rel="noopener">CC BY 4.0</a>), adaptados pelo PulseNote.</p>
        <div class="pn-vault-actions pn-vault-actions--single"><button type="button" class="pn-vault-btn" data-vault-cancel>Fechar</button></div>
      </div>`, { onClose: (result) => resolve(result || null) });
    sheet.wrap.querySelectorAll("[data-vault-action]").forEach((button) => button.addEventListener("click", () => sheet.close(button.dataset.vaultAction)));
    requestAnimationFrame(() => sheet.wrap.querySelector("[data-vault-cancel]")?.focus({ preventScroll: true }));
  });
}

// Oferta para destrancar com o bloqueio do aparelho. true = ativou.
export function askVaultBio({ label, onEnable }) {
  return new Promise((resolve) => {
    const sheet = mount(`<div class="pn-vault-card" role="dialog" aria-modal="true" aria-labelledby="pnVaultTitle">
        <div class="pn-vault-lock is-new">${icon("faceid")}</div>
        <h2 id="pnVaultTitle">Abrir sem digitar a senha?</h2>
        <p class="pn-vault-text">Use ${esc(label)} para ver as notas trancadas neste aparelho. A senha das notas continua valendo.</p>
        <p class="pn-vault-warn">${icon("alert")}<span>Quem souber a senha deste aparelho também vai conseguir abrir as notas.</span></p>
        <p class="pn-vault-err" role="alert" hidden></p>
        <div class="pn-vault-actions">
          <button type="button" class="pn-vault-btn" data-vault-cancel>Agora não</button>
          <button type="button" class="pn-vault-btn is-ok" data-vault-submit><span>Ativar</span></button>
        </div>
      </div>`, { onClose: (result) => resolve(Boolean(result)) });
    const { wrap } = sheet;
    const submit = wrap.querySelector("[data-vault-submit]");
    submit.addEventListener("click", async () => {
      showError(wrap, "");
      setBusy(wrap, true, "Ativando…");
      try {
        await onEnable();
        sheet.close(true);
      } catch (error) {
        setBusy(wrap, false, "Ativar");
        showError(wrap, error?.message || "Não deu certo. Tente de novo.");
      }
    });
    requestAnimationFrame(() => submit.focus({ preventScroll: true }));
  });
}

// Painel "Senha das notas": trancar agora, Face ID, trocar senha, esqueci.
// actions: [{ id, icon, label, detail, danger, toggle: boolean|undefined }]
export function vaultMenu({ unlocked, lockedCount, actions }) {
  return new Promise((resolve) => {
    const sheet = mount(`<div class="pn-vault-card pn-vault-card--menu" role="dialog" aria-modal="true" aria-labelledby="pnVaultTitle">
        <div class="pn-vault-lock${unlocked ? " is-open" : ""}">${padlockSvg()}</div>
        <h2 id="pnVaultTitle">Senha das notas</h2>
        <p class="pn-vault-text">${lockedCount ? `${lockedCount} ${lockedCount === 1 ? "nota trancada" : "notas trancadas"}` : "Nenhuma nota trancada ainda"} · ${unlocked ? "destrancadas agora" : "trancadas"}</p>
        <div class="pn-vault-list">
          ${actions.map((action) => `<button type="button" class="pn-vault-row${action.danger ? " is-danger" : ""}" data-vault-action="${esc(action.id)}"${action.toggle !== undefined ? ` role="switch" aria-checked="${action.toggle}"` : ""}>
            <span class="pn-vault-row-ico">${icon(action.icon)}</span>
            <span class="pn-vault-row-copy"><b>${esc(action.label)}</b>${action.detail ? `<small>${esc(action.detail)}</small>` : ""}</span>
            ${action.toggle !== undefined ? `<i class="pn-vault-toggle${action.toggle ? " is-on" : ""}" aria-hidden="true"></i>` : icon("chev-right")}
          </button>`).join("")}
        </div>
        <div class="pn-vault-actions pn-vault-actions--single"><button type="button" class="pn-vault-btn" data-vault-cancel>Fechar</button></div>
      </div>`, { onClose: (result) => resolve(result || null) });
    sheet.wrap.querySelectorAll("[data-vault-action]").forEach((button) => {
      button.addEventListener("click", () => sheet.close(button.dataset.vaultAction));
    });
    requestAnimationFrame(() => sheet.wrap.querySelector("[data-vault-action]")?.focus({ preventScroll: true }));
  });
}

// Confirmação digitada para apagar as notas trancadas (senha esquecida).
export function confirmVaultReset({ count }) {
  return new Promise((resolve) => {
    const sheet = mount(`<form class="pn-vault-card" role="alertdialog" aria-modal="true" aria-labelledby="pnVaultTitle" novalidate>
        <div class="pn-vault-lock is-danger">${padlockSvg()}</div>
        <h2 id="pnVaultTitle">Esqueceu a senha?</h2>
        <p class="pn-vault-text">Sem a senha ninguém consegue abrir as notas trancadas, nem o suporte. Para começar de novo, ${count === 1 ? "a nota trancada é apagada" : `as ${count} notas trancadas são apagadas`} e você cria uma senha nova. As outras notas não mudam.</p>
        <label class="pn-vault-field" for="pnVaultConfirm"><span>Digite APAGAR para confirmar</span>
          <span class="pn-vault-input"><input id="pnVaultConfirm" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" /></span></label>
        <p class="pn-vault-err" role="alert" hidden></p>
        <div class="pn-vault-actions">
          <button type="button" class="pn-vault-btn" data-vault-cancel>Cancelar</button>
          <button type="submit" class="pn-vault-btn is-ok is-danger" data-vault-submit><span>Apagar e recomeçar</span></button>
        </div>
      </form>`, { onClose: (result) => resolve(Boolean(result)) });
    const { wrap } = sheet;
    wrap.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      const typed = wrap.querySelector("#pnVaultConfirm").value.trim().toUpperCase();
      if (typed !== "APAGAR") { showError(wrap, "Digite APAGAR, em letras maiúsculas ou minúsculas."); return; }
      sheet.close(true);
    });
    requestAnimationFrame(() => wrap.querySelector("#pnVaultConfirm")?.focus({ preventScroll: true }));
  });
}

export function closeVaultSheet() {
  openSheet?.close(false);
}
