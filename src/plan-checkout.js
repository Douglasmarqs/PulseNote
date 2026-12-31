// ════════════════════════════════════════════════════════════════════
// PulseNote · Assinar um plano (estilo streaming)
// ────────────────────────────────────────────────────────────────────
// 1. Escolha o plano  →  2. Como pagar  →  Pix (QR + copia e cola)
//                                       →  Cartão / boleto (Stripe)
//                     →  Pronto!
// Os planos, preços e formas de pagamento vêm do painel (Vitrine). O QR do
// Pix é desenhado aqui mesmo, a partir do código: nada é buscado fora.
// ════════════════════════════════════════════════════════════════════
import qrcode from "./vendor/qrcode.js";
import { PLAN_FEATURE_LABELS, aiDailyLimitOf, planBenefits, planPriceView, planGlyph, yearlySavingsLabel } from "./plan-cards.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (cents) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format((Number(cents) || 0) / 100);
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const shortDate = (iso) => { const [, m, d] = String(iso || "").split("-").map(Number); return m && d ? `${d} de ${MONTHS[m - 1]}` : ""; };
const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const ACCENTS = ["violet", "blue", "green", "amber", "rose", "slate"];

const svg = (body, cls = "pk-i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const I = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  dash: svg('<path d="M7 12h10"/>'),
  card: svg('<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>'),
  bar: svg('<path d="M4 6v12M7 6v12M10 6v12M13 6v12M15.5 6v12M18 6v12M20 6v12"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  gift: svg('<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8.5h14V12M12 8v12.5M12 8C10.5 4.2 7 4.3 7 6.3 7 8 12 8 12 8zM12 8c1.5-3.8 5-3.7 5-1.7C17 8 12 8 12 8z"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.7v.1"/>'),
};
const PIX = `<svg class="pk-i pk-pix" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l3.1 3.1-3.1 3.1-3.1-3.1zM5.7 8.9l3.1 3.1-3.1 3.1L2.6 12zM18.3 8.9l3.1 3.1-3.1 3.1-3.1-3.1zM12 15.2l3.1 3.1L12 21.4l-3.1-3.1z"/></svg>`;

// Linhas comparadas no passo 1 (o que muda de um plano para outro).
const COMPARE = ["whatsapp", "mediaRecognition", "whatsappReminders", "pdfReports", "autopilot"];

// QR do Pix em SVG nítido (correção "Q": aguenta o selo no centro).
export function pixQrSvg(code) {
  const qr = qrcode(0, "Q");
  qr.addData(String(code || ""));
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
  return `<svg class="pk-qr-svg" viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="QR Code do Pix" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${path}" fill="#0b1020"/></svg>`;
}

function isFree(plan, interval) {
  return !(Number(plan?.priceCents) || 0) && !(interval === "year" && Number(plan?.yearlyPriceCents));
}
function hasYear(plan) { return plan?.billingInterval !== "year" && Number(plan?.yearlyPriceCents) > 0; }
function amountFor(plan, interval) {
  if (interval === "year" && hasYear(plan)) return Number(plan.yearlyPriceCents) || 0;
  return Number(plan?.priceCents) || 0;
}
function cycleOf(plan, interval) { return plan?.billingInterval === "year" || (interval === "year" && hasYear(plan)) ? "year" : "month"; }

export function createPlanCheckout({ api, toast, onPaid, openComparison }) {
  let root = null;
  let st = null;
  let pollTimer = null;
  let tickTimer = null;
  let lastFocus = null;

  const view = () => root?.querySelector(".pk-view");

  function ensureRoot() {
    if (root) return root;
    root = document.createElement("div");
    root.id = "pnCheckout";
    root.className = "pk pc-scope";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "pkTitle");
    root.innerHTML = `<div class="pk-backdrop" data-pk="close"></div><div class="pk-sheet"><div class="pk-view"></div></div>`;
    document.body.appendChild(root);
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); back(); }
    });
    return root;
  }

  function plan() { return st.plans.find((item) => item.id === st.planId) || null; }
  function methodsFor(p) {
    const m = st.methods || {};
    const cycle = cycleOf(p, st.interval);
    const cardReady = cycle === "year" && p?.billingInterval !== "year" ? p?.checkoutAvailableYear : p?.checkoutAvailable;
    return [
      m.pix ? { id: "pix", ok: true } : null,
      m.card ? { id: "card", ok: Boolean(cardReady || st.preview), why: "O cartão ainda não está pronto para este plano." } : null,
      m.boleto ? { id: "boleto", ok: cycle === "year", why: "Disponível só no plano anual." } : null,
    ].filter(Boolean);
  }

  // ── Passo 1: escolher ────────────────────────────────────────────
  function htmlChoose() {
    const p = plan();
    const yearly = st.plans.some(hasYear);
    const savings = yearlySavingsLabel(st.plans);
    const picks = st.plans.map((item) => {
      const price = planPriceView(item, st.interval);
      const free = isFree(item, st.interval);
      const trial = Number(item.trialDays) > 0 && st.trialEligible && st.methods?.card && !free;
      const current = item.id === st.currentPlanId;
      const accent = ACCENTS.includes(item.accent) ? item.accent : "violet";
      const value = free ? "Grátis" : price.main.replace(/^R\$\s?/, "");
      const yearNote = !free && st.interval === "year" && hasYear(item) ? `${money(item.yearlyPriceCents).replace(/,00$/, "")}/ano` : "";
      const tags = [
        item.badge ? `<span class="pk-tag-b">${esc(item.badge)}</span>` : "",
        current ? `<span class="pk-tag-c">Seu plano</span>` : "",
      ].join("");
      return `<button type="button" class="pk-pick pc-accent-${accent}${item.id === st.planId ? " is-sel" : ""}${item.highlight ? " is-hl" : ""}" role="radio" aria-checked="${item.id === st.planId}" data-pk-plan="${esc(item.id)}">
        <span class="pk-pico" aria-hidden="true">${planGlyph(item, "pk-i")}<span class="pk-ck">${I.check}</span></span>
        <span class="pk-pmain"><span class="pk-pn">${esc(item.name)}${tags}</span><span class="pk-pt">${trial ? `<b>${item.trialDays} dias grátis</b> · ` : ""}${esc(item.tagline || item.description || "")}</span></span>
        <span class="pk-pv">${free ? `<strong>Grátis</strong>` : `<strong><i>R$</i>${esc(value)}</strong><small>${esc(price.suffix)}</small>`}${yearNote ? `<em>${esc(yearNote)}</em>` : ""}</span>
      </button>`;
    }).join("");
    const rows = p ? [
      ["Conversas com o Pulsinho", (() => { const limit = aiDailyLimitOf(p); return limit === 0 ? "Sem limite" : `${limit} por dia`; })()],
      ...COMPARE.map((key) => [PLAN_FEATURE_LABELS[key], p.features?.[key] === true]),
    ] : [];
    const accepted = [st.methods?.pix ? `<span class="pk-chip">${PIX}Pix</span>` : "", st.methods?.card ? `<span class="pk-chip">${I.card}Cartão</span>` : "", st.methods?.boleto ? `<span class="pk-chip">${I.bar}Boleto</span>` : ""].join("");
    return `<header class="pk-top"><button type="button" class="pk-ib" data-pk="close" aria-label="Fechar">${I.close}</button><span class="pk-step">Passo 1 de 2</span></header>
      <div class="pk-body">
        <h2 class="pk-h" id="pkTitle">Escolha o plano<br>certo para você</h2>
        <p class="pk-s">Troque ou cancele quando quiser. Sem fidelidade.</p>
        ${yearly ? `<div class="pk-seg" role="radiogroup" aria-label="Ciclo de cobrança"><button type="button" role="radio" aria-checked="${st.interval === "month"}" class="${st.interval === "month" ? "is-on" : ""}" data-pk-interval="month">Mensal</button><button type="button" role="radio" aria-checked="${st.interval === "year"}" class="${st.interval === "year" ? "is-on" : ""}" data-pk-interval="year">Anual${savings ? `<em>${savings}</em>` : ""}</button><i aria-hidden="true"></i></div>` : ""}
        <div class="pk-picks" role="radiogroup" aria-label="Planos" data-n="${st.plans.length}">${picks}</div>
        <div class="pk-cmp" aria-live="polite">${rows.map(([label, value]) => `<div class="pk-row"><span>${esc(label)}</span>${value === true ? `<b class="is-yes">${I.check}Incluso</b>` : value === false ? `<b class="is-no">${I.dash}Não</b>` : `<b>${esc(value)}</b>`}</div>`).join("")}</div>
        <button type="button" class="pk-link" data-pk="compare">Comparar todos os recursos</button>
        ${accepted ? `<div class="pk-accept"><span>Aceitamos</span>${accepted}</div>` : ""}
      </div>
      ${barChoose()}`;
  }

  function barChoose() {
    const p = plan();
    if (!p) return "";
    const free = isFree(p, st.interval);
    const current = p.id === st.currentPlanId;
    const price = planPriceView(p, st.interval);
    const trial = Number(p.trialDays) > 0 && st.trialEligible && st.methods?.card && !free;
    const any = methodsFor(p).some((m) => m.ok);
    const label = current ? "Seu plano atual" : free ? "Plano gratuito" : !any ? "Indisponível" : "Continuar";
    const note = free ? "Sem cobrança, para sempre" : trial ? `${p.trialDays} dias grátis no cartão` : price.note;
    return `<footer class="pk-bar"><div class="pk-bar-in"><div class="pk-bar-t"><b>${esc(p.name)}${free ? "" : ` · ${esc(price.main)}${esc(price.suffix)}`}</b><small>${esc(note)}</small></div>
      <button type="button" class="pk-btn is-primary" data-pk="next" ${current || free || !any ? "disabled" : ""}>${esc(label)}</button></div></footer>`;
  }

  // ── Passo 2: como pagar ──────────────────────────────────────────
  function htmlPay() {
    const p = plan();
    const cycle = cycleOf(p, st.interval);
    const total = amountFor(p, st.interval);
    const list = methodsFor(p);
    if (!list.some((m) => m.id === st.method && m.ok)) st.method = list.find((m) => m.ok)?.id || null;
    const trial = Number(p.trialDays) > 0 && st.trialEligible;
    const desc = {
      pix: ["Pix", st.methods?.pixMode === "manual" ? "Paga o período agora. O plano é liberado quando o pagamento for conferido." : "Paga o período agora e libera na hora. A gente te lembra 3 dias antes do próximo.", `<span class="pk-tag is-good">Na hora</span>`],
      card: ["Cartão de crédito", trial ? "Renova sozinho. Você só paga depois do teste." : "Renova sozinho todo período. Cancele quando quiser.", trial ? `<span class="pk-tag is-brand">${p.trialDays} dias grátis</span>` : ""],
      boleto: ["Boleto", "Compensa em até 2 dias úteis. O plano é liberado na compensação.", ""],
    };
    const icon = { pix: `<span class="pk-mi is-pix">${PIX}</span>`, card: `<span class="pk-mi is-card">${I.card}</span>`, boleto: `<span class="pk-mi is-boleto">${I.bar}</span>` };
    const opts = list.map((m) => `<button type="button" class="pk-opt${st.method === m.id ? " is-sel" : ""}" role="radio" aria-checked="${st.method === m.id}" data-pk-method="${m.id}" ${m.ok ? "" : "disabled"}>
        <span class="pk-radio" aria-hidden="true"></span>${icon[m.id]}
        <span class="pk-ot"><b>${desc[m.id][0]} ${m.ok ? desc[m.id][2] : ""}</b><small>${esc(m.ok ? desc[m.id][1] : m.why)}</small></span>
      </button>`).join("");
    const todayCents = st.method === "card" && trial ? 0 : total;
    return `<header class="pk-top"><button type="button" class="pk-ib" data-pk="back" aria-label="Voltar">${I.back}</button><span class="pk-step">Passo 2 de 2</span></header>
      <div class="pk-body">
        <h2 class="pk-h" id="pkTitle">Como você<br>quer pagar?</h2>
        <div class="pk-sum pc-accent-${ACCENTS.includes(p.accent) ? p.accent : "violet"}"><span class="pk-sum-av">${esc((p.name || "P").charAt(0))}</span><span class="pk-sum-t"><b>Plano ${esc(p.name)} · ${cycle === "year" ? "anual" : "mensal"}</b><small>${money(total)} por ${cycle === "year" ? "ano" : "mês"} · sem fidelidade</small></span><button type="button" class="pk-link" data-pk="back">Trocar</button></div>
        <div class="pk-opts" role="radiogroup" aria-label="Forma de pagamento">${opts || `<p class="pk-empty">${I.info}Nenhuma forma de pagamento está ativa agora. Tente mais tarde.</p>`}</div>
        <div class="pk-tot">
          <div><span>Plano ${esc(p.name)} (${cycle === "year" ? "1 ano" : "1 mês"})</span><span>${money(total)}</span></div>
          ${st.method === "card" && trial ? `<div><span>${p.trialDays} dias grátis</span><span class="is-good">−${money(total)}</span></div>` : ""}
          <div class="is-total"><b>Total hoje</b><b>${money(todayCents)}</b></div>
        </div>
      </div>
      <footer class="pk-bar"><div class="pk-bar-in is-solo"><button type="button" class="pk-btn is-primary is-big" data-pk="pay" ${st.method ? "" : "disabled"}>${payLabel(p, total, trial)}</button></div>
        <p class="pk-safe">${I.lock}Pagamento protegido · cancele quando quiser</p></footer>`;
  }

  function payLabel(p, total, trial) {
    if (st.method === "pix") return `${PIX}Gerar Pix de ${money(total)}`;
    if (st.method === "card") return `${I.card}${trial ? `Começar ${p.trialDays} dias grátis` : `Pagar ${money(total)} no cartão`}`;
    if (st.method === "boleto") return `${I.bar}Gerar boleto de ${money(total)}`;
    return "Escolha como pagar";
  }

  // ── Pix ──────────────────────────────────────────────────────────
  function htmlPix() {
    const pix = st.pix;
    const p = plan();
    const manual = pix.mode === "manual";
    const expired = pix.status === "expired";
    const days = Number(pix.grantDays) || (cycleOf(p, st.interval) === "year" ? 365 : 30);
    return `<header class="pk-top"><button type="button" class="pk-ib" data-pk="back" aria-label="Voltar">${I.back}</button>
        <span class="pk-tag is-warn" id="pkExpire">${I.clock}${manual ? "Vale por 3 dias" : "Expira em <b>--:--</b>"}</span></header>
      <div class="pk-body is-center">
        <h2 class="pk-h is-sm" id="pkTitle">Pague com Pix</h2>
        <p class="pk-s">Abra o app do seu banco e escaneie o código<br>ou use o Pix copia e cola.</p>
        <div class="pk-qr${expired ? " is-expired" : ""}">${pixQrSvg(pix.code)}<span class="pk-qr-mid" aria-hidden="true">${PIX}</span>${expired ? `<span class="pk-qr-over">Código expirado</span>` : ""}</div>
        <div class="pk-amount">${money(pix.amountCents)}</div>
        <p class="pk-s is-sm">Plano ${esc(p?.name || "")} · libera ${days >= 365 ? "1 ano" : `${days} dias`}${pix.holder ? ` · para ${esc(pix.holder)}` : ""}</p>
        <div class="pk-copy"><code>${esc(pix.code)}</code><button type="button" class="pk-btn is-primary is-sm" data-pk="copy">${I.copy}<span>Copiar</span></button></div>
        ${expired ? `<button type="button" class="pk-btn is-primary is-big" data-pk="regen">Gerar outro Pix</button>`
          : `<div class="pk-wait${manual ? " is-manual" : ""}"><span class="pk-spin" aria-hidden="true"></span><span><b>${manual ? "Aguardando a confirmação" : "Esperando o pagamento…"}</b><small>${manual ? "Depois de pagar, o plano é liberado assim que o recebimento for conferido. Pode fechar esta tela: avisamos no app." : "Esta tela muda sozinha quando o banco confirmar."}</small></span></div>`}
        ${st.preview && !expired ? `<button type="button" class="pk-link" data-pk="simulate">Prévia: simular pagamento confirmado</button>` : ""}
      </div>`;
  }

  // ── Pronto ───────────────────────────────────────────────────────
  function htmlOk() {
    const p = plan();
    const perks = p ? planBenefits(p).filter((item) => !/^tudo do/i.test(item)).slice(0, 3) : [];
    const until = st.paid?.validUntil;
    return `<div class="pk-body is-center is-ok">
        <div class="pk-okmark" aria-hidden="true">${I.check}</div>
        <h2 class="pk-h" id="pkTitle">Bem-vindo ao ${esc(p?.name || "seu plano")}!</h2>
        <p class="pk-s">${st.paid?.kind === "card" ? "Assinatura ativa. Tudo já está liberado na sua conta." : "Pagamento confirmado. Tudo já está liberado na sua conta."}</p>
        ${perks.length ? `<ul class="pk-perks">${perks.map((item) => `<li>${I.check}<span>${esc(item)}</span></li>`).join("")}</ul>` : ""}
        ${until ? `<p class="pk-s is-sm">${st.paid?.kind === "card" ? `Renova sozinho em ${esc(shortDate(until))}.` : `Liberado até ${esc(shortDate(until))}. Avisamos 3 dias antes de vencer.`}</p>` : ""}
      </div>
      <footer class="pk-bar"><div class="pk-bar-in is-solo"><button type="button" class="pk-btn is-primary is-big" data-pk="close">Começar a usar</button></div></footer>`;
  }

  // ── Desenho e transições ─────────────────────────────────────────
  function render(direction = 0) {
    const host = view();
    if (!host) return;
    stopTimers();
    host.dataset.step = st.step;
    host.innerHTML = st.step === "choose" ? htmlChoose() : st.step === "pay" ? htmlPay() : st.step === "pix" ? htmlPix() : htmlOk();
    host.scrollTop = 0;
    if (!reduced() && direction && host.animate) {
      host.animate([{ opacity: 0, transform: `translateX(${direction * 28}px)` }, { opacity: 1, transform: "none" }], { duration: 340, easing: "cubic-bezier(.16, 1, .3, 1)" });
    }
    if (st.step === "ok" && !reduced()) {
      host.querySelector(".pk-okmark")?.animate?.([{ transform: "scale(.4)", opacity: 0 }, { transform: "scale(1.08)", opacity: 1, offset: .6 }, { transform: "scale(1)" }], { duration: 620, easing: "cubic-bezier(.2, .9, .2, 1.2)" });
      host.querySelectorAll(".pk-perks li").forEach((li, i) => li.animate?.([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 260 + i * 90, fill: "backwards", easing: "ease-out" }));
    }
    if (st.step === "pix" && st.pix?.status !== "expired") startPixTimers();
    requestAnimationFrame(() => host.querySelector(".pk-top .pk-ib, .pk-btn")?.focus({ preventScroll: true }));
  }

  function slidePill() {
    const seg = view()?.querySelector(".pk-seg");
    const on = seg?.querySelector(".is-on");
    const pill = seg?.querySelector("i");
    if (!on || !pill) return;
    pill.style.width = `${on.offsetWidth}px`;
    pill.style.transform = `translateX(${on.offsetLeft - 4}px)`;
  }

  function go(step, direction) { st.step = step; render(direction); if (step === "choose") requestAnimationFrame(slidePill); }

  function back() {
    if (!st) return;
    if (st.step === "pix") { go("pay", -1); return; }
    if (st.step === "pay" && st.entry !== "pay") { go("choose", -1); return; }
    close();
  }

  // ── Ações ────────────────────────────────────────────────────────
  async function onClick(event) {
    const pickBtn = event.target.closest("[data-pk-plan]");
    if (pickBtn) {
      st.planId = pickBtn.dataset.pkPlan;
      view().querySelectorAll("[data-pk-plan]").forEach((el) => { const on = el === pickBtn; el.classList.toggle("is-sel", on); el.setAttribute("aria-checked", String(on)); });
      const p = plan();
      const rows = view().querySelector(".pk-cmp");
      const tmp = document.createElement("div");
      tmp.innerHTML = htmlChoose();
      rows.innerHTML = tmp.querySelector(".pk-cmp").innerHTML;
      view().querySelector(".pk-bar").outerHTML = barChoose();
      if (!reduced()) rows.animate?.([{ opacity: .3 }, { opacity: 1 }], { duration: 240 });
      if (p && !reduced()) pickBtn.animate?.([{ transform: "scale(.96)" }, { transform: "scale(1)" }], { duration: 260, easing: "cubic-bezier(.2, .9, .2, 1.3)" });
      return;
    }
    const intervalBtn = event.target.closest("[data-pk-interval]");
    if (intervalBtn) {
      if (st.interval === intervalBtn.dataset.pkInterval) return;
      st.interval = intervalBtn.dataset.pkInterval;
      const keepScroll = view().querySelector(".pk-body")?.scrollTop || 0;
      render(0);
      const body = view().querySelector(".pk-body");
      if (body) body.scrollTop = keepScroll;
      requestAnimationFrame(slidePill);
      if (!reduced()) view().querySelectorAll(".pk-pv").forEach((el) => el.animate?.([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 260 }));
      return;
    }
    const methodBtn = event.target.closest("[data-pk-method]");
    if (methodBtn && !methodBtn.disabled) { st.method = methodBtn.dataset.pkMethod; const top = view().scrollTop; render(0); view().scrollTop = top; return; }
    const action = event.target.closest("[data-pk]")?.dataset.pk;
    if (!action) return;
    if (action === "close") close();
    else if (action === "back") back();
    else if (action === "next") { st.entry = "choose"; go("pay", 1); }
    else if (action === "compare") { close(); openComparison?.(); }
    else if (action === "pay") await pay(event.target.closest("button"));
    else if (action === "copy") await copyCode(event.target.closest("button"));
    else if (action === "regen") { st.method = "pix"; await pay(event.target.closest("button")); }
    else if (action === "simulate") finishPaid({ status: "paid", validUntil: null, kind: "pix" });
  }

  async function pay(button) {
    const p = plan();
    if (!p || !st.method) return;
    const original = button?.innerHTML;
    if (button) { button.disabled = true; button.innerHTML = `<span class="pk-spin is-btn" aria-hidden="true"></span>${st.method === "pix" ? "Gerando o Pix…" : "Abrindo pagamento seguro…"}`; }
    const restore = () => { if (button && button.isConnected) { button.disabled = false; button.innerHTML = original; } };
    try {
      if (st.preview) {
        if (st.method !== "pix") { restore(); toast?.(`Prévia: o pagamento ${st.method === "card" ? "no cartão" : "do boleto"} abre no Stripe e não sai daqui.`); return; }
        st.pix = { chargeId: "preview", mode: st.methods?.pixMode || "stripe", amountCents: amountFor(p, st.interval), grantDays: cycleOf(p, st.interval) === "year" ? 365 : 30,
          code: "00020126360014br.gov.bcb.pix0114+55119999999995204000053039865406" + (amountFor(p, st.interval) / 100).toFixed(2).padStart(6, "0").slice(-6) + "5802BR5909PULSENOTE6009SAO PAULO62070503***6304PREV",
          expiresAt: new Date(Date.now() + 30 * 60000).toISOString(), status: "pending" };
        go("pix", 1);
        return;
      }
      if (st.method === "pix") {
        const out = await api("pix-start", "POST", { planId: p.id, interval: st.interval });
        st.pix = { ...out, status: "pending" };
        go("pix", 1);
      } else if (st.method === "card") {
        const out = await api("checkout", "POST", { planId: p.id, interval: st.interval });
        window.location.assign(out.url);
      } else if (st.method === "boleto") {
        const out = await api("boleto-start", "POST", { planId: p.id });
        window.location.assign(out.url);
      }
    } catch (error) {
      restore();
      const code = error?.code || error?.message || "";
      toast?.(code === "method_unavailable" ? "Essa forma de pagamento foi desligada agora. Escolha outra." : code === "plan_unavailable" ? "Este plano saiu da vitrine. Escolha outro." : code === "too_many_requests" ? `Muitas tentativas seguidas. Tente de novo daqui a ${Math.max(1, Math.ceil((Number(error?.retryAfter) || 600) / 60))} min.` : "Não foi possível abrir o pagamento agora. Tente de novo em instantes.");
    }
  }

  async function copyCode(button) {
    const code = st?.pix?.code || "";
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch {
      const area = document.createElement("textarea");
      area.value = code; area.setAttribute("readonly", ""); area.style.cssText = "position:fixed;opacity:0;top:0";
      document.body.append(area); area.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      area.remove();
    }
    if (!ok) { toast?.("Não deu para copiar. Toque e segure o código para copiar."); return; }
    const label = button?.querySelector("span");
    if (label) { label.textContent = "Copiado!"; button.classList.add("is-done"); setTimeout(() => { if (label.isConnected) { label.textContent = "Copiar"; button.classList.remove("is-done"); } }, 2200); }
  }

  // Contagem do prazo e consulta do pagamento enquanto a tela está aberta.
  function startPixTimers() {
    const pix = st.pix;
    const tick = () => {
      const el = root?.querySelector("#pkExpire b");
      if (!el || !pix.expiresAt) return;
      const left = Math.max(0, new Date(pix.expiresAt).getTime() - Date.now());
      el.textContent = `${String(Math.floor(left / 60000)).padStart(2, "0")}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
      if (!left && pix.mode !== "manual") { pix.status = "expired"; render(0); }
    };
    if (pix.mode !== "manual") { tick(); tickTimer = setInterval(tick, 1000); }
    if (st.preview || !pix.chargeId) return;
    const poll = async () => {
      if (document.hidden || !root || root.hidden || st.step !== "pix") return;
      try {
        const out = await api("charge-status", "GET", null, { id: pix.chargeId });
        if (out.status === "paid") finishPaid({ ...out, kind: "pix" });
        else if (out.status === "expired" || out.status === "cancelled") { pix.status = "expired"; render(0); }
      } catch { /* sem rede: tenta de novo no próximo ciclo */ }
    };
    pollTimer = setInterval(poll, pix.mode === "manual" ? 15000 : 4000);
  }

  function stopTimers() {
    if (pollTimer) clearInterval(pollTimer);
    if (tickTimer) clearInterval(tickTimer);
    pollTimer = tickTimer = null;
  }

  function finishPaid(paid) {
    st.paid = paid;
    go("ok", 1);
    try { navigator.vibrate?.([12, 40, 18]); } catch { /* sem vibração */ }
    onPaid?.(paid);
  }

  // ── Abrir e fechar ───────────────────────────────────────────────
  function open(options = {}) {
    const plans = (options.plans || []).filter(Boolean);
    if (!plans.length) return false;
    ensureRoot();
    const firstPaid = plans.find((item) => item.highlight && item.id !== options.currentPlanId && !isFree(item, "month"))
      || plans.find((item) => item.id !== options.currentPlanId && !isFree(item, "month")) || plans[0];
    st = {
      plans,
      currentPlanId: options.currentPlanId || null,
      trialEligible: options.trialEligible !== false,
      methods: options.methods || {},
      interval: options.interval === "year" ? "year" : "month",
      planId: plans.some((item) => item.id === options.planId) ? options.planId : firstPaid.id,
      step: options.step || "choose",
      entry: options.step || "choose",
      method: null,
      preview: Boolean(options.preview),
      pix: options.pix ? { status: "pending", ...options.pix } : null,
      paid: options.paid || null,
    };
    if (st.step === "pix" && !st.pix) st.step = "pay";
    lastFocus = document.activeElement;
    root.hidden = false;
    document.documentElement.classList.add("pk-open");
    render(0);
    if (st.step === "choose") requestAnimationFrame(slidePill);
    if (!reduced()) {
      root.querySelector(".pk-backdrop")?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
      root.querySelector(".pk-sheet")?.animate?.([{ opacity: 0, transform: "translateY(26px) scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16, 1, .3, 1)" });
      root.querySelectorAll(".pk-pick").forEach((el, i) => el.animate?.([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 90 + i * 60, fill: "backwards", easing: "cubic-bezier(.16, 1, .3, 1)" }));
    }
    return true;
  }

  function close() {
    if (!root || root.hidden) return;
    stopTimers();
    const done = () => {
      root.hidden = true;
      document.documentElement.classList.remove("pk-open");
      root.getAnimations?.({ subtree: true }).forEach((a) => a.cancel());
      try { lastFocus?.focus?.({ preventScroll: true }); } catch { /* foco perdido */ }
    };
    if (reduced() || !root.animate) { done(); return; }
    root.querySelector(".pk-backdrop")?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
    const anim = root.querySelector(".pk-sheet")?.animate?.([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(18px)" }], { duration: 200, easing: "ease-in", fill: "forwards" });
    if (anim) anim.finished.then(done, done); else done();
  }

  return { open, close, isOpen: () => Boolean(root && !root.hidden), state: () => st };
}
