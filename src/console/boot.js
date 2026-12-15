// PulseNote · Console · boot.js (módulo, carregado por último)
// Login, validação do acesso no servidor, carga dos dados reais, sessão
// ociosa e o primeiro desenho. As demais partes são scripts clássicos que
// dividem o mesmo escopo global (AUTH, ME, D, PREFS, render, liveStart…).
import { auth } from "../firebase-init.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const gate = (msg, actions = "") => {
  document.body.classList.add("locked");
  $("#gateMsg").innerHTML = msg;
  $("#gateActs").innerHTML = actions;
  $("#loader")?.classList.add("off");
};
const loginLink = `<a class="btn p" href="/login?next=%2Fadmin">Entrar com sua conta</a>`;

function drawRail() {
  const free = Math.max(0, Math.ceil((Date.parse("2027-02-01T03:00:00Z") - Date.now()) / 864e5));
  const aiToday = D.live?.today?.ai ?? D.stats?.days?.at(-1)?.ai ?? 0;
  const lim = (D.stats?.mau || 0);
  $("#railUse").innerHTML = `<div class="row"><span class="muted">Pulsinho hoje</span><span class="sp"></span><b class="num">${int(aiToday)}</b></div>`
    + `<div class="row" style="margin-top:8px"><span class="muted">Ativos no mês</span><span class="sp"></span><b class="num">${int(lim)}</b></div>`
    + (free ? `<div class="row" style="margin-top:8px"><span class="muted">Pesquisa grátis</span><span class="sp"></span><b class="num">${plural(free, "dia", "dias")}</b></div>` : "");
  $("#railMe").innerHTML = `${avatar({ id: 1, name: ME.name, photo: ME.photo })}<div><b>${esc(ME.name)}</b><small>${esc(ME.isOwner ? "Proprietário" : ME.roleLabel)}</small></div><button class="ib" type="button" data-act="signout" aria-label="Sair" title="Sair">${ic("logout")}</button>`;
}
window.drawRail = drawRail;

// Sessão ociosa: o servidor define o tempo; o proprietário nunca sai sozinho.
let idleTimer = 0;
function armIdle() {
  clearTimeout(idleTimer);
  if (ME.isOwner || !(ME.idleMinutes > 0) || PREVIEW) return;
  idleTimer = setTimeout(async () => {
    try { await AUTH.signOut?.(); } catch (error) { /* segue para o login */ }
    location.href = "/login?next=%2Fadmin&idle=1";
  }, ME.idleMinutes * 60e3);
}
["pointerdown", "keydown", "wheel", "touchstart"].forEach((type) => addEventListener(type, armIdle, { passive: true }));

async function handleAuthUser(user) {
  const seq = ++AUTH.seq;
  AUTH.user = user;
  gate("Verificando acesso…");
  if (!user) { gate("Entre no PulseNote com a conta de administrador para continuar.", loginLink); return; }
  try {
    if (!PREVIEW) await user.getIdToken(true);
    if (seq !== AUTH.seq) return;
    const me = await request("me");
    if (seq !== AUTH.seq) return;
    if (!me.isAdmin) { const e = new Error("permission_denied"); e.status = 403; throw e; }
    ME = { uid: me.uid || user.uid, name: user.displayName || (me.email || user.email || "").split("@")[0] || "Administrador",
      email: me.email || user.email || "", role: me.role, roleLabel: me.roleLabel || "", isOwner: me.isOwner === true,
      permissions: Array.isArray(me.permissions) ? me.permissions : ["view"], idleMinutes: Number(me.idleMinutes) || 0, photo: user.photoURL || "" };
    $("#gateMsg").textContent = "Carregando os dados…";
    await loadAll();
    if (seq !== AUTH.seq) return;
    await liveTick(true).catch(() => {});
    if (seq !== AUTH.seq) return;
    document.body.classList.remove("locked");
    drawRail();
    const start = (location.hash || "").slice(1);
    render(V[start] ? start : (V[PREFS.home] ? PREFS.home : "central"));
    liveStart();
    armIdle();
    setTimeout(() => $("#loader")?.classList.add("off"), RM ? 0 : 350);
    setInterval(() => { if (!document.hidden) drawRail(); }, 60e3);
  } catch (error) {
    if (seq !== AUTH.seq) return;
    if (error.status === 403 && error.message === "access_expired") {
      gate("Seu acesso ao painel terminou. Fale com o proprietário para renovar.", `<a class="btn" href="/app">Voltar ao aplicativo</a>`);
    } else if (error.status === 403) {
      gate("Esta conta não tem permissão administrativa.", `<a class="btn p" href="/login?next=%2Fadmin&amp;switch=1">Entrar com outra conta</a><a class="btn" href="/app">Voltar ao aplicativo</a>`);
    } else if (error.status === 401) {
      gate("Sua sessão expirou. Entre novamente.", loginLink);
    } else {
      gate(`Não foi possível validar o acesso agora (${esc(errText(error))}).`, `<button class="btn p" type="button" id="gateRetry">Tentar novamente</button>`);
      $("#gateRetry")?.addEventListener("click", () => handleAuthUser(AUTH.user));
    }
  }
}

let theme = null;
try { theme = localStorage.getItem("pn-console-theme"); } catch (error) { /* sem armazenamento */ }
if (theme) applyTheme(theme); else $("#theme").innerHTML = ic(curTheme() === "light" ? "moon" : "sun");

if (PREVIEW) {
  document.documentElement.classList.add("preview");
  $("#wsName").textContent = "Prévia";
  $("#wsSub").textContent = "dados fictícios";
  $("#palNote").textContent = "Prévia · dados fictícios";
  const mod = await import("../admin-preview.js");
  AUTH.previewRequest = mod.previewRequest;
  AUTH.signOut = async () => {};
  handleAuthUser(mod.previewUser);
} else {
  AUTH.signOut = () => signOut(auth);
  onAuthStateChanged(auth, handleAuthUser);
}
