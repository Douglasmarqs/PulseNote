// ════════════════════════════════════════════════════════════════════
// PulseNote · Teste grátis visível
// ────────────────────────────────────────────────────────────────────
// Durante o teste: faixa no topo do Início com o plano, quantos dias
// faltam e "Assinar". Nos 2 últimos dias a faixa muda de tom.
// Ao terminar: uma tela única "Seu teste acabou", com o que muda de
// verdade (só quando a regra de quem está sem plano é um plano; com
// "acesso completo" nada muda e a tela não aparece).
// Tudo vem do /api/billing?action=status; nada é salvo no servidor.
// ════════════════════════════════════════════════════════════════════
import { PLAN_FEATURE_LABELS, aiDailyLimitOf, planGlyph } from "./plan-cards.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const ACCENTS = ["violet", "blue", "green", "amber", "rose", "slate"];
const FEATURE_ORDER = ["whatsapp", "aiParsing", "mediaRecognition", "reminders", "whatsappReminders", "pushNotifications", "autopilot", "pdfReports"];
const TRIAL_STRIP = ".tn:not(.tn-move)"; // .tn-move é o convite do endereço novo (new-address.js)
const isoDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
const dayNum = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
export const shortDay = (iso) => { if (!isoDay(iso)) return ""; const [, m, d] = iso.split("-").map(Number); return `${d} de ${MONTHS[m - 1]}`; };
const svg = (body) => `<svg class="tn-i" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
};

// Estado do teste a partir do status da cobrança. null = não há teste.
export function trialState(status, todayIso) {
  const sub = status?.subscription;
  if (!sub?.trial || !sub.planId || !isoDay(sub.validUntil) || !isoDay(todayIso)) return null;
  if (sub.status && sub.status !== "active") return null; // pausado pelo painel: sem aviso
  const plans = Array.isArray(status.plans) ? status.plans : [];
  const plan = plans.find((item) => item.id === sub.planId) || { id: sub.planId, name: "Premium", accent: "violet" };
  const after = status.afterTrial?.mode === "plan" && status.afterTrial.plan ? status.afterTrial.plan : null;
  const left = dayNum(sub.validUntil) - dayNum(todayIso);
  const total = isoDay(sub.startedAt) ? dayNum(sub.validUntil) - dayNum(sub.startedAt) + 1 : null;
  const ended = Boolean(sub.expired) || left < 0;
  return { plan, after, left, total, used: total ? Math.min(total, Math.max(0, total - left - 1)) : null, validUntil: sub.validUntil, ended };
}

// O que deixa de valer quando o teste acaba (só faz sentido com um plano depois).
export function trialLosses(plan, after) {
  if (!plan || !after) return [];
  const rows = [];
  const from = aiDailyLimitOf(plan), to = aiDailyLimitOf(after);
  const label = (limit) => (limit === 0 ? "sem limite" : `${limit}/dia`);
  if (from !== to && (to !== 0 && (from === 0 || from > to))) rows.push({ label: "Conversas com o Pulsinho", from: label(from), to: label(to) });
  for (const key of FEATURE_ORDER) {
    if (plan.features?.[key] === true && after.features?.[key] !== true) rows.push({ label: PLAN_FEATURE_LABELS[key] });
  }
  return rows;
}

const leftText = (left) => (left <= 0 ? "acaba hoje" : left === 1 ? "acaba amanhã" : `acaba em ${left} dias`);

// Faixa compacta: uma linha (título curto + quando acaba), barra fina embaixo.
export function trialBannerHtml(t) {
  if (!t || t.ended) return "";
  const accent = ACCENTS.includes(t.plan.accent) ? t.plan.accent : "violet";
  const soon = t.left <= 2;
  const daysLeft = t.left + 1; // o último dia conta como dia de uso
  const title = soon ? `${leftText(t.left).replace(/^a/, "A")}` : `Teste grátis do ${esc(t.plan.name)}`;
  // No celular a data some (.tn-date): a faixa fica em duas linhas curtas.
  const date = `<span class="tn-date"> · até ${shortDay(t.validUntil)}</span>`;
  const line = soon ? `Teste do ${esc(t.plan.name)}${date}` : `${daysLeft === 1 ? "Último dia" : `Faltam ${daysLeft} dias`}${date}`;
  const bar = t.total ? `<span class="tn-bar" role="progressbar" aria-label="Dias de teste usados" aria-valuemin="0" aria-valuemax="${t.total}" aria-valuenow="${t.used}"><i style="width:${Math.max(4, Math.round(((t.used + 1) / t.total) * 100))}%"></i></span>` : "";
  return `<section class="tn pc-scope pc-accent-${accent}${soon ? " is-soon" : ""}" aria-label="Teste grátis">
    <span class="tn-ico" aria-hidden="true">${planGlyph(t.plan, "tn-i")}</span>
    <div class="tn-txt"><b>${title}</b><small>${line}</small></div>
    <button type="button" class="tn-cta" data-trial="subscribe">Assinar</button>
    <button type="button" class="tn-x" data-trial="hide" aria-label="Esconder até amanhã">${ICON.close}</button>${bar}
  </section>`;
}

export function trialEndedHtml(t) {
  if (!t?.ended || !t.after) return "";
  const losses = trialLosses(t.plan, t.after);
  if (!losses.length) return "";
  const accent = ACCENTS.includes(t.plan.accent) ? t.plan.accent : "violet";
  return `<div class="tn-end pc-scope pc-accent-${accent}" role="dialog" aria-modal="true" aria-labelledby="tnEndTitle">
    <div class="tn-end-bg" data-trial="end-close"></div>
    <div class="tn-end-card">
      <span class="tn-end-ico" aria-hidden="true">${planGlyph(t.plan, "tn-i")}</span>
      <h2 id="tnEndTitle">Seu teste do ${esc(t.plan.name)} acabou</h2>
      <p>Sua conta voltou para o ${esc(t.after.name)}. Notas, tarefas e finanças continuam todas salvas.</p>
      <div class="tn-loss"><h3>O que muda</h3>${losses.map((row) => `<div class="tn-lrow"><span>${esc(row.label)}</span>${row.from ? `<b><s>${esc(row.from)}</s> ${esc(row.to)}</b>` : `<b class="is-off">Não inclui</b>`}</div>`).join("")}</div>
      <div class="tn-end-act">
        <button type="button" class="tn-end-cta" data-trial="subscribe">Assinar o ${esc(t.plan.name)}</button>
        <button type="button" class="tn-end-alt" data-trial="end-close">Continuar no ${esc(t.after.name)}</button>
      </div>
    </div>
  </div>`;
}

// Liga o aviso no Início e a tela de fim. storage: localStorage (ou um substituto).
export function createTrialNotice({ host, after = "", onSubscribe, storage, reduced = () => false }) {
  const get = (key) => { try { return storage?.getItem(key) || ""; } catch { return ""; } };
  const set = (key, value) => { try { storage?.setItem(key, value); } catch { /* modo privado */ } };
  let last = null;
  let today = "";
  let lastBanner = "";

  function closeEnd() {
    const el = document.querySelector(".tn-end");
    if (!el) return;
    document.documentElement.classList.remove("tn-open");
    if (reduced() || !el.animate) { el.remove(); return; }
    el.querySelector(".tn-end-card")?.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(16px) scale(.98)" }], { duration: 200, easing: "ease-in" });
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 }).onfinish = () => el.remove();
  }

  function onClick(event) {
    const act = event.target.closest("[data-trial]")?.dataset.trial;
    if (!act || !last) return;
    if (act === "subscribe") { closeEnd(); onSubscribe?.(last.plan.id); }
    else if (act === "hide") {
      set("pn-trial-hide", today);
      const el = host()?.querySelector(TRIAL_STRIP);
      if (!el) return;
      if (reduced() || !el.animate) { el.remove(); return; }
      el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], { duration: 200 }).onfinish = () => el.remove();
    } else if (act === "end-close") closeEnd();
  }
  document.addEventListener("click", (event) => { if (event.target.closest?.(".tn, .tn-end")) onClick(event); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && document.querySelector(".tn-end")) closeEnd(); });

  function update(status, todayIso) {
    today = todayIso;
    const t = trialState(status, todayIso);
    last = t;
    const box = host();
    const html = t && !t.ended && get("pn-trial-hide") !== todayIso ? trialBannerHtml(t) : "";
    const current = box?.querySelector(TRIAL_STRIP);
    // Mesmo conteúdo já na tela: não recria (evita repetir a entrada a cada atualização).
    if (current && html && html === lastBanner) return t;
    current?.remove();
    if (!t) return null;
    if (html && box) {
      const anchor = after ? box.querySelector(`:scope > ${after}`) : null;
      if (anchor) anchor.insertAdjacentHTML("afterend", html);
      else box.insertAdjacentHTML("afterbegin", html);
      const el = box.querySelector(TRIAL_STRIP);
      lastBanner = html;
      if (el && !reduced()) el.animate?.([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: "cubic-bezier(.16, 1, .3, 1)" });
    }
    const endKey = `pn-trial-ended:${t.plan.id}:${t.validUntil}`;
    if (t.ended && !get(endKey) && !document.querySelector(".tn-end")) {
      const html = trialEndedHtml(t);
      if (html) {
        set(endKey, "1");
        document.body.insertAdjacentHTML("beforeend", html);
        document.documentElement.classList.add("tn-open");
        const el = document.querySelector(".tn-end");
        if (el && !reduced()) el.querySelector(".tn-end-card")?.animate?.([{ opacity: 0, transform: "translateY(24px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16, 1, .3, 1)" });
        el?.querySelector(".tn-end-cta")?.focus({ preventScroll: true });
      }
    }
    return t;
  }
  return { update };
}
