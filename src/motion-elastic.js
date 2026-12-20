// Camada elástica do app (o mesmo "estica e volta" do painel).
// Tudo aqui é decoração: se algo falhar, o app continua igual.
//  · toque que afunda e volta com mola (botões e cartões)
//  · seletores com marcador que desliza (Período, Tipo, Conquistas…)
//  · atalhos ao segurar o botão + da barra de baixo
//  · aviso anterior que recua atrás do novo (pilha)
//  · botão principal que segue o cursor de leve (computador)
//  · carrossel do Início com profundidade (celular)
//  · estrela que enche como líquido, texto que se decifra ao destrancar
//  · botão que vira barra de progresso (exportar)
//  · janelas de baixo que fecham ao arrastar ou arremessar (celular)
//  · deslizar entre abas em Finanças e no Planner (celular)
// Respeita "Movimento reduzido" (web-motion.js ajusta matchMedia).
(() => {
  "use strict";
  const doc = document;
  const root = doc.documentElement;
  const SPRING = "cubic-bezier(.34, 1.56, .64, 1)";
  const reduced = () => {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
  };
  const finePointer = () => {
    try { return window.matchMedia("(hover: hover) and (pointer: fine)").matches; } catch { return false; }
  };
  const canAnimate = typeof Element !== "undefined" && typeof Element.prototype.animate === "function";

  // ── 1. Toque elástico ────────────────────────────────────────────
  // Afunda um pouco ao tocar e volta passando do ponto (mola). Usa a
  // propriedade "scale" (separada de "transform"), então não briga com
  // os :active e animações que já existem.
  const PRESS_SEL = [
    "button", "[role='button']", "a.bd-btn", ".bd-tab", ".bn-card", ".pfx-card",
    ".planner-action-option", ".bd-kpi[onclick]", ".bf-kpi[onclick]",
  ].join(",");
  const NO_PRESS = "[data-no-elastic], input, textarea, select, [contenteditable='true'], .ProseMirror, .pn-thumb, .bd-tab-ink, .toast, .pn-toast-ghost";
  let pressed = null;

  function pressTarget(el) {
    const t = el?.closest?.(PRESS_SEL);
    if (!t || t.closest(NO_PRESS)) return null;
    if (t.disabled || t.getAttribute("aria-disabled") === "true") return null;
    return t;
  }
  function amounts(el) {
    const r = el.getBoundingClientRect();
    const big = Math.max(r.width, r.height, 1);
    // Afundar no máximo ~5px e passar do ponto no máximo ~7px, seja um
    // ícone pequeno ou um cartão largo.
    return { down: 1 - Math.min(0.045, 5 / big), over: 1 + Math.min(0.04, 7 / big) };
  }
  function pressDown(event) {
    if (!canAnimate || reduced() || event.button > 0) return;
    const el = pressTarget(event.target);
    if (!el) return;
    const a = amounts(el);
    el.__pnPress?.cancel();
    el.__pnPress = el.animate([{ scale: "1" }, { scale: String(a.down) }], { duration: 140, easing: "cubic-bezier(.2,.8,.3,1)", fill: "forwards" });
    pressed = { el, a, x: event.clientX, y: event.clientY, t: performance.now(), moved: false };
  }
  function pressMove(event) {
    if (!pressed || pressed.moved) return;
    if (Math.abs(event.clientX - pressed.x) > 10 || Math.abs(event.clientY - pressed.y) > 10) {
      pressed.moved = true;
      release(false);
    }
  }
  function release(spring = true) {
    if (!pressed) return;
    const { el, a, moved } = pressed;
    pressed = null;
    const from = el.__pnPress ? a.down : 1;
    el.__pnPress?.cancel();
    if (!el.isConnected) return;
    el.__pnPress = spring && !moved
      ? el.animate([{ scale: String(from) }, { scale: String(a.over), offset: 0.42 }, { scale: String(1 - (a.over - 1) * 0.35), offset: 0.74 }, { scale: "1" }], { duration: 460, easing: "ease-out" })
      : el.animate([{ scale: String(from) }, { scale: "1" }], { duration: 180, easing: "ease-out" });
    el.__pnPress.onfinish = () => { el.__pnPress = null; };
  }
  doc.addEventListener("pointerdown", pressDown, { passive: true, capture: true });
  doc.addEventListener("pointermove", pressMove, { passive: true, capture: true });
  doc.addEventListener("pointerup", () => release(true), { passive: true, capture: true });
  doc.addEventListener("pointercancel", () => release(false), { passive: true, capture: true });
  addEventListener("blur", () => release(false));

  // ── 2. Seletores com marcador deslizante ─────────────────────────
  // O marcador copia a cor do botão ativo (inclusive o vermelho de
  // Despesa e o verde de Receita) e desliza com mola até ele.
  // (.bd-seg e .bf-ws já têm a pílula de web-motion.js; aqui só os que faltavam)
  const SEGS = [
    { sel: ".segmented:not(.planner-tabs)", on: "button.active" },
    { sel: ".bf-type-seg", on: "button[aria-checked='true']" },
    { sel: ".pfx-seg", on: "button.is-active" },
    { sel: ".fin-type-toggle", on: ".fin-type-btn.active" },
    { sel: "[data-pn-thumb]", on: "[aria-checked='true'], [aria-selected='true'], .active, .is-active" },
  ];
  const segOf = new WeakMap();
  let segResize = null;

  function measureActive(box, active) {
    box.classList.add("pn-measure");
    box.classList.remove("pn-thumbed");
    const cs = getComputedStyle(active);
    const look = { bg: cs.backgroundColor, image: cs.backgroundImage, shadow: cs.boxShadow, radius: cs.borderRadius };
    box.classList.add("pn-thumbed");
    void box.offsetWidth;
    box.classList.remove("pn-measure");
    return look;
  }
  function placeThumb(box, { animate = true } = {}) {
    const info = segOf.get(box);
    if (!info) return;
    const active = box.querySelector(`:scope > ${info.on.split(",").map((s) => s.trim()).join(`, :scope > `)}`);
    const thumb = info.thumb;
    if (!active || active.hidden || !box.offsetWidth || !active.offsetWidth) { thumb.style.opacity = "0"; return; }
    const look = measureActive(box, active);
    const transparent = /rgba\(0, 0, 0, 0\)|transparent/.test(look.bg) && look.image === "none";
    const instant = !animate || reduced() || thumb.style.opacity !== "1";
    thumb.classList.toggle("is-instant", instant);
    thumb.style.background = transparent ? "" : (look.image !== "none" ? `${look.image}, ${look.bg}` : look.bg);
    thumb.style.boxShadow = look.shadow === "none" ? "" : look.shadow;
    thumb.style.borderRadius = look.radius;
    // Medidas com fração de pixel (offsetLeft arredonda e deixava 1px de folga).
    const br = box.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    // Pelo centro: o "scale" do toque encolhe o botão em volta do centro.
    const x = ar.left + ar.width / 2 - br.left - box.clientLeft - active.offsetWidth / 2;
    const y = ar.top + ar.height / 2 - br.top - box.clientTop - active.offsetHeight / 2;
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.height = `${active.offsetHeight}px`;
    thumb.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
    thumb.style.opacity = "1";
    // Estica no sentido do movimento e volta (esmagar e esticar).
    if (!instant && canAnimate && info.lastX != null && info.lastX !== active.offsetLeft) {
      thumb.animate([{ scale: "1 1" }, { scale: "1.08 .94", offset: 0.35 }, { scale: "1 1" }], { duration: 420, easing: "ease-out" });
    }
    info.lastX = active.offsetLeft;
  }
  function setupSeg(box, on) {
    if (segOf.has(box)) return;
    const thumb = doc.createElement("span");
    thumb.className = "pn-thumb is-instant";
    thumb.setAttribute("aria-hidden", "true");
    box.prepend(thumb);
    box.classList.add("pn-thumbed");
    const info = { thumb, on, lastX: null, raf: 0 };
    segOf.set(box, info);
    const schedule = () => {
      if (info.raf) return;
      info.raf = requestAnimationFrame(() => { info.raf = 0; placeThumb(box); });
    };
    // Ignora as próprias trocas de classe (medição) para não entrar em ciclo.
    new MutationObserver((list) => {
      if (list.every((m) => m.target === thumb || (m.target === box && m.type === "attributes"))) return;
      schedule();
    }).observe(box, { subtree: true, attributes: true, attributeFilter: ["class", "aria-checked", "aria-selected", "hidden"], childList: true });
    segResize?.observe(box);
    placeThumb(box, { animate: false });
  }
  if (typeof ResizeObserver === "function") {
    segResize = new ResizeObserver((entries) => entries.forEach((e) => placeThumb(e.target, { animate: false })));
  }
  function scanSegs() {
    SEGS.forEach(({ sel, on }) => doc.querySelectorAll(sel).forEach((box) => setupSeg(box, on)));
  }
  // Trocar de tema muda as cores do ativo: mede de novo.
  new MutationObserver(() => {
    SEGS.forEach(({ sel }) => doc.querySelectorAll(sel).forEach((box) => placeThumb(box, { animate: false })));
  }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  // ── 3. Atalhos ao segurar o botão + ──────────────────────────────
  // Tocar continua abrindo "Adicionar ao planner". Segurar abre um menu
  // que nasce do próprio botão, com o fundo escurecido.
  const FAB_ITEMS = [
    { key: "task", label: "Tarefa", icon: "check-circle", run: () => window.openPlannerQuickAdd?.("task") },
    { key: "event", label: "Compromisso", icon: "calendar", run: () => window.openPlannerQuickAdd?.("event") },
    { key: "note", label: "Nota", icon: "note", run: () => { window.setView?.("notes"); requestAnimationFrame(() => window.startNewNote?.()); } },
    { key: "money", label: "Lançamento", icon: "bars", run: openMoneyForm },
  ];
  function openMoneyForm() {
    window.setView?.("finances");
    setTimeout(() => {
      doc.querySelector('.fin-tab-btn[data-fin-tab="lancamentos"]')?.click();
      const form = doc.querySelector(".fin-form-card");
      form?.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" });
      setTimeout(() => doc.getElementById("expenseAmount")?.focus({ preventScroll: true }), reduced() ? 0 : 320);
    }, 60);
  }
  let fabTimer = 0;
  let fabSuppressClick = false;
  let fabMenu = null;

  function closeFabMenu({ focusFab = true } = {}) {
    if (!fabMenu) return;
    const { wrap, fab, onKey } = fabMenu;
    fabMenu = null;
    doc.removeEventListener("keydown", onKey, true);
    fab.classList.remove("is-menu-open");
    fab.setAttribute("aria-expanded", "false");
    wrap.classList.add("is-leaving");
    setTimeout(() => wrap.remove(), reduced() ? 0 : 200);
    if (focusFab) fab.focus({ preventScroll: true });
  }
  function openFabMenu(fab) {
    if (fabMenu) return;
    const r = fab.getBoundingClientRect();
    const wrap = doc.createElement("div");
    wrap.className = "pn-fab-layer";
    wrap.innerHTML = `<div class="pn-fab-scrim" data-close></div>
      <div class="pn-fab-menu" role="menu" aria-label="Criar rapidamente">
        ${FAB_ITEMS.map((it, i) => `<button type="button" role="menuitem" class="pn-fab-item" data-key="${it.key}" style="--i:${i}"><span class="pn-fab-ico"><svg class="i" aria-hidden="true"><use href="#i-${it.icon}"/></svg></span><span>${it.label}</span></button>`).join("")}
      </div>`;
    const menu = wrap.querySelector(".pn-fab-menu");
    menu.style.setProperty("--fab-x", `${Math.round(r.left + r.width / 2)}px`);
    menu.style.setProperty("--fab-b", `${Math.round(innerHeight - r.top + 14)}px`);
    const onKey = (event) => {
      if (event.key === "Escape") { event.preventDefault(); closeFabMenu(); return; }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Tab") return;
      const items = [...menu.querySelectorAll(".pn-fab-item")];
      const at = items.indexOf(doc.activeElement);
      event.preventDefault();
      const step = event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey) ? -1 : 1;
      items[(at + step + items.length) % items.length].focus();
    };
    wrap.addEventListener("click", (event) => {
      if (event.target.closest("[data-close]")) { closeFabMenu(); return; }
      const item = event.target.closest(".pn-fab-item");
      if (!item) return;
      const def = FAB_ITEMS.find((it) => it.key === item.dataset.key);
      closeFabMenu({ focusFab: false });
      def?.run();
    });
    doc.body.appendChild(wrap);
    fab.classList.add("is-menu-open");
    fab.setAttribute("aria-expanded", "true");
    fabMenu = { wrap, fab, onKey };
    doc.addEventListener("keydown", onKey, true);
    try { navigator.vibrate?.(8); } catch { /* sem vibração */ }
    requestAnimationFrame(() => menu.querySelector(".pn-fab-item")?.focus({ preventScroll: true }));
  }
  function bindFab() {
    const fab = doc.getElementById("bottomNavFab");
    if (!fab || fab.dataset.pnHold) return;
    fab.dataset.pnHold = "1";
    fab.setAttribute("aria-haspopup", "menu");
    fab.setAttribute("aria-expanded", "false");
    fab.setAttribute("aria-description", "Toque e segure para criar nota, tarefa, compromisso ou lançamento");
    const cancel = () => { clearTimeout(fabTimer); fabTimer = 0; };
    fab.addEventListener("pointerdown", (event) => {
      if (event.button > 0) return;
      cancel();
      fabTimer = setTimeout(() => { fabTimer = 0; fabSuppressClick = true; release(false); openFabMenu(fab); }, 420);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((type) => fab.addEventListener(type, cancel));
    fab.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      cancel();
      fabSuppressClick = true;
      openFabMenu(fab);
    });
  }
  // O clique que vem depois de segurar não pode abrir a janela normal.
  doc.addEventListener("click", (event) => {
    if (!fabSuppressClick) return;
    if (event.target.closest?.("#bottomNavFab")) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    fabSuppressClick = false;
  }, true);

  // ── 4. Pilha de avisos ───────────────────────────────────────────
  // Um aviso novo chegando com outro na tela: o anterior recua para trás
  // e some, em vez de o texto trocar de repente.
  window.pnToastGhost = (toast) => {
    if (!canAnimate || reduced() || !toast?.isConnected) return;
    const r = toast.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const ghost = toast.cloneNode(true);
    ghost.removeAttribute("id");
    ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    ghost.setAttribute("aria-hidden", "true");
    ghost.classList.add("pn-toast-ghost");
    ghost.classList.remove("is-bump");
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const z = parseInt(getComputedStyle(toast).zIndex, 10);
    if (Number.isFinite(z)) ghost.style.zIndex = String(z - 1);
    doc.body.appendChild(ghost);
    ghost.animate([
      { translate: "0 0", scale: "1", opacity: 0.95 },
      { translate: "0 -16px", scale: ".94", opacity: 0.6, offset: 0.45 },
      { translate: "0 -22px", scale: ".9", opacity: 0 },
    ], { duration: 520, easing: "cubic-bezier(.2,.8,.3,1)", fill: "forwards" }).finished.finally(() => ghost.remove());
  };

  // ── 5. Botão ímã (computador) ────────────────────────────────────
  const MAG_SEL = ".bd-btn--primary, .primary-button, .bp-new, .pn-confirm-btn.is-ok";
  let magEl = null;
  doc.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || !finePointer() || reduced()) return;
    const el = event.target.closest?.(MAG_SEL);
    if (magEl && magEl !== el) { magEl.style.translate = ""; magEl.classList.remove("pn-mag-live"); magEl = null; }
    if (!el || el.disabled) return;
    const r = el.getBoundingClientRect();
    if (r.width > 360) return; // botões largos (formulário inteiro) não se mexem
    magEl = el;
    el.classList.add("pn-mag", "pn-mag-live");
    const dx = (event.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const dy = (event.clientY - (r.top + r.height / 2)) / (r.height / 2);
    el.style.translate = `${(dx * 4).toFixed(1)}px ${(dy * 3).toFixed(1)}px`;
  }, { passive: true });
  doc.addEventListener("pointerleave", (event) => { if (magEl && (event.target === magEl || event.target === root)) { magEl.style.translate = ""; magEl.classList.remove("pn-mag-live"); magEl = null; } }, true);

  // ── 6. Carrossel com profundidade (celular) ──────────────────────
  // O cartão que entra ou sai pela borda fica um pouco menor e mais claro.
  function bindDepth(track) {
    if (!track || track.dataset.pnDepth) return;
    track.dataset.pnDepth = "1";
    let raf = 0;
    const paint = () => {
      raf = 0;
      const scrolls = track.scrollWidth > track.clientWidth + 4 && getComputedStyle(track).overflowX !== "visible";
      const kids = [...track.children].filter((c) => c.offsetParent !== null);
      if (!scrolls || reduced()) { kids.forEach((c) => { c.style.scale = ""; c.style.opacity = ""; }); return; }
      const box = track.getBoundingClientRect();
      kids.forEach((c) => {
        // Quanto do cartão está fora da área visível (0 = inteiro à vista).
        const r = c.getBoundingClientRect();
        const seen = Math.max(0, Math.min(r.right, box.right) - Math.max(r.left, box.left));
        const d = 1 - Math.min(1, seen / Math.max(1, r.width));
        c.style.scale = String(1 - d * 0.06);
        c.style.opacity = String(1 - d * 0.3);
      });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    track.addEventListener("scroll", schedule, { passive: true });
    addEventListener("resize", schedule, { passive: true });
    new MutationObserver(schedule).observe(track, { childList: true });
    schedule();
  }

  // ── 7. Estrela que enche como líquido ────────────────────────────
  function ensureLiquidDefs() {
    if (doc.getElementById("pnLiquid")) return;
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.position = "absolute";
    svg.innerHTML = `<defs><linearGradient id="pnLiquid" x1="0" y1="1" x2="0" y2="0">
      <stop class="pn-liquid-on" offset="0"><animate attributeName="offset" values="0;1" dur=".52s" begin="indefinite" fill="freeze" calcMode="spline" keySplines=".3 .7 .3 1"/></stop>
      <stop class="pn-liquid-off" offset="0"><animate attributeName="offset" values="0;1" dur=".52s" begin="indefinite" fill="freeze" calcMode="spline" keySplines=".3 .7 .3 1"/></stop>
    </linearGradient></defs>`;
    doc.body.appendChild(svg);
  }
  window.pnLiquidFill = (star) => {
    if (reduced() || !star?.classList.contains("is-on")) return;
    const icon = star.querySelector("svg");
    if (!icon) return;
    ensureLiquidDefs();
    icon.setAttribute("fill", "url(#pnLiquid)");
    doc.querySelectorAll("#pnLiquid animate").forEach((a) => { try { a.beginElement(); } catch { /* sem SMIL */ } });
    setTimeout(() => { if (icon.isConnected && star.classList.contains("is-on")) icon.setAttribute("fill", "currentColor"); }, 560);
  };

  // ── 8. Texto que se decifra (nota destrancada) ───────────────────
  const GLYPHS = "abcdefghijklmnopqrstuvwxyz0123456789#%&*+=";
  function scramble(el, duration = 560) {
    if (reduced() || !el || el.__pnScramble) return;
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) nodes.push({ node: walker.currentNode, text: walker.currentNode.nodeValue });
    if (!nodes.length) return;
    el.__pnScramble = true;
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      nodes.forEach(({ node, text }) => {
        if (!node.isConnected) return;
        const keep = Math.floor(text.length * p);
        let out = text.slice(0, keep);
        for (let i = keep; i < text.length; i++) out += /\s/.test(text[i]) ? text[i] : GLYPHS[(Math.random() * GLYPHS.length) | 0];
        node.nodeValue = out;
      });
      if (p < 1) requestAnimationFrame(tick);
      else { nodes.forEach(({ node, text }) => { node.nodeValue = text; }); el.__pnScramble = false; }
    };
    requestAnimationFrame(tick);
  }
  window.pnScramble = scramble;
  doc.addEventListener("pn:vault-open", () => {
    requestAnimationFrame(() => doc.querySelectorAll(".bn-card.is-locked").forEach((card) => {
      card.querySelectorAll(":scope > h4, :scope > p, :scope > .bn-card-body").forEach((el) => scramble(el));
    }));
  });

  // ── 9. Botão que vira barra de progresso ─────────────────────────
  // A tarefa roda já, dentro do próprio toque (o iPhone só deixa abrir o
  // PDF assim); o botão vira barra, enche e mostra "Pronto".
  window.pnProgressButton = (btn, work, { onDone } = {}) => {
    let out;
    const run = () => { try { out = work?.(); } catch (error) { console.error(error); } };
    if (!btn?.isConnected || reduced()) { run(); onDone?.(); return out; }
    const label = btn.querySelector("span");
    const original = label ? label.textContent : "";
    btn.classList.add("pn-progressable", "is-progress");
    btn.style.setProperty("--pn-p", "0");
    btn.setAttribute("aria-busy", "true");
    void btn.offsetWidth; // fixa o 0 antes do trabalho
    run();
    const finish = () => {
      btn.style.setProperty("--pn-p", "1");
      setTimeout(() => {
        btn.classList.add("is-done");
        btn.removeAttribute("aria-busy");
        if (label) label.textContent = "Pronto";
      }, 420);
      setTimeout(() => {
        if (onDone) { onDone(); return; }
        btn.classList.remove("is-progress", "is-done");
        btn.style.removeProperty("--pn-p");
        if (label) label.textContent = original;
      }, 1250);
    };
    // "Gerando…" só quando a tarefa realmente continua depois do toque.
    if (out && typeof out.then === "function") { if (label) label.textContent = "Gerando…"; btn.style.setProperty("--pn-p", ".7"); out.finally(finish); }
    else requestAnimationFrame(finish);
    return out;
  };

  // ── 10. Janelas de baixo: arrastar e arremessar para fechar ──────
  // No celular as janelas sobem como folha e mostram a alça, mas só
  // fechavam no X. Agora puxar pelo topo acompanha o dedo; soltar depois
  // de ~30% da altura, ou com um "arremesso" rápido, fecha pelo próprio X
  // (o app limpa tudo como sempre). Para cima estica só um pouco.
  const SHEETS = [
    { card: ".modal-backdrop:not([hidden]) > .modal-card", grip: ".modal-header", close: ".modal-header .icon-button, .modal-header [aria-label='Fechar']" },
    { card: "#bdNotif:not([hidden]) .bd-notif-panel", grip: ".bd-notif-head, .bd-notif-grab", close: ".bd-notif-head [data-notif-close]" },
  ];
  const narrow = () => {
    try { return window.matchMedia("(max-width: 760px)").matches; } catch { return false; }
  };
  let fling = null;
  doc.addEventListener("pointerdown", (e) => {
    if (fling || !e.isPrimary || e.button > 0 || !narrow()) return;
    if (e.target.closest?.("button, a, input, select, textarea, label, [contenteditable='true']")) return;
    for (const s of SHEETS) {
      const card = e.target.closest?.(s.card);
      if (!card) continue;
      const nearTop = e.clientY - card.getBoundingClientRect().top < 28;
      if ((!e.target.closest(s.grip) && !nearTop) || card.scrollTop > 0) return;
      const closeBtn = card.querySelector(s.close);
      if (!closeBtn) return;
      fling = { card, closeBtn, id: e.pointerId, y0: e.clientY, y: e.clientY, t: e.timeStamp, v: 0, dy: 0, on: false };
      return;
    }
  }, true);
  doc.addEventListener("pointermove", (e) => {
    if (!fling || e.pointerId !== fling.id) return;
    const f = fling;
    const raw = e.clientY - f.y0;
    if (!f.on) {
      if (Math.abs(raw) < 6) return;
      if (raw < 0) { fling = null; return; }
      f.on = true;
      try { f.card.setPointerCapture?.(e.pointerId); } catch { /* segue sem captura */ }
      f.card.style.transition = "none";
      f.card.style.animation = "none";
      f.card.classList.add("pn-flinging");
    }
    const dt = Math.max(1, e.timeStamp - f.t);
    f.v = 0.8 * ((e.clientY - f.y) / dt) + 0.2 * f.v;
    f.y = e.clientY;
    f.t = e.timeStamp;
    f.dy = raw >= 0 ? raw : -Math.min(14, Math.sqrt(-raw) * 2);
    f.card.style.transform = `translateY(${f.dy.toFixed(1)}px)`;
  });
  const flingEnd = (e) => {
    if (!fling || e.pointerId !== fling.id) return;
    const f = fling;
    fling = null;
    if (!f.on) return;
    const h = f.card.offsetHeight || innerHeight;
    const close = e.type !== "pointercancel" && (f.dy > Math.min(140, h * 0.3) || (f.v > 0.55 && f.dy > 20));
    const from = `translateY(${f.dy.toFixed(1)}px)`;
    const clear = () => {
      f.card.style.transform = "";
      f.card.style.transition = "";
      f.card.style.animation = "";
      f.card.classList.remove("pn-flinging");
    };
    f.card.style.transform = "";
    if (!close) {
      if (canAnimate && !reduced()) f.card.animate([{ transform: from }, { transform: "none" }], { duration: 420, easing: SPRING }).finished.catch(() => {}).finally(clear);
      else clear();
      return;
    }
    // Quanto mais rápido o arremesso, mais curta a saída.
    const dur = Math.round(Math.max(140, Math.min(280, (h - f.dy) / Math.max(f.v, 1.3))));
    const anim = canAnimate ? f.card.animate([{ transform: from }, { transform: `translateY(${h + 24}px)` }], { duration: dur, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "forwards" }) : null;
    const done = () => {
      f.closeBtn.click();
      requestAnimationFrame(() => { anim?.cancel(); clear(); });
    };
    if (anim) anim.finished.then(done, done);
    else done();
  };
  doc.addEventListener("pointerup", flingEnd);
  doc.addEventListener("pointercancel", flingEnd);

  // ── 11. Deslizar entre abas (celular) ───────────────────────────
  // Em Finanças e no Planner, passar o dedo para o lado no conteúdo troca
  // para a aba vizinha (a pílula das abas acompanha). Nada muda quando o
  // toque começa num campo, numa faixa que rola para o lado (carrossel,
  // semana, dias) ou na beirada da tela (voltar do navegador).
  const TABSETS = [
    { panel: "#financesView .fin-tab-panel", tabs: "#financesView .fin-tabs > [data-fin-tab]" },
    { panel: "#plannerView .planner-subview", tabs: "#plannerView .planner-tabs > [data-planner-tab]" },
  ];
  const scrollsX = (el, stop) => {
    for (let n = el; n && n !== stop; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 2) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === "auto" || ox === "scroll") return true;
      }
    }
    return false;
  };
  let tabSwipe = null;
  doc.addEventListener("touchstart", (e) => {
    tabSwipe = null;
    if (e.touches.length !== 1 || !narrow()) return;
    const p = e.touches[0];
    if (p.clientX < 24 || p.clientX > innerWidth - 24) return;
    const t = e.target;
    if (t.closest?.("input, textarea, select, [contenteditable='true'], [draggable='true'], [role='dialog'], .modal-backdrop, .pd-strip, .hb-check")) return;
    for (const s of TABSETS) {
      const panel = t.closest?.(s.panel);
      if (!panel) continue;
      if (scrollsX(t, panel.parentElement)) return;
      tabSwipe = { s, panel, x: p.clientX, y: p.clientY, t: e.timeStamp, dx: 0, lock: 0 };
      return;
    }
  }, { passive: true });
  doc.addEventListener("touchmove", (e) => {
    const sw = tabSwipe;
    if (!sw) return;
    const p = e.touches[0];
    const dx = p.clientX - sw.x;
    const dy = p.clientY - sw.y;
    if (!sw.lock) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      sw.lock = Math.abs(dx) > Math.abs(dy) * 1.6 ? 1 : -1;
      if (sw.lock < 0) { tabSwipe = null; return; }
    }
    sw.dx = dx;
    if (reduced()) return;
    // O conteúdo segue o dedo com resistência: sinal de que vai trocar.
    sw.panel.style.transition = "none";
    sw.panel.style.transform = `translateX(${(dx * 0.22).toFixed(1)}px)`;
  }, { passive: true });
  const tabSwipeEnd = (e) => {
    const sw = tabSwipe;
    tabSwipe = null;
    if (!sw || sw.lock !== 1) return;
    const { s, panel, dx } = sw;
    const from = `translateX(${(dx * 0.22).toFixed(1)}px)`;
    panel.style.transform = "";
    panel.style.transition = "";
    const tabs = [...doc.querySelectorAll(s.tabs)].filter((b) => !b.hidden && b.offsetParent !== null);
    const cur = tabs.findIndex((b) => b.classList.contains("active"));
    const v = Math.abs(dx) / Math.max(1, e.timeStamp - sw.t);
    const go = e.type === "touchend" && (Math.abs(dx) > 70 || (v > 0.5 && Math.abs(dx) > 30));
    const next = cur + (dx < 0 ? 1 : -1);
    const back = () => { if (canAnimate && !reduced() && dx) panel.animate([{ transform: from }, { transform: "none" }], { duration: 380, easing: SPRING }); };
    if (!go || cur < 0 || next < 0 || next >= tabs.length) { back(); return; }
    tabs[next].click();
    try { navigator.vibrate?.(6); } catch { /* sem vibração */ }
    if (!canAnimate || reduced()) return;
    // A aba nova chega pelo lado de onde o dedo veio.
    requestAnimationFrame(() => {
      const shown = [...doc.querySelectorAll(s.panel)].find((el) => el !== panel && el.offsetParent !== null);
      shown?.animate([{ transform: `translateX(${dx < 0 ? 28 : -28}px)`, opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 320, easing: "cubic-bezier(.22, 1, .36, 1)" });
    });
  };
  doc.addEventListener("touchend", tabSwipeEnd, { passive: true });
  doc.addEventListener("touchcancel", tabSwipeEnd, { passive: true });

  // ── Inicialização ────────────────────────────────────────────────
  let scanRaf = 0;
  function scanAll() {
    scanRaf = 0;
    scanSegs();
    bindFab();
    bindDepth(doc.getElementById("bdKpis"));
    bindDepth(doc.querySelector("#financesView .bf-kpis"));
  }
  const start = () => {
    scanAll();
    new MutationObserver(() => { if (!scanRaf) scanRaf = requestAnimationFrame(scanAll); }).observe(doc.body, { childList: true, subtree: true });
  };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
