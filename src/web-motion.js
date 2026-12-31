/* PulseNote — movimento da versão de navegador (web-motion.js)
   Par do web.css. Não depende do app.js: observa o que ele já faz
   (body[data-active-view], .active nos itens da barra, data-theme) e
   acrescenta os momentos de movimento por cima.
   - Indicador que desliza na barra lateral + barra recolhível ( [ )
   - Atalhos: G e depois I/P/N/F/A/C para trocar de área, ? para a lista
   - Topo que se compacta ao rolar e linha de progresso ao trocar de área
   - Números de dinheiro que contam até o valor ao abrir a área
   - Blocos que entram ao aparecer na rolagem
   - Brilho que acompanha o cursor nos cartões
   - Troca de tema com revelação circular (View Transitions)
   Tudo desliga com "reduzir movimento" — do aparelho ou escolhido no app
   (Configurações → Aparência → Movimento). */
(() => {
  "use strict";
  const doc = document;
  const root = doc.documentElement;

  // ── Preferência de movimento do próprio app ──────────────────
  // "auto" segue o aparelho; "full" mantém as animações mesmo quando o
  // sistema pede menos movimento (no Windows, "Efeitos de animação"
  // desligado faz o navegador pedir isso e o app ficava parado);
  // "reduced" desliga mesmo com o aparelho animando.
  const MOTION_KEY = "pulsenote-motion";
  const readMotion = () => { try { const v = localStorage.getItem(MOTION_KEY); return v === "full" || v === "reduced" ? v : "auto"; } catch { return "auto"; } };
  let motionPref = readMotion();
  const nativeMatchMedia = window.matchMedia ? window.matchMedia.bind(window) : null;
  function fakeList(media, matches) {
    return { media, matches, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } };
  }
  // Todo o app (app.js e este arquivo) pergunta ao navegador por
  // "prefers-reduced-motion"; a resposta passa a respeitar a escolha.
  if (nativeMatchMedia) {
    window.matchMedia = (query) => {
      const q = String(query);
      if (motionPref !== "auto" && q.includes("prefers-reduced-motion")) {
        const wantsReduce = motionPref === "reduced";
        return fakeList(q, /reduce/.test(q) ? wantsReduce : !wantsReduce);
      }
      return nativeMatchMedia(q);
    };
  }
  // As folhas de estilo também: as regras @media de movimento são
  // religadas/desligadas conforme a escolha.
  const originalMedia = new WeakMap();
  function retuneRules(rules) {
    for (const rule of rules) {
      if (rule.media && rule.cssRules) {
        if (!originalMedia.has(rule)) originalMedia.set(rule, rule.media.mediaText);
        const orig = originalMedia.get(rule);
        if (/prefers-reduced-motion/.test(orig)) {
          const isReduce = /prefers-reduced-motion:\s*reduce/.test(orig);
          let next = orig;
          if (motionPref === "full") next = isReduce ? "not all" : orig.replace(/\(\s*prefers-reduced-motion:\s*no-preference\s*\)/g, "(min-width: 0px)");
          if (motionPref === "reduced") next = isReduce ? orig.replace(/\(\s*prefers-reduced-motion:\s*reduce\s*\)/g, "(min-width: 0px)") : "not all";
          if (rule.media.mediaText !== next) rule.media.mediaText = next;
        }
      }
      if (rule.cssRules) retuneRules(rule.cssRules);
    }
  }
  function retuneSheets() {
    for (const sheet of doc.styleSheets) {
      let rules = null;
      try { rules = sheet.cssRules; } catch { continue; } // folhas de outro domínio
      if (rules) retuneRules(rules);
    }
  }
  function setMotion(pref, { save = true } = {}) {
    motionPref = pref;
    root.dataset.motion = pref;
    if (save) { try { localStorage.setItem(MOTION_KEY, pref); } catch { /* sem armazenamento */ } }
    retuneSheets();
    doc.dispatchEvent(new CustomEvent("pn:motion", { detail: pref }));
  }
  root.dataset.motion = motionPref;
  retuneSheets();
  // Estilos que chegam depois (avisos, banners) também seguem a escolha.
  new MutationObserver(() => retuneSheets()).observe(doc.head, { childList: true });
  addEventListener("load", retuneSheets, { once: true });
  window.pnSetMotion = setMotion;

  const mq = (q) => { try { return window.matchMedia(q); } catch { return { matches: false, addEventListener() {} }; } };
  const desktop = mq("(min-width: 761px)");
  const finePointer = mq("(hover: hover) and (pointer: fine)");
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SIDE_KEY = "pulsenote-side-collapsed";

  // Último ponto tocado/clicado: origem da revelação circular do tema.
  let lastPoint = { x: innerWidth / 2, y: 80 };
  doc.addEventListener("pointerdown", (e) => { lastPoint = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

  // ── Troca de tema com revelação circular ─────────────────────
  // app.js chama window.pnWithThemeTransition(run) quando existe.
  window.pnWithThemeTransition = (run) => {
    const before = root.getAttribute("data-theme");
    if (calm() || typeof doc.startViewTransition !== "function") { run(); return; }
    let changed = false;
    const t = doc.startViewTransition(() => { run(); changed = root.getAttribute("data-theme") !== before; });
    t.ready.then(() => {
      if (!changed) return;
      const { x, y } = lastPoint;
      const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 620, easing: "cubic-bezier(.22, 1, .36, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
  };

  function ready(fn) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", fn, { once: true });
    else fn();
  }

  ready(() => {
    const nav = doc.querySelector(".bd-sidebar .bd-nav");
    const sidebar = doc.querySelector(".bd-sidebar");
    const topbar = doc.querySelector(".bd-topbar");
    if (!nav || !sidebar || !topbar) return;

    // ── Barra lateral: indicador que desliza ────────────────────
    const ink = doc.createElement("i");
    ink.className = "pn-nav-ink is-off";
    ink.setAttribute("aria-hidden", "true");
    nav.prepend(ink);
    nav.classList.add("has-ink");
    let inkPlaced = false;
    function moveInk({ instant = false } = {}) {
      const active = nav.querySelector(".bd-nav-item.active");
      // toggle() só com mudança real: reescrever a classe gera registro de
      // mutação, e o observador da barra entraria em laço.
      const off = !active || !active.offsetParent;
      if (ink.classList.contains("is-off") !== off) ink.classList.toggle("is-off", off);
      if (off) return;
      if (instant || !inkPlaced || calm()) ink.style.transition = "none";
      ink.style.setProperty("--pn-ink-y", `${active.offsetTop}px`);
      ink.style.height = `${active.offsetHeight}px`;
      ink.style.width = `${active.offsetWidth}px`;
      ink.style.left = `${active.offsetLeft}px`;
      if (ink.style.transition === "none") requestAnimationFrame(() => requestAnimationFrame(() => { ink.style.transition = ""; }));
      inkPlaced = true;
    }

    // Atalhos nos itens (só para leitores de tela — as letrinhas visíveis
    // ao passar o mouse saíram) + dica de nome para a barra recolhida.
    const KEYS = { dashboard: "i", planner: "p", notes: "n", finances: "f", settings: "c" };
    doc.querySelectorAll(".bd-sidebar [data-nav]").forEach((item) => {
      const label = item.querySelector("span")?.textContent.trim();
      if (label) item.dataset.tip = label;
      const key = KEYS[item.dataset.view];
      if (key) item.setAttribute("aria-keyshortcuts", `G ${key.toUpperCase()}`);
    });

    // ── Barra recolhível ────────────────────────────────────────
    const brand = sidebar.querySelector(".bd-brand");
    const toggle = doc.createElement("button");
    toggle.type = "button";
    toggle.className = "pn-side-toggle";
    toggle.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-chev-left"/></svg>';
    if (!doc.getElementById("i-chev-left")) toggle.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6l-6 6 6 6"/></svg>';
    brand?.after(toggle);
    let sideAnimTimer = 0;
    function setCollapsed(on, { save = true } = {}) {
      if (save && !calm()) {
        root.classList.add("pn-side-animating");
        clearTimeout(sideAnimTimer);
        sideAnimTimer = setTimeout(() => root.classList.remove("pn-side-animating"), 480);
      }
      root.classList.toggle("pn-side-collapsed", on);
      toggle.setAttribute("aria-label", on ? "Expandir barra lateral" : "Recolher barra lateral");
      toggle.setAttribute("aria-expanded", String(!on));
      toggle.title = `${on ? "Expandir" : "Recolher"} barra ( [ )`;
      if (save) { try { localStorage.setItem(SIDE_KEY, on ? "1" : "0"); } catch { /* sem armazenamento */ } }
      // O indicador acompanha a largura nova quando a transição termina.
      setTimeout(() => moveInk({ instant: true }), calm() ? 0 : 440);
    }
    let savedCollapsed = false;
    try { savedCollapsed = localStorage.getItem(SIDE_KEY) === "1"; } catch { /* idem */ }
    setCollapsed(savedCollapsed, { save: false });
    toggle.addEventListener("click", () => setCollapsed(!root.classList.contains("pn-side-collapsed")));

    // ── Topo: chip ⌘K e linha de progresso ─────────────────────
    const actions = doc.querySelector("#bdTopActions");
    const searchLabel = actions?.querySelector(".bd-search");
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    function openPalette() {
      doc.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: !isMac, metaKey: isMac, bubbles: true }));
    }
    if (actions && searchLabel) {
      const chip = doc.createElement("button");
      chip.type = "button";
      chip.className = "pn-kbd-chip";
      chip.setAttribute("aria-label", "Buscar em tudo");
      chip.setAttribute("aria-keyshortcuts", isMac ? "Meta+K" : "Control+K");
      chip.innerHTML = `<svg class="i" aria-hidden="true"><use href="#i-search"/></svg><span>Buscar</span><kbd>${isMac ? "⌘" : "Ctrl"}</kbd><kbd>K</kbd>`;
      chip.addEventListener("click", openPalette);
      searchLabel.before(chip);
    }
    const routeBar = doc.createElement("i");
    routeBar.className = "pn-route-bar";
    routeBar.setAttribute("aria-hidden", "true");
    topbar.append(routeBar);

    // Topo ao rolar (todas as larguras). Com folga entre ligar e desligar
    // para o topo não "piscar" quando a rolagem para perto do limite.
    let ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const on = doc.body.classList.contains("pn-scrolled");
        if (!on && scrollY > 16) doc.body.classList.add("pn-scrolled");
        else if (on && scrollY < 4) doc.body.classList.remove("pn-scrolled");
        tuckTopbar();
      });
    }
    addEventListener("scroll", onScroll, { passive: true });

    // ── Celular: o topo sai do caminho ao descer e volta ao subir ─
    // Só desloca a faixa (nada muda de tamanho, então o conteúdo não pula).
    // Pede 14px na mesma direção para reagir e fica parado enquanto há algo
    // aberto ou em foco no topo.
    let tuckAnchor = 0;
    let tucked = false;
    function setTucked(on) {
      tuckAnchor = Math.max(0, scrollY);
      if (tucked === on) return;
      tucked = on;
      doc.body.classList.toggle("pn-bar-tucked", on);
    }
    function tuckTopbar() {
      const max = doc.documentElement.scrollHeight - innerHeight;
      if (desktop.matches || scrollY < 110 || topbar.querySelector(":focus-visible") || topbar.querySelector('[aria-expanded="true"]')) { setTucked(false); return; }
      if (scrollY > max) return; // quique do fim da página no iPhone
      if (tucked ? scrollY > tuckAnchor : scrollY < tuckAnchor) tuckAnchor = scrollY;
      if (Math.abs(scrollY - tuckAnchor) >= 14) setTucked(scrollY > tuckAnchor);
    }
    topbar.addEventListener("focusin", () => setTucked(false));
    desktop.addEventListener?.("change", () => setTucked(false));

    // Tocar na área em que você já está sobe a tela até o começo
    let sameTab = false;
    doc.addEventListener("pointerdown", (event) => {
      const tab = event.target.closest?.(".bd-tabbar [data-view]");
      sameTab = Boolean(tab) && tab.dataset.view === doc.body.dataset.activeView && scrollY > 40;
    }, true);
    doc.addEventListener("click", (event) => {
      if (!sameTab || !event.target.closest?.(".bd-tabbar [data-view]")) return;
      sameTab = false;
      scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
    }, true);

    // ── Valores em reais: contagem suave ────────────────────────
    // O número conta até o valor (ao abrir a área) ou do valor antigo ao
    // novo (ao registrar um gasto), sempre legível — o odômetro antigo
    // mostrava colunas de dígitos rolando que pareciam embaralhadas no meio.
    // Dígitos de largura igual + largura travada no valor final: nada ao
    // redor se mexe enquanto conta. Um leve "assentar" (sobe 3px e ganha
    // nitidez) acompanha a chegada.
    const COUNT_SEL = ".bd-kpi-value, .bf-kpi-body > strong, #bdResTotal, #bdResIn, #bdResOut, .bf-plan-hero > strong, .bs-hero-main > strong";
    const MONEY = /^([+\-−]\s?)?(R\$)(\s?)([\d.]+,\d{2})$/;
    const countLast = new WeakMap();
    const counting = new Map();
    const brl = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const parseMoney = (text) => {
      const m = MONEY.exec(text);
      if (!m) return null;
      const abs = Number(m[4].replace(/\./g, "").replace(",", "."));
      const negative = /[-−]/.test(m[1] || "");
      return { value: negative ? -abs : abs, abs, prefix: m[1] || "", sep: m[3] };
    };
    // Valores marcados com data-money="split" são escritos em partes
    // (sinal, "R$", inteiro, centavos) para a tipografia do Resultado do mês;
    // o texto lido continua o mesmo, então a contagem não muda.
    const SPLIT = /^([+\-−])?\s?R\$\s?([\d.]+)(,\d{2})$/;
    const paint = (el, text) => {
      const m = el.dataset.money === "split" ? SPLIT.exec(text) : null;
      if (!m) { el.textContent = text; return; }
      const parts = [["pn-m-sign", m[1]], ["pn-m-cur", "R$"], ["pn-m-int", m[2]], ["pn-m-dec", m[3]]].filter(([, t]) => t);
      el.replaceChildren(...parts.map(([cls, t]) => { const s = doc.createElement("span"); s.className = cls; s.textContent = t; return s; }));
    };
    const easeOut = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
    function countFinish(el, text) {
      const run = counting.get(el);
      if (!run) return;
      counting.delete(el);
      cancelAnimationFrame(run.raf);
      el.style.minWidth = run.minWidth;
      if (run.inline) el.style.display = "";
      paint(el, text);
      countLast.set(el, text);
    }
    // Leitura separada da escrita: todos os valores da área são lidos de uma
    // vez (um só cálculo de layout) e só depois começam a contar.
    function countMeasure(el) {
      const shown = el.textContent.replace(/\s+/g, " ").trim();
      // Pego no meio de uma contagem: o valor de verdade é o destino dela, não
      // o número parcial que está na tela (o cartão parava nele).
      const run = counting.get(el);
      const to = run && shown === countLast.get(el) ? run.to : shown;
      if (counting.has(el)) countFinish(el, to);
      countLast.set(el, to);
      const target = parseMoney(to);
      if (calm() || !target || !el.offsetWidth) return null;
      return { to, target, width: el.getBoundingClientRect().width, inline: getComputedStyle(el).display === "inline" };
    }
    function countStart(el, fromText, { to, target, width, inline }, { duration = 900 } = {}) {
      const from = fromText == null ? null : parseMoney(fromText);
      // Mudou de sinal (saldo virou negativo): conta a partir do zero.
      const start = from && Math.sign(from.value || 1) === Math.sign(target.value || 1) ? from.abs : 0;
      if (start === target.abs) return;
      const run = { raf: 0, minWidth: el.style.minWidth, inline, to };
      counting.set(el, run);
      if (inline) el.style.display = "inline-block";
      el.style.minWidth = `${Math.ceil(width)}px`;
      const writeAt = (abs) => {
        const text = `${target.prefix}R$${target.sep}${brl.format(abs)}`;
        if (el.textContent !== text) paint(el, text);
        countLast.set(el, text);
      };
      writeAt(start);
      el.animate?.([{ opacity: fromText == null ? 0 : 0.55, transform: "translateY(3px)", filter: "blur(1.5px)" }, { opacity: 1, transform: "none", filter: "none" }],
        { duration: Math.min(520, duration * 0.6), easing: "cubic-bezier(.2,.8,.2,1)" });
      const t0 = performance.now();
      const tick = (now) => {
        if (counting.get(el) !== run) return;
        const k = easeOut((now - t0) / duration);
        if (k < 1) {
          writeAt(start + (target.abs - start) * k);
          run.raf = requestAnimationFrame(tick);
        } else {
          countFinish(el, to);
        }
      };
      run.raf = requestAnimationFrame(tick);
    }
    function countTo(el, fromText) {
      const m = countMeasure(el);
      if (m) countStart(el, fromText, m, { duration: 650 });
    }
    // Linha dos cartões de Finanças: desenha da esquerda para a direita e a
    // bolinha final aparece quando a linha chega nela.
    function sparkEnter(section) {
      section.querySelectorAll(".bf-kpi.has-pulse").forEach((card) => {
        const svg = card.querySelector(".bf-spark");
        if (!svg || !svg.getClientRects().length) return;
        svg.animate?.([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 900, easing: "cubic-bezier(.3,.7,.2,1)" });
        card.querySelector(".bf-spark-dot")?.animate?.([{ opacity: 0, transform: "scale(.4)" }, { opacity: 1, transform: "none" }], { duration: 280, delay: 720, easing: "cubic-bezier(.3,1.5,.5,1)", fill: "backwards" });
      });
    }
    // Telas cujos números já contaram uma vez. Ao voltar para elas, os
    // valores aparecem direto: recontar do zero a cada troca fazia os
    // números sumirem por um instante (a "piscada" do Início e de Finanças,
    // que não acontecia no Planner nem nas Notas, sem valores).
    const enteredSections = new WeakSet();
    function valuesEnter(section) {
      if (calm() || !section) return;
      enteredSections.add(section);
      // Até começar a contar, o valor fica invisível: sem isso o número final
      // aparecia por um instante, voltava a zero e só então contava.
      const all = [...section.querySelectorAll(COUNT_SEL)];
      all.forEach((el) => { el.style.opacity = "0"; });
      // Depois do ajuste de tamanho da fonte do app (2 quadros).
      setTimeout(() => {
        const ready = all.filter((el) => el.getClientRects().length);
        const measured = ready.map((el) => [el, countMeasure(el)]); // só leituras
        all.forEach((el) => { el.style.opacity = ""; });
        measured.forEach(([el, m]) => { if (m) countStart(el, null, m); }); // só escritas
        sparkEnter(section);
      }, 90);
    }
    const countObserver = new MutationObserver((records) => {
      const touched = new Set();
      records.forEach((r) => { const host = (r.target.nodeType === 1 ? r.target : r.target.parentElement)?.closest?.(COUNT_SEL); if (host) touched.add(host); });
      touched.forEach((el) => {
        const now = el.textContent.replace(/\s+/g, " ").trim();
        const prev = countLast.get(el);
        if (prev === now) return; // escrita da própria contagem
        if (counting.has(el)) {
          // O app reescreveu no meio da contagem: segue do ponto atual.
          countFinish(el, now);
          if (prev && parseMoney(prev) && parseMoney(now)) countTo(el, prev);
          return;
        }
        countLast.set(el, now);
        if (!prev || doc.getElementById("appLoadingOverlay")) return;
        if (parseMoney(prev) && parseMoney(now) && el.getClientRects().length) countTo(el, prev);
      });
    });
    doc.querySelectorAll(COUNT_SEL).forEach((el) => {
      countLast.set(el, el.textContent.replace(/\s+/g, " ").trim());
      countObserver.observe(el, { childList: true, characterData: true, subtree: true });
    });
    window.pnCountEnter = valuesEnter;
    window.pnCountTo = countTo;

    // ── Valores em reais em partes (estilo Vidro) ───────────────
    // Em Início, Finanças e Planner, cada "R$ 1.234,56" vira sinal, "R$",
    // inteiro e centavos, para o CSS (glass.css) dar destaque ao inteiro e
    // deixar "R$" e centavos discretos. O texto continua idêntico (mesmos
    // caracteres e espaços), então quem lê textContent — inclusive a
    // contagem suave acima — não percebe diferença. Texto corrido (p, a não
    // ser o valor em negrito), campos, gráficos (svg), o Pulsinho e o Resultado do mês (que já
    // escreve suas partes) ficam de fora.
    const MONEY_ANY = /([+\-−]\s?)?(R\$\s?)(\d{1,3}(?:\.\d{3})*)(,\d{2})/g;
    const MONEY_SKIP = "svg, input, textarea, select, option, [contenteditable], [data-money], .pn-m, .bd-chat, .bf-rep-sum, .bd-res-trend";
    const moneyPart = (wrap, cls, text) => { const s = doc.createElement("span"); s.className = cls; s.textContent = text; wrap.append(s); };
    function moneySplit(node) {
      const text = node.nodeValue;
      const host = node.parentElement;
      if (!host || !text || !text.includes("R$") || host.closest(MONEY_SKIP)) return;
      // Em texto corrido, só o valor destacado em negrito.
      if (host.closest("p") && !host.closest("b, strong")) return;
      MONEY_ANY.lastIndex = 0;
      if (!MONEY_ANY.test(text)) return;
      MONEY_ANY.lastIndex = 0;
      const frag = doc.createDocumentFragment();
      let last = 0, long = false, m;
      while ((m = MONEY_ANY.exec(text))) {
        if (m.index > last) frag.append(text.slice(last, m.index));
        const wrap = doc.createElement("span");
        wrap.className = "pn-m";
        if (m[1]) moneyPart(wrap, "pn-m-sign", m[1]);
        moneyPart(wrap, "pn-m-cur", m[2]);
        moneyPart(wrap, "pn-m-int", m[3]);
        moneyPart(wrap, "pn-m-dec", m[4]);
        if (m[3].length >= 7) long = true; // 100.000 ou mais: valor longo
        frag.append(wrap);
        last = m.index + m[0].length;
      }
      if (last < text.length) frag.append(text.slice(last));
      node.replaceWith(frag);
      host.classList.toggle("pn-m-long", long);
    }
    function moneyScan(node) {
      if (node.nodeType === 3) { moneySplit(node); return; }
      if (node.nodeType !== 1 || node.closest(MONEY_SKIP)) return;
      const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const found = [];
      for (let t = walker.nextNode(); t; t = walker.nextNode()) if (t.nodeValue.includes("R$")) found.push(t);
      found.forEach(moneySplit);
    }
    // Síncrono (antes da pintura): o valor nunca aparece um quadro sem estilo.
    const moneyObserver = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "characterData") moneySplit(r.target);
        else r.addedNodes.forEach(moneyScan);
      }
    });
    ["dashboardView", "financesView", "plannerView"].forEach((id) => {
      const view = doc.getElementById(id);
      if (!view) return;
      moneyScan(view);
      moneyObserver.observe(view, { childList: true, characterData: true, subtree: true });
    });

    // ── Valor grande em cartão estreito: a fonte encolhe até caber ──
    // Sem isto, centavos e últimos dígitos saíam cortados em celular
    // pequeno e tablet. Só mexe quando não cabe.
    const FIT = [[".bd-kpi-value", ".bd-kpi"], [".bf-kpi-body > strong", ".bf-kpi"], ["#bdResIn, #bdResOut", ".bd-res-pair"], [".bf-plan-hero > strong", ".bf-plan-hero"]];
    function fitValue(el, box) {
      el.classList.add("pn-fit"); // com transição, a medida saía do tamanho antigo
      el.style.fontSize = "";
      el.style.whiteSpace = "nowrap"; // mede numa linha só
      const range = doc.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const frame = box.getBoundingClientRect();
      if (!text.width || !frame.width) return;
      // O par "Entrou/Saiu" divide o painel: o limite é a própria coluna.
      const column = el.closest(".bd-res-pair-copy")?.parentElement;
      const edge = column ? column.getBoundingClientRect().right - 2 : frame.right - (parseFloat(getComputedStyle(box).paddingRight) || 0);
      // Valor que corta o próprio conteúdo: vale também a borda dele.
      const own = getComputedStyle(el).overflowX !== "visible" ? el.getBoundingClientRect().right : edge;
      const room = Math.min(edge, own) - text.left;
      if (room <= 0) return;
      // O Safari arredonda diferente: confere o resultado e reduz de novo.
      const excess = () => Math.max(range.getBoundingClientRect().width - room, own < edge ? el.scrollWidth - el.clientWidth : 0);
      let size = parseFloat(getComputedStyle(el).fontSize);
      if (excess() <= 0.5) return;
      size *= room / Math.max(range.getBoundingClientRect().width, el.scrollWidth);
      for (let i = 0; i < 6 && size > 9.5; i++, size -= 0.4) {
        el.style.fontSize = `${Math.floor(size * 10) / 10}px`;
        if (excess() <= 0.5) return;
      }
      el.style.fontSize = "9.5px";
    }
    let fitQueued = false;
    const fitAll = () => {
      fitQueued = false;
      FIT.forEach(([value, frame]) => doc.querySelectorAll(value).forEach((el) => {
        const box = el.closest(frame);
        if (box) fitValue(el, box);
      }));
    };
    window.pnFitValues = () => queueFit(); // o app chama depois do ajuste dele
    const queueFit = () => { if (!fitQueued) { fitQueued = true; requestAnimationFrame(fitAll); } };
    ["dashboardView", "financesView"].forEach((id) => {
      const view = doc.getElementById(id);
      if (!view) return;
      new MutationObserver(queueFit).observe(view, { childList: true, characterData: true, subtree: true });
    });
    // Também quando a tela aparece, o cartão muda de largura, o aparelho
    // gira ou a fonte termina de carregar.
    if (window.ResizeObserver) {
      const resized = new ResizeObserver(queueFit);
      FIT.forEach(([, frame]) => doc.querySelectorAll(frame).forEach((box) => resized.observe(box)));
    }
    doc.fonts?.ready?.then(queueFit);
    queueFit();

    // ── Tarefa concluída: faíscas na caixinha ───────────────────
    function pnSpark(rect, { count = 10, colors = ["#25d388", "var(--pn-acc)", "var(--pn-acc-2)", "#ffc83d"] } = {}) {
      if (calm() || !rect) return;
      const burst = doc.createElement("div");
      burst.className = "pn-burst";
      burst.setAttribute("aria-hidden", "true");
      burst.style.left = `${rect.left + rect.width / 2}px`;
      burst.style.top = `${rect.top + rect.height / 2}px`;
      for (let i = 0; i < count; i += 1) {
        const dot = doc.createElement("i");
        dot.className = "pn-burst-dot";
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const dist = 22 + Math.random() * 18;
        const size = 4 + Math.random() * 3;
        dot.style.width = dot.style.height = `${size}px`;
        dot.style.background = dot.style.color = colors[i % colors.length];
        burst.append(dot);
        dot.animate([
          { transform: "translate(-50%, -50%) scale(.3)", opacity: 1 },
          { transform: `translate(calc(-50% + ${Math.cos(angle) * dist}px), calc(-50% + ${Math.sin(angle) * dist}px)) scale(1)`, opacity: 0 },
        ], { duration: 520 + Math.random() * 160, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "forwards" });
      }
      doc.body.append(burst);
      setTimeout(() => burst.remove(), 800);
    }
    window.pnSpark = pnSpark;
    doc.addEventListener("click", (e) => {
      const check = e.target.closest?.(".bp-check");
      if (!check || check.classList.contains("is-done")) return; // só ao concluir
      const id = check.closest("[data-task-id]")?.dataset.taskId;
      const rect = check.getBoundingClientRect();
      navigator.vibrate?.(10);
      requestAnimationFrame(() => {
        pnSpark(rect);
        const fresh = id ? doc.querySelector(`[data-task-id="${CSS.escape(id)}"] .bp-check`) : null;
        fresh?.animate?.([{ transform: "scale(.6)" }, { transform: "scale(1.18)", offset: 0.55 }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.34, 1.5, .5, 1)" });
      });
    }, true);

    // ── Entrada dos blocos ao rolar ─────────────────────────────
    const REVEAL_SEL = ".bd-card, .bn-card";
    let io = null;
    function armReveal(view) {
      io?.disconnect();
      if (calm() || !view || typeof IntersectionObserver !== "function") return;
      // Sem medir posições: o próprio observador diz, na 1ª leitura, quem já
      // está à vista (esses ficam como estão); só os de baixo esmaecem ao
      // aparecer. Medir cada cartão aqui recalculava a página na troca.
      const pending = [...view.querySelectorAll(REVEAL_SEL)].filter((el) => !(el.closest(".bd-card") !== el && el.parentElement?.closest(".bd-card")));
      if (!pending.length) return;
      const firstSeen = new WeakSet();
      io = new IntersectionObserver((entries) => {
        let i = 0;
        entries.forEach((entry) => {
          if (!firstSeen.has(entry.target)) {
            firstSeen.add(entry.target);
            if (entry.isIntersecting || !entry.boundingClientRect.height) { io.unobserve(entry.target); return; }
            if (entry.boundingClientRect.top < 0) { io.unobserve(entry.target); return; }
            return;
          }
          if (!entry.isIntersecting) return;
          io.unobserve(entry.target);
          entry.target.animate(
            [{ opacity: 0 }, { opacity: 1 }],
            { duration: 480, delay: Math.min(i++, 4) * 60, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "backwards" }
          );
        });
      }, { rootMargin: "0px 0px 60px 0px" });
      pending.forEach((el) => io.observe(el));
    }

    // ── Brilho que acompanha o cursor ───────────────────────────
    // Só uma classe + duas variáveis: o brilho é um ::after do próprio
    // cartão (web.css), sem inserir nada no conteúdo que o app redesenha.
    // Cartões com gráfico ficam de fora: repintar o brilho a cada movimento
    // do mouse forçava o gráfico inteiro a ser redesenhado e ele "engasgava".
    const SPOT_SKIP = ".bd-chat, .modal-card, .fin-form-card, .pf-hero, .bd-evo, .bf-evo, .bd-cats, .bf-cmp, .bf-an > .bd-card";
    let spotCard = null;
    doc.addEventListener("pointermove", (e) => {
      if (!finePointer.matches || !desktop.matches || calm()) return;
      const card = e.target.closest?.(".bd-card");
      if (card !== spotCard) {
        spotCard?.classList.remove("pn-spot");
        spotCard = card && !card.matches(SPOT_SKIP) ? card : null;
        spotCard?.classList.add("pn-spot");
      }
      if (!spotCard) return;
      const r = spotCard.getBoundingClientRect();
      spotCard.style.setProperty("--mx", `${Math.round(e.clientX - r.left)}px`);
      spotCard.style.setProperty("--my", `${Math.round(e.clientY - r.top)}px`);
    }, { passive: true });
    doc.addEventListener("pointerleave", () => { spotCard?.classList.remove("pn-spot"); spotCard = null; });

    // ── Troca de área ───────────────────────────────────────────
    const title = doc.querySelector("#viewTitle");
    const subtitle = doc.querySelector("#viewSubtitle");
    let current = doc.body.dataset.activeView || doc.querySelector(".view.active-view")?.id.replace(/View$/, "");
    function replay(el, cls) {
      if (!el || calm()) return;
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
    }
    // A tela de abertura ainda cobre o app (dados chegando).
    function loadingUp() {
      const el = doc.getElementById("appLoadingOverlay");
      return !!el && el.isConnected && !el.hidden && !el.classList.contains("is-leaving") && !el.classList.contains("hidden");
    }
    function onViewChange(view) {
      if (!view || view === current) return;
      current = view;
      // Medições e reinício de animação no quadro seguinte (sem recálculo
      // forçado no meio da troca de tela).
      requestAnimationFrame(() => { moveInk(); if (desktop.matches) replay(routeBar, "run"); });
      // O título já anima no app.js (uma única animação, sem sumir). Aqui
      // só garantimos que o vidro do topo some na hora — a tela nova abre
      // no topo, e o vidro esmaecendo por 0,35s parecia uma piscada.
      title?.classList.remove("pn-title-in");
      subtitle?.classList.remove("pn-title-in");
      doc.body.classList.add("pn-view-switch");
      doc.body.classList.remove("pn-scrolled", "pn-scrolling");
      setTucked(false);
      requestAnimationFrame(() => requestAnimationFrame(() => doc.body.classList.remove("pn-view-switch")));
      const section = doc.getElementById(`${view}View`);
      // Só na primeira visita os valores contam (escondidos já aqui, antes da
      // 1ª pintura da tela nova); nas seguintes aparecem direto. Com a tela
      // de abertura ainda na frente (recarregar a página já em Finanças), quem
      // conta é o firstCount, quando ela sai: contar aqui também fazia a
      // contagem recomeçar do zero no meio e os valores "descerem".
      const firstVisit = !!section && !enteredSections.has(section) && !loadingUp();
      if (firstVisit && !calm()) section.querySelectorAll(COUNT_SEL).forEach((el) => { el.style.opacity = "0"; });
      requestAnimationFrame(() => { armReveal(section); armSegs(section); if (firstVisit) valuesEnter(section); });
    }
    new MutationObserver(() => {
      const v = doc.body.dataset.activeView || doc.querySelector(".view.active-view")?.id.replace(/View$/, "");
      onViewChange(v);
    }).observe(doc.body, { attributes: true, attributeFilter: ["data-active-view"] });
    // Reserva: alguns caminhos só trocam a classe do item da barra.
    // (Só os itens da barra — nunca o próprio indicador.)
    const navObserver = new MutationObserver((records) => {
      if (!records.some((r) => r.target !== ink)) return;
      const v = nav.querySelector(".bd-nav-item.active")?.dataset.view;
      if (v) onViewChange(v); else requestAnimationFrame(() => moveInk());
    });
    nav.querySelectorAll(".bd-nav-item").forEach((item) => navObserver.observe(item, { attributes: true, attributeFilter: ["class"] }));

    // Primeira pintura: indicador no lugar, sem animar; números contam
    // quando os dados chegam (a tela de abertura sai).
    requestAnimationFrame(() => moveInk({ instant: true }));
    addEventListener("resize", () => moveInk({ instant: true }), { passive: true });
    doc.fonts?.ready?.then(() => moveInk({ instant: true }));
    const overlay = doc.getElementById("appLoadingOverlay");
    const firstCount = () => {
      const section = doc.querySelector(".view.active-view");
      armReveal(section);
      // Uma única contagem por tela: se ela já contou, não recomeça do zero.
      if (!enteredSections.has(section)) valuesEnter(section);
    };
    if (overlay && !overlay.hidden && overlay.isConnected) {
      const mo = new MutationObserver(() => {
        if (!overlay.isConnected || overlay.hidden || overlay.classList.contains("is-leaving") || overlay.classList.contains("hidden")) {
          mo.disconnect();
          setTimeout(firstCount, 120);
        }
      });
      mo.observe(overlay, { attributes: true });
      mo.observe(overlay.parentNode, { childList: true });
    } else {
      setTimeout(firstCount, 300);
    }

    // ── Destaque que desliza entre as linhas de uma lista ───────
    // Um único "fundo" por lista corre até a linha sob o mouse, em vez de
    // cada linha acender sozinha.
    const ROW_SEL = ".bd-list li, .bf-tx, .bf-mini, .bd-agenda .bd-ag, .bp-task, .bf-brow, .bf-row, .bf-member, .bf-arow, .bf-rrow, .bf-srow, .bd-res-row, .pfx-row";
    let hotRow = null;
    function rowPill(host) {
      let pill = host.querySelector(":scope > .pn-row-pill");
      if (!pill) {
        pill = doc.createElement("i");
        pill.className = "pn-row-pill snap";
        pill.setAttribute("aria-hidden", "true");
        host.prepend(pill);
        host.classList.add("pn-row-host");
      }
      return pill;
    }
    function markIcon(row) {
      const first = row.firstElementChild;
      if (first && !first.classList.contains("pn-ico") && first.offsetWidth && first.offsetWidth <= 48 && first.offsetHeight <= 48) first.classList.add("pn-ico");
    }
    function lightRow(row) {
      const host = row.parentElement;
      if (!host) return;
      const pill = rowPill(host);
      const fresh = !pill.classList.contains("on");
      if (hotRow && hotRow !== row) hotRow.classList.remove("pn-hot");
      hotRow = row;
      row.classList.add("pn-hot");
      markIcon(row);
      if (fresh) pill.classList.add("snap");
      pill.style.setProperty("--px", `${row.offsetLeft}px`);
      pill.style.setProperty("--py", `${row.offsetTop}px`);
      pill.style.setProperty("--pw", `${row.offsetWidth}px`);
      pill.style.setProperty("--ph", `${row.offsetHeight}px`);
      if (fresh) { void pill.offsetWidth; pill.classList.remove("snap"); }
      pill.classList.add("on");
    }
    function dimRows() {
      if (!hotRow) return;
      hotRow.classList.remove("pn-hot");
      hotRow.parentElement?.querySelector(":scope > .pn-row-pill")?.classList.remove("on");
      hotRow = null;
    }
    doc.addEventListener("pointerover", (e) => {
      if (!finePointer.matches || !desktop.matches) return;
      const row = e.target.closest?.(ROW_SEL);
      if (row === hotRow) return;
      if (!row) { if (hotRow && !hotRow.parentElement?.contains(e.target)) dimRows(); return; }
      if (row.parentElement !== hotRow?.parentElement) dimRows();
      lightRow(row);
    }, { passive: true });
    doc.addEventListener("pointerout", (e) => {
      if (hotRow && !e.relatedTarget) dimRows();
    }, { passive: true });
    addEventListener("scroll", () => { if (hotRow && !hotRow.matches(":hover")) dimRows(); }, { passive: true });

    // ── Toque (celular e tablet): resposta ao pressionar ────────
    // Sem mouse não há "passar por cima": a linha acende e o cartão afunda
    // de leve no instante do toque, e solta se a pessoa começar a rolar.
    const PRESS_SEL = `${ROW_SEL}, .bn-card, .bd-kpi, .bf-kpi, .bd-ts, .pfx-stat, .bf-card-tile, .bd-side-pulsinho`;
    let pressed = null;
    let pressTimer = 0;
    let pressStart = { x: 0, y: 0 };
    const release = () => {
      clearTimeout(pressTimer);
      const el = pressed;
      pressed = null;
      if (el) setTimeout(() => el.classList.remove("pn-press"), 140);
    };
    doc.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" || calm()) return;
      const el = e.target.closest?.(PRESS_SEL);
      if (!el || e.target.closest("input, textarea, select, [contenteditable]")) return;
      release();
      pressed = el;
      pressStart = { x: e.clientX, y: e.clientY };
      // Espera um pouco mais e cancela se o dedo andar: quem só está rolando
      // a tela não acende nada (antes a linha acendia e apagava ao rolar).
      pressTimer = setTimeout(() => el.classList.add("pn-press"), 110);
    }, { passive: true });
    doc.addEventListener("pointermove", (e) => {
      if (!pressed || e.pointerType === "mouse") return;
      if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 6) {
        clearTimeout(pressTimer);
        pressed.classList.remove("pn-press");
        pressed = null;
      }
    }, { passive: true });
    ["pointerup", "pointercancel", "pointerleave"].forEach((type) => doc.addEventListener(type, release, { passive: true }));
    addEventListener("scroll", () => { if (pressed) { clearTimeout(pressTimer); pressed.classList.remove("pn-press"); pressed = null; } }, { passive: true, capture: true });
    // iOS só aplica :active com algum ouvinte de toque registrado.
    doc.addEventListener("touchstart", () => {}, { passive: true });

    // ── Pílula deslizante nos seletores ─────────────────────────
    const SEG_SEL = ".bd-seg, .bf-ws";
    function placeSeg(group, { snap = false } = {}) {
      const active = group.querySelector(":scope > button.active");
      let pill = group.querySelector(":scope > .pn-seg-pill");
      if (!active || !active.offsetWidth) { if (pill) pill.style.opacity = "0"; return; }
      if (!pill) {
        pill = doc.createElement("i");
        pill.className = "pn-seg-pill snap";
        pill.setAttribute("aria-hidden", "true");
        group.prepend(pill);
        group.classList.add("pn-seg-host");
        snap = true;
      }
      if (snap || calm()) pill.classList.add("snap");
      pill.style.opacity = "";
      pill.style.setProperty("--sx", `${active.offsetLeft}px`);
      pill.style.setProperty("--sy", `${active.offsetTop}px`);
      pill.style.setProperty("--sw", `${active.offsetWidth}px`);
      pill.style.setProperty("--sh", `${active.offsetHeight}px`);
      if (pill.classList.contains("snap")) { void pill.offsetWidth; requestAnimationFrame(() => pill.classList.remove("snap")); }
    }
    const segObserver = new MutationObserver((records) => {
      const groups = new Set();
      records.forEach((r) => {
        const g = r.target.closest?.(SEG_SEL) || (r.target.matches?.(SEG_SEL) ? r.target : null);
        if (g && !(r.target.classList?.contains("pn-seg-pill"))) groups.add(g);
      });
      groups.forEach((g) => placeSeg(g, { snap: records.some((r) => r.type === "childList" && r.target === g && [...r.addedNodes].some((n) => n.nodeName === "BUTTON")) }));
    });
    function armSegs(scope = doc) {
      scope.querySelectorAll(SEG_SEL).forEach((g) => {
        if (!g.dataset.pnSeg) {
          g.dataset.pnSeg = "1";
          segObserver.observe(g, { attributes: true, attributeFilter: ["class"], subtree: true, childList: true });
        }
        placeSeg(g, { snap: true });
      });
    }
    armSegs();
    addEventListener("resize", () => doc.querySelectorAll(".pn-seg-host").forEach((g) => placeSeg(g, { snap: true })), { passive: true });

    // ── Troca de aba ────────────────────────────────────────────
    // Antes a aba nova deslizava de lado com desfoque partindo do zero, por
    // cima do esmaecimento do CSS: a área ficava vazia por alguns quadros
    // (a "piscada"). Agora o painel só esmaece pelo CSS (pnPanelIn, já
    // começando visível), igual à troca de telas.
    doc.addEventListener("click", (e) => {
      // Pastas das notas: os cartões se reorganizam em cascata.
      if (e.target.closest?.("#noteFolders button, .bn-chips button")) {
        requestAnimationFrame(() => {
          if (calm()) return;
          [...doc.querySelectorAll("#notesList > *")].slice(0, 12).forEach((card, i) => {
            card.animate?.([{ opacity: 0, transform: "translateY(12px) scale(.97)" }, { opacity: 1, transform: "none" }],
              { duration: 420, delay: i * 35, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "backwards" });
          });
        });
      }
    }, true);

    // ── Rolagem: fio de progresso e inclinação das notas ────────
    const scrollLine = doc.createElement("i");
    scrollLine.className = "pn-scroll-line";
    scrollLine.setAttribute("aria-hidden", "true");
    topbar.append(scrollLine);
    let lineTick = false;
    let lineIdle = 0;
    addEventListener("scroll", () => {
      // O fio só aparece enquanto a página está rolando e some sozinho
      // logo depois — parado, o topo fica sem nenhuma risca.
      doc.body.classList.add("pn-scrolling");
      clearTimeout(lineIdle);
      lineIdle = setTimeout(() => doc.body.classList.remove("pn-scrolling"), 900);
      if (lineTick) return;
      lineTick = true;
      requestAnimationFrame(() => {
        lineTick = false;
        const max = doc.documentElement.scrollHeight - innerHeight;
        scrollLine.style.setProperty("--pn-progress", max > 0 ? Math.min(1, scrollY / max).toFixed(4) : "0");
      });
    }, { passive: true });

    let tiltCard = null;
    doc.addEventListener("pointermove", (e) => {
      if (!finePointer.matches || !desktop.matches || calm()) return;
      const card = e.target.closest?.(".bn-card");
      if (tiltCard && tiltCard !== card) { tiltCard.style.transform = ""; tiltCard.classList.remove("pn-tilt"); }
      tiltCard = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      card.classList.add("pn-tilt");
      card.style.transform = `perspective(900px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 7).toFixed(2)}deg) translateY(-4px)`;
    }, { passive: true });

    // ── Notas: comemoração ao concluir ──────────────────────────
    // O botão afunda e volta, o check se desenha e faíscas saem dele.
    // As faíscas ficam no <body>, então seguem visíveis mesmo se a nota
    // fechar logo depois (celular).
    window.pnCelebrate = (btn, { soft = false } = {}) => {
      if (!btn || calm()) return;
      btn.classList.remove("pn-done-pop");
      void btn.offsetWidth;
      btn.classList.add("pn-done-pop");
      setTimeout(() => btn.classList.remove("pn-done-pop"), 720);
      if (soft) return;
      const r = btn.getBoundingClientRect();
      const burst = doc.createElement("div");
      burst.className = "pn-burst";
      burst.setAttribute("aria-hidden", "true");
      burst.style.left = `${r.left + r.width / 2}px`;
      burst.style.top = `${r.top + r.height / 2}px`;
      const ring = doc.createElement("i");
      ring.className = "pn-burst-ring";
      ring.style.width = `${r.width}px`;
      ring.style.height = `${r.height}px`;
      burst.append(ring);
      const colors = ["var(--pn-acc)", "var(--pn-acc-2)", "#25d388", "#ffc83d", "#ff6b9a"];
      const count = 14;
      for (let i = 0; i < count; i += 1) {
        const dot = doc.createElement("i");
        dot.className = "pn-burst-dot";
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
        const dist = Math.max(r.width, 90) * (0.42 + Math.random() * 0.3);
        const size = 6 + Math.random() * 5;
        dot.style.width = dot.style.height = `${size}px`;
        dot.style.background = colors[i % colors.length];
        dot.style.color = colors[i % colors.length];
        if (i % 3 === 0) dot.style.borderRadius = "2px";
        burst.append(dot);
        dot.animate(
          [
            { transform: "translate(-50%, -50%) scale(.4)", opacity: 0 },
            { transform: `translate(calc(-50% + ${Math.cos(angle) * dist * 0.55}px), calc(-50% + ${Math.sin(angle) * dist * 0.55}px)) scale(1)`, opacity: 1, offset: 0.35 },
            { transform: `translate(calc(-50% + ${Math.cos(angle) * dist}px), calc(-50% + ${Math.sin(angle) * dist + 18}px)) scale(.6) rotate(${Math.random() * 180}deg)`, opacity: 0 },
          ],
          { duration: 720 + Math.random() * 220, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "forwards" }
        );
      }
      ring.animate(
        [{ transform: "translate(-50%, -50%) scale(1)", opacity: 0.7 }, { transform: "translate(-50%, -50%) scale(1.35)", opacity: 0 }],
        { duration: 620, easing: "cubic-bezier(.2, .7, .3, 1)", fill: "forwards" }
      );
      doc.body.append(burst);
      setTimeout(() => burst.remove(), 1100);
    };

    // ── Notas: formatação enquanto se escreve (celular) ─────────
    // Na nota aberta a barra de formatação só aparece enquanto se escreve
    // no texto: uma pílula no fim da área visível, logo acima do teclado
    // (web.css). Enquanto se escreve no celular, a moldura da nota segue a
    // ÁREA VISÍVEL a cada quadro (topo e altura): o iPhone abre o teclado e
    // arrasta a tela sem avisar na hora, e assim cabeçalho, texto e pílula
    // ficam sempre no lugar, sem pular. No iPhone com iOS 26 o teclado já
    // tem ✓, então o "OK" sai. No computador a barra fica sempre no topo.
    const ndDetail = doc.querySelector("#noteDetailModal .bn-detail");
    const ndWrap = doc.getElementById("noteDetailModal");
    const ndBody = doc.getElementById("ndBody");
    if (ndDetail && ndWrap && ndBody) {
      const ua = navigator.userAgent || "";
      const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const safariMajor = Number((ua.match(/Version\/(\d+)/) || [])[1] || 0);
      // iOS 26 = Safari 26, o primeiro com posicionamento por âncora no CSS
      // (o app da tela de início às vezes não traz "Version/" no UA).
      const ios26 = isIOS && (safariMajor >= 26 || Boolean(window.CSS?.supports?.("anchor-name: --pn")));
      ndDetail.classList.toggle("pn-ios-floatbar", ios26);
      const phone = window.matchMedia("(max-width: 760px)");
      const ndScroll = ndDetail.querySelector(".bn-detail-scroll");

      // ── Topo como no Notas do iPhone (celular) ──────────────────
      // Antes o título, a linha de detalhes e as abas ficavam presos no alto
      // e só o texto rolava: com o teclado aberto sobrava pouca altura e,
      // conforme a escrita descia, a "barra de cima" (voltar + título) tomava
      // a tela. Agora, no celular, título, detalhes e abas moram DENTRO da
      // área que rola: sobem junto com o texto (normal ou lista numerada) e
      // o topo fica só com uma barra fina (← · título pequeno · Salvo · ⋯).
      // O título pequeno aparece quando o grande passa por baixo da barra.
      // No computador nada muda (título e abas acima da barra de formatação).
      const ndHead = ndDetail.querySelector(".bn-detail-head");
      const ndHero = ndDetail.querySelector(".bn-nd-hero");
      const ndTabsEl = doc.getElementById("ndTabs");
      const ndTitle = doc.getElementById("ndTitle");
      const ndToolbarEl = doc.getElementById("noteDetailToolbar");
      let ndMini = ndHead?.querySelector(".bn-nd-mini");
      if (ndHead && !ndMini) {
        ndMini = doc.createElement("span");
        ndMini.className = "bn-nd-mini";
        ndMini.setAttribute("aria-hidden", "true");
        ndHead.querySelector(".bn-detail-back")?.after(ndMini);
      }
      const syncMini = () => {
        if (!ndScroll || !ndHero || !ndMini) return;
        const inside = ndHero.parentElement === ndScroll;
        const scrolled = inside && ndScroll.scrollTop > 2;
        let titled = false;
        if (scrolled) {
          const titleBox = (ndTitle || ndHero).getBoundingClientRect();
          titled = titleBox.bottom < ndScroll.getBoundingClientRect().top + 6;
        }
        if (titled) ndMini.textContent = (ndTitle?.value || "").trim() || "Nota";
        ndDetail.classList.toggle("pn-nd-scrolled", scrolled);
        ndDetail.classList.toggle("pn-nd-titled", titled);
      };
      const placeHero = () => {
        if (!ndScroll || !ndHero || !ndTabsEl) return;
        // Mover um campo com foco tira o teclado: espera a pessoa sair dele.
        if (ndHero.contains(doc.activeElement) || ndTabsEl.contains(doc.activeElement)) return;
        if (phone.matches) {
          if (ndHero.parentElement !== ndScroll) ndScroll.prepend(ndHero, ndTabsEl);
        } else if (ndHero.parentElement === ndScroll && ndToolbarEl) {
          ndDetail.insertBefore(ndHero, ndToolbarEl);
          ndDetail.insertBefore(ndTabsEl, ndToolbarEl);
        }
        ndDetail.classList.toggle("pn-nd-flow", ndHero.parentElement === ndScroll);
        syncMini();
      };
      placeHero();
      phone.addEventListener?.("change", placeHero);
      ndWrap.addEventListener("focusout", () => setTimeout(placeHero, 0));
      ndScroll?.addEventListener("scroll", syncMini, { passive: true });
      ndTitle?.addEventListener("input", syncMini);
      // Nota trocada/aberta de novo: a posição de leitura volta e o topo
      // acompanha (o "scroll" de uma rolagem por código pode não vir).
      new MutationObserver(() => requestAnimationFrame(syncMini)).observe(ndWrap, { attributes: true, attributeFilter: ["hidden"] });

      // ── Deslizar da borda para voltar (celular) ─────────────────
      // Como no iPhone: arrastar a partir da borda esquerda puxa a nota para
      // a direita revelando a lista; soltar depois de ~1/3 da largura (ou
      // num gesto rápido) fecha, antes disso ela volta para o lugar. O
      // gesto pode ser interrompido e invertido no meio. Não vale escrevendo.
      const ndSheet = ndDetail;
      let edge = null;
      ndWrap.addEventListener("touchstart", (event) => {
        if (!phone.matches || ndWrap.hidden || ndDetail.classList.contains("is-writing") || event.touches.length !== 1) return;
        const t = event.touches[0];
        if (t.clientX > 24) return;
        edge = { x: t.clientX, y: t.clientY, dx: 0, t: performance.now(), v: 0, active: false };
      }, { passive: true });
      ndWrap.addEventListener("touchmove", (event) => {
        if (!edge) return;
        const t = event.touches[0];
        const dx = t.clientX - edge.x;
        const dy = t.clientY - edge.y;
        if (!edge.active) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { edge = null; return; }
          if (dx < 8) return;
          edge.active = true;
          ndWrap.classList.add("pn-edge-swipe");
        }
        event.preventDefault();
        const now = performance.now();
        const x = Math.max(0, dx);
        edge.v = (x - edge.dx) / Math.max(1, now - edge.t);
        edge.dx = x;
        edge.t = now;
        ndSheet.style.transform = `translateX(${x}px)`;
        ndWrap.style.setProperty("--pn-edge", String(Math.min(1, x / innerWidth)));
      }, { passive: false });
      const endEdge = () => {
        if (!edge) return;
        const { dx, v, active } = edge;
        edge = null;
        if (!active) return;
        const width = ndSheet.getBoundingClientRect().width || innerWidth;
        const close = dx > width * 0.33 || v > 0.55;
        const from = `translateX(${dx}px)`;
        ndSheet.style.transform = "";
        const reset = () => { ndWrap.classList.remove("pn-edge-swipe"); ndWrap.style.removeProperty("--pn-edge"); };
        if (!close) {
          ndSheet.animate([{ transform: from }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2, .9, .3, 1.1)" }).finished.finally(reset);
          return;
        }
        const out = ndSheet.animate([{ transform: from }, { transform: `translateX(${width}px)` }], { duration: Math.max(140, 260 - v * 120), easing: "cubic-bezier(.2, .8, .3, 1)", fill: "forwards" });
        const finish = () => {
          ndWrap.dataset.swipedOut = "1";
          doc.getElementById("closeNoteDetail")?.click();
          delete ndWrap.dataset.swipedOut;
          requestAnimationFrame(() => { out.cancel(); reset(); });
        };
        out.finished.then(finish, finish);
      };
      ndWrap.addEventListener("touchend", endEdge, { passive: true });
      ndWrap.addEventListener("touchcancel", endEdge, { passive: true });

      const keepWriting = () => {
        const a = doc.activeElement;
        return a === ndBody || ndBody.contains(a) || Boolean(a?.closest?.("#noteDetailToolbar, #ndLinkForm, #ndHistory"));
      };
      let last = "";
      let restH = 0; // altura da nota com o teclado fechado
      let restW = 0;
      const syncKeyboard = () => {
        const vv = window.visualViewport;
        // Escrevendo no texto ou em qualquer campo da nota (título, checklist).
        const a = doc.activeElement;
        const typing = ndDetail.classList.contains("is-writing") || (ndWrap.contains(a) && Boolean(a?.matches?.("input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable='true']")));
        const writing = typing && !ndWrap.hidden && phone.matches && Boolean(vv);
        if (!writing) {
          if (last) {
            last = "";
            ndWrap.classList.remove("pn-vv-follow", "pn-kb-open");
            ndWrap.style.removeProperty("--pn-vv-top");
            ndWrap.style.removeProperty("--pn-vvh");
          }
          return;
        }
        const top = Math.max(0, Math.round(vv.offsetTop));
        const h = Math.round(vv.height);
        const key = `${top}/${h}`;
        if (key === last) return;
        if (!last) {
          unpinRest();
          const natural = Math.round(ndWrap.getBoundingClientRect().height);
          restH = restW === innerWidth ? Math.max(restH, natural) : natural;
          restW = innerWidth;
        }
        last = key;
        ndWrap.style.setProperty("--pn-vv-top", `${top}px`);
        ndWrap.style.setProperty("--pn-vvh", `${h}px`);
        ndWrap.classList.add("pn-vv-follow");
        // Teclado aberto = área visível bem menor que a tela (ou, com teclado
        // físico, depois de um instante: ver kbFallback).
        if (Math.max(innerHeight, restH) - h > 120) openTools();
      };
      // Os detalhes e as abas saem do caminho quando o teclado abre: com o
      // título já fora da tela, o texto fica onde está (o Safari não segura).
      const openTools = () => {
        if (ndWrap.classList.contains("pn-kb-open")) return;
        const before = ndDetail.classList.contains("pn-nd-titled") ? ndBody.getBoundingClientRect().top : null;
        ndWrap.classList.add("pn-kb-open");
        if (before !== null && ndScroll) ndScroll.scrollTop += Math.round(ndBody.getBoundingClientRect().top - before);
      };

      // ── Teclado fechando (✓) sem tranco ─────────────────────────
      // Ao sair da escrita tudo voltava num quadro só: detalhes e abas
      // reapareciam empurrando o texto, a área de texto crescia e a moldura
      // pulava para o alto. Agora o texto fica parado onde a pessoa estava
      // lendo; o que precisar mesmo andar desliza junto com o teclado.
      const KB_MS = 300;
      const KB_EASE = "cubic-bezier(.32, .72, 0, 1)"; // a curva do próprio iOS
      let pinTimer = 0;
      let leaveAnims = [];
      const unpinRest = () => {
        clearTimeout(pinTimer);
        ndWrap.classList.remove("pn-kb-leaving");
        ndWrap.style.removeProperty("--pn-rest-h");
        leaveAnims.forEach((a) => a.cancel());
        leaveAnims = [];
      };
      const leaveWriting = () => {
        const was = last;
        const shift = Number(was.split("/")[0]) || 0;
        // Título grande ainda à vista: ele fica no lugar e o texto desliza.
        const hold = ndDetail.classList.contains("pn-nd-titled");
        const before = ndBody.getBoundingClientRect().top;
        const headBefore = ndHead?.getBoundingClientRect().top || 0;
        ndDetail.classList.remove("is-writing");
        syncKeyboard();
        if (!was || last || ndWrap.hidden || !ndScroll) return;
        // O iPhone pode demorar a devolver a altura da tela: até lá a nota
        // já usa a altura cheia (o que falta está atrás do teclado).
        if (restH && restW === innerWidth && phone.matches) {
          ndWrap.style.setProperty("--pn-rest-h", `${restH}px`);
          ndWrap.classList.add("pn-kb-leaving");
          pinTimer = setTimeout(unpinRest, 700);
        }
        const headShift = headBefore - (ndHead?.getBoundingClientRect().top || 0);
        const bodyTop = () => ndBody.getBoundingClientRect().top;
        if (hold) ndScroll.scrollTop += Math.round(bodyTop() - (before - headShift));
        const rest = before - headShift - bodyTop();
        syncMini();
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !ndWrap.animate) return;
        const timing = { duration: KB_MS, easing: KB_EASE };
        // A tela estava deslocada pelo teclado: desfaz no mesmo ritmo dele.
        if (shift) leaveAnims.push(ndDetail.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], timing));
        if (Math.abs(rest) > 1) {
          [ndBody, ...ndScroll.children].filter((el, i, all) => all.indexOf(el) === i && el.parentElement === ndScroll && (hold || el !== ndHero))
            .forEach((el) => leaveAnims.push(el.animate([{ transform: `translateY(${rest.toFixed(1)}px)` }, { transform: "none" }], timing)));
        }
        const foot = ndDetail.querySelector(".bn-detail-foot");
        const chips = hold ? [] : [ndHero?.querySelector(".bn-nd-chips"), ndTabsEl];
        [foot, ...chips].forEach((el) => { if (el) leaveAnims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 60, easing: "ease-out", fill: "backwards" })); });
      };
      // Segue a área visível a cada quadro, só enquanto se escreve.
      let followId = 0;
      const follow = () => {
        syncKeyboard();
        followId = last ? requestAnimationFrame(follow) : 0;
        if (!followId) syncKeyboard();
      };
      const startFollow = () => { if (!followId) followId = requestAnimationFrame(follow); };
      // Qualquer campo da nota (título, checklist): a moldura segue a área
      // visível enquanto o teclado está aberto.
      ndWrap.addEventListener("focusin", () => { syncKeyboard(); startFollow(); });
      let kbFallback = 0;
      ndBody.addEventListener("focus", () => {
        ndDetail.classList.add("is-writing");
        syncKeyboard();
        startFollow();
        clearTimeout(kbFallback);
        kbFallback = setTimeout(() => { if (ndDetail.classList.contains("is-writing")) openTools(); }, 650);
      });
      // "OK" no fim da barra (celular sem a pílula do iOS 26, que já tem ✓):
      // fecha o teclado e o rodapé volta.
      const toolbar = doc.getElementById("noteDetailToolbar");
      if (toolbar && !toolbar.querySelector(".pn-tool-done")) {
        const done = doc.createElement("button");
        done.type = "button";
        done.className = "pn-tool-done";
        // ✓ redondo, como o do teclado do iPhone (menor que "OK": cabe ao
        // lado dos 10 ícones até em tela de 320px).
        done.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-check"/></svg>';
        done.setAttribute("aria-label", "Fechar o teclado");
        done.addEventListener("mousedown", (e) => e.preventDefault());
        done.addEventListener("click", () => { ndBody.blur(); leaveWriting(); });
        toolbar.append(done);
      }
      // Toque na barra/no link: o foco pode sair do texto por um instante sem
      // que a pessoa tenha parado de escrever.
      let toolTapAt = 0;
      doc.addEventListener("pointerdown", (e) => {
        if (e.target?.closest?.("#noteDetailToolbar, #ndLinkForm, #ndHistory")) toolTapAt = Date.now();
      }, true);
      doc.addEventListener("focusout", (e) => {
        // ✓ do teclado do iPhone (ou toque fora): o foco sai da nota sem ir
        // para outro campo. Sai da escrita NA HORA — esperar deixava a
        // moldura acompanhar o teclado descendo por alguns quadros e depois
        // pular para o tamanho final (a parte de baixo tremia).
        if (!e.relatedTarget && ndWrap.contains(e.target) && Date.now() - toolTapAt > 500) {
          leaveWriting();
        }
        setTimeout(() => { if (!keepWriting()) leaveWriting(); else syncKeyboard(); }, 60);
      });
      window.visualViewport?.addEventListener("resize", syncKeyboard);
      window.visualViewport?.addEventListener("scroll", syncKeyboard);

      // ── Cursor sempre à vista (como o Notas do iPhone) ──────────
      // A pílula de formatação flutua sobre o fim do texto: escrevendo nas
      // últimas linhas visíveis, a linha do cursor ficava atrás dela. Agora,
      // a cada letra, Enter, seta ou toque, o texto rola o necessário para
      // a linha do cursor ficar com folga (~1 linha e meia) acima da pílula
      // — ou acima do fim da tela, sem pílula. Também vale no computador.
      const caretRect = () => {
        const sel = window.getSelection?.();
        if (!sel || !sel.rangeCount) return null;
        const range = sel.getRangeAt(0);
        if (!ndBody.contains(range.endContainer)) return null;
        const end = range.cloneRange();
        end.collapse(false);
        // Retângulo zerado (o Safari às vezes devolve 0,0 para o cursor numa
        // linha nova da lista): vale como "sem medida" e cai no bloco.
        const rects = [...end.getClientRects()].filter((r) => r.height > 0 || r.top !== 0 || r.left !== 0);
        if (rects.length) return rects[rects.length - 1];
        // Linha vazia (só <br>): mede o próprio bloco.
        const node = end.endContainer.nodeType === 1 ? end.endContainer : end.endContainer.parentElement;
        const child = node?.childNodes?.[end.endOffset];
        let rect = child?.getBoundingClientRect ? child.getBoundingClientRect() : null;
        if (!rect || (!rect.height && !rect.top)) rect = node?.getBoundingClientRect?.();
        if (!rect || (!rect.height && !rect.top)) return null;
        const line = parseFloat(getComputedStyle(ndBody).lineHeight) || 26;
        return { top: rect.top, bottom: Math.min(rect.bottom, rect.top + line) };
      };
      let caretFrame = 0;
      const keepCaretVisible = () => {
        caretFrame = 0;
        if (!ndScroll || ndWrap.hidden || doc.activeElement !== ndBody) return;
        const caret = caretRect();
        if (!caret) return;
        const box = ndScroll.getBoundingClientRect();
        const line = parseFloat(getComputedStyle(ndBody).lineHeight) || 26;
        // Chão = o mais alto entre: fim da área de texto, topo da pílula e
        // fim da área visível (acima do teclado). A pílula conta mesmo
        // escondida (teclado ainda abrindo): ela ocupa o mesmo lugar e
        // aparece logo depois, por cima da linha do cursor.
        const bar = doc.getElementById("noteDetailToolbar");
        const barRect = bar && getComputedStyle(bar).position === "absolute" ? bar.getBoundingClientRect() : null;
        const vv = window.visualViewport;
        let floor = box.bottom;
        if (vv && phone.matches) floor = Math.min(floor, vv.offsetTop + vv.height - (barRect?.height ? barRect.height + 10 : 0));
        if (barRect?.height) floor = Math.min(floor, barRect.top);
        floor -= Math.round(line * 0.5) + 12;
        // Teto: abaixo do degradê do alto da área de texto (14px), para a
        // linha do cursor nunca ficar meio apagada sob a barra do topo.
        const ceiling = box.top + 20;
        if (caret.bottom > floor) ndScroll.scrollTop += Math.ceil(caret.bottom - floor);
        else if (caret.top < ceiling) ndScroll.scrollTop -= Math.ceil(ceiling - caret.top);
      };
      const queueCaret = () => { if (!caretFrame) caretFrame = requestAnimationFrame(keepCaretVisible); };
      // O iPhone rola a tela sozinho logo depois de cada letra (para mostrar
      // o cursor acima do teclado, sem saber da pílula): confere de novo
      // quando ele termina, senão a linha voltava para trás da pílula.
      let caretLate = 0;
      const queueCaretSoon = () => {
        queueCaret();
        clearTimeout(caretLate);
        caretLate = setTimeout(() => { queueCaret(); caretLate = setTimeout(queueCaret, 220); }, 90);
      };
      ["input", "keyup", "focus", "pointerup"].forEach((type) => ndBody.addEventListener(type, queueCaretSoon));
      doc.addEventListener("selectionchange", () => { if (doc.activeElement === ndBody) queueCaret(); });
      // Teclado abrindo/fechando, a tela rolando ou a pílula aparecendo:
      // confere de novo.
      window.visualViewport?.addEventListener("resize", () => setTimeout(queueCaretSoon, 60));
      window.visualViewport?.addEventListener("scroll", queueCaret);
      toolbar?.addEventListener("animationend", queueCaret);
      new MutationObserver(queueCaret).observe(ndWrap, { attributes: true, attributeFilter: ["class"] });

      // Toque no espaço livre abaixo do texto: o cursor vai para o fim
      // (como no iPhone), pronto para continuar escrevendo.
      ndScroll?.addEventListener("click", (event) => {
        if (event.target !== ndScroll || ndDetail.dataset.tab === "check") return;
        const bodyRect = ndBody.getBoundingClientRect();
        if (event.clientY < bodyRect.bottom) return;
        ndBody.focus({ preventScroll: true });
        const range = doc.createRange();
        range.selectNodeContents(ndBody);
        range.collapse(false);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        queueCaret();
      });
    }

    // ── Checklist da nota: concluídos descem para o fim ─────────
    // Marcou: o item fica um instante no lugar (dá para ver o check) e então
    // desliza para o grupo "Concluídos"; desmarcou: volta para cima na hora.
    // Só muda a ordem visual (CSS order) — os índices do app continuam iguais.
    const checkList = doc.getElementById("ndChecklistItems");
    if (checkList) {
      const sinkTimers = new WeakMap();
      const flip = (mutate) => {
        if (calm()) { mutate(); return; }
        const rows = [...checkList.children];
        const before = new Map(rows.map((r) => [r, r.getBoundingClientRect().top]));
        mutate();
        rows.forEach((r) => {
          const dy = before.get(r) - r.getBoundingClientRect().top;
          if (Math.abs(dy) > 1) r.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.22, 1, .36, 1)" });
        });
      };
      const syncAll = () => checkList.querySelectorAll(".bn-check-row").forEach((r) => {
        const done = r.classList.contains("is-done");
        if (r.classList.contains("pn-sunk") !== done) r.classList.toggle("pn-sunk", done);
      });
      new MutationObserver((records) => {
        for (const rec of records) {
          if (rec.type === "childList") { syncAll(); continue; } // redesenho: sem animação
          const row = rec.target;
          if (!row.classList?.contains("bn-check-row")) continue;
          const done = row.classList.contains("is-done");
          if (done === row.classList.contains("pn-sunk")) continue;
          clearTimeout(sinkTimers.get(row));
          if (done) {
            sinkTimers.set(row, setTimeout(() => {
              if (row.isConnected && row.classList.contains("is-done") && !row.classList.contains("pn-sunk")) flip(() => row.classList.add("pn-sunk"));
            }, 650));
          } else {
            flip(() => row.classList.remove("pn-sunk"));
          }
        }
      }).observe(checkList, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
      syncAll();
    }

    // ── Pulsinho no Início: mesma altura dos blocos ao lado ─────
    // Começa na linha dos cartões de resumo e termina com o último bloco.
    const dash = doc.querySelector("#dashboardView .bd-dash");
    const dashMain = dash?.querySelector(".bd-dash-main");
    const dashKpis = dash?.querySelector(".bd-kpis");
    if (dash && dashMain && dashKpis && typeof ResizeObserver === "function") {
      // Só escreve quando a medida muda: reescrever o mesmo valor invalidava
      // o estilo e fazia a página recalcular de novo (inclusive no meio do
      // voo da abertura).
      let lastFit = "";
      const fitChat = () => {
        if (!dashMain.offsetHeight) return;
        // Começa no primeiro cartão de resumo (os KPIs).
        const anchor = dashKpis;
        const top = Math.max(0, anchor.offsetTop - dashMain.offsetTop);
        const h = Math.max(0, dashMain.offsetHeight - top);
        const key = `${top}|${h}`;
        if (key === lastFit) return;
        lastFit = key;
        dash.style.setProperty("--pn-chat-top", `${top}px`);
        dash.style.setProperty("--pn-chat-h", `${h}px`);
      };
      new ResizeObserver(fitChat).observe(dashMain);
      fitChat();
    }

    // ── Configurações → Aparência → Movimento ───────────────────
    const themeGroup = doc.getElementById("themeToggle");
    if (themeGroup && !doc.getElementById("pnMotionSeg")) {
      const OPTIONS = [["auto", "Automático"], ["full", "Sempre ligado"], ["reduced", "Reduzido"]];
      const row = doc.createElement("div");
      row.className = "pn-motion-row";
      row.innerHTML = `<div class="pn-motion-copy"><strong id="pnMotionLabel">Movimento e animações</strong><small id="pnMotionHint"></small></div>
        <div class="bd-seg pn-motion-seg" id="pnMotionSeg" role="radiogroup" aria-labelledby="pnMotionLabel">
          ${OPTIONS.map(([v, l]) => `<button type="button" role="radio" data-motion-choice="${v}">${l}</button>`).join("")}
        </div>`;
      themeGroup.after(row);
      const seg = row.querySelector("#pnMotionSeg");
      const hint = row.querySelector("#pnMotionHint");
      const systemReduces = () => nativeMatchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const sync = () => {
        seg.querySelectorAll("button").forEach((b) => {
          const on = b.dataset.motionChoice === motionPref;
          b.classList.toggle("active", on);
          b.setAttribute("aria-checked", String(on));
          b.tabIndex = on ? 0 : -1;
        });
        hint.textContent = motionPref === "full" ? "Animações sempre ativas, mesmo se o aparelho pedir menos movimento."
          : motionPref === "reduced" ? "Quase sem animações: telas trocam direto, sem efeitos."
          : systemReduces() ? "Seu aparelho está pedindo menos movimento, então o app está quase parado. Escolha “Sempre ligado” para ver as animações."
          : "Segue a configuração do aparelho.";
      };
      seg.addEventListener("click", (e) => {
        const b = e.target.closest("[data-motion-choice]");
        if (b) { setMotion(b.dataset.motionChoice); sync(); }
      });
      seg.addEventListener("keydown", (e) => {
        if (!["ArrowRight", "ArrowLeft"].includes(e.key)) return;
        e.preventDefault();
        const list = [...seg.querySelectorAll("button")];
        const i = list.findIndex((b) => b.classList.contains("active"));
        const next = list[(i + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length];
        next.click(); next.focus();
      });
      sync();
    }

    // ── Atalhos de teclado ──────────────────────────────────────
    const keysPanel = doc.createElement("div");
    keysPanel.className = "pn-keys";
    keysPanel.hidden = true;
    keysPanel.setAttribute("role", "dialog");
    keysPanel.setAttribute("aria-modal", "true");
    keysPanel.setAttribute("aria-label", "Atalhos de teclado");
    const mod = isMac ? "⌘" : "Ctrl";
    keysPanel.innerHTML = `<div class="pn-keys-card">
      <h2>Atalhos de teclado <button type="button" class="bd-icon-btn" data-pn-keys-close aria-label="Fechar"><svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button></h2>
      <ul>
        <li><span>Buscar em tudo</span><span><kbd>${mod}</kbd><kbd>K</kbd></span></li>
        <li><span>Ir para Início</span><span><kbd>G</kbd><kbd>I</kbd></span></li>
        <li><span>Ir para Planner</span><span><kbd>G</kbd><kbd>P</kbd></span></li>
        <li><span>Ir para Notas</span><span><kbd>G</kbd><kbd>N</kbd></span></li>
        <li><span>Ir para Finanças</span><span><kbd>G</kbd><kbd>F</kbd></span></li>
        <li><span>Ir para Configurações</span><span><kbd>G</kbd><kbd>C</kbd></span></li>
        <li><span>Recolher / expandir a barra</span><span><kbd>[</kbd></span></li>
        <li><span>Mostrar esta lista</span><span><kbd>?</kbd></span></li>
      </ul></div>`;
    doc.body.append(keysPanel);
    let keysReturn = null;
    const closeKeys = () => { keysPanel.hidden = true; keysReturn?.focus?.(); };
    const openKeys = () => { keysReturn = doc.activeElement; keysPanel.hidden = false; keysPanel.querySelector("[data-pn-keys-close]")?.focus(); };
    keysPanel.addEventListener("click", (e) => { if (e.target === keysPanel || e.target.closest("[data-pn-keys-close]")) closeKeys(); });

    const VIEW_BY_KEY = { i: "dashboard", h: "dashboard", p: "planner", n: "notes", f: "finances", c: "settings" };
    let gAt = 0;
    const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const modalOpen = () => [...doc.querySelectorAll(".modal-backdrop, .bn-detail-wrap, .bn-form-wrap")].some((m) => !m.hidden && m.getClientRects().length);
    doc.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !keysPanel.hidden) { e.preventDefault(); closeKeys(); return; }
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || !desktop.matches) return;
      const k = e.key.toLowerCase();
      if (k === "?" || (k === "/" && e.shiftKey)) { e.preventDefault(); keysPanel.hidden ? openKeys() : closeKeys(); return; }
      if (!keysPanel.hidden || modalOpen()) return;
      if (k === "[" && mq("(min-width: 1181px)").matches) { e.preventDefault(); setCollapsed(!root.classList.contains("pn-side-collapsed")); return; }
      if (k === "g") { gAt = performance.now(); return; }
      if (gAt && performance.now() - gAt < 1200 && VIEW_BY_KEY[k]) {
        gAt = 0;
        const btn = doc.querySelector(`.bd-sidebar [data-nav][data-view="${VIEW_BY_KEY[k]}"]`);
        if (btn) { e.preventDefault(); btn.click(); }
        return;
      }
      gAt = 0;
    });
  });
})();
