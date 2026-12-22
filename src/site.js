/* Páginas públicas: barra que recolhe ao descer e volta ao subir, parte que
   está sendo lida, "Voltar" que volta de verdade e o Pulsinho do rodapé. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else api.start(root);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Decide se a barra fica recolhida. Só muda depois de um movimento claro
  // (12 px na mesma direção), para não piscar com o dedo parado, e ignora o
  // quique do iPhone no começo e no fim da página.
  function createTuck(options) {
    var opts = options || {};
    var start = opts.start || 120;
    var step = opts.step || 12;
    var anchor = 0;
    var tucked = false;
    return function (y, max) {
      var top = Math.max(0, Math.min(y, max));
      if (top < start) { anchor = top; tucked = false; return tucked; }
      if (y > max) return tucked;
      if (tucked ? top > anchor : top < anchor) anchor = top;
      if (Math.abs(top - anchor) >= step) { tucked = top > anchor; anchor = top; }
      return tucked;
    };
  }

  function start(win) {
    var doc = win.document;
    var calm = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var bar = doc.querySelector(".s-bar");
    var foot = doc.querySelector(".s-foot");

    if (bar) {
      var tuck = createTuck();
      var now = bar.querySelector(".s-now");
      var read = bar.querySelector(".s-read");
      var heads = Array.prototype.slice.call(doc.querySelectorAll("main h2"));
      var waiting = false;
      var paint = function () {
        waiting = false;
        var y = win.scrollY;
        var max = Math.max(1, doc.documentElement.scrollHeight - win.innerHeight);
        bar.classList.toggle("is-on", y > 8);
        bar.classList.toggle("is-tucked", tuck(y, max));
        if (read) read.style.setProperty("--s-p", Math.max(0, Math.min(1, y / max)).toFixed(4));
        if (!now) return;
        var current = "";
        for (var i = 0; i < heads.length; i += 1) {
          if (heads[i].getBoundingClientRect().top > 120) break;
          current = heads[i].textContent;
        }
        if (current) now.textContent = current;
        now.classList.toggle("is-on", Boolean(current));
      };
      win.addEventListener("scroll", function () {
        if (waiting) return;
        waiting = true;
        win.requestAnimationFrame(paint);
      }, { passive: true });
      paint();
    }

    // "Voltar" volta para onde a pessoa estava; sem histórico no site, o
    // link leva para a entrada.
    var back = doc.querySelector("[data-site-back]");
    if (back) back.addEventListener("click", function (event) {
      var inside = false;
      try { inside = new URL(doc.referrer).origin === win.location.origin; } catch (e) { inside = false; }
      if (!inside || win.history.length < 2) return;
      event.preventDefault();
      // Os atalhos da própria página (#ia, #cookies…) também entram no
      // histórico; o endereço de onde a pessoa veio é o caminho certo.
      win.location.href = doc.referrer;
    });

    if (foot) {
      if (calm || !("IntersectionObserver" in win)) foot.classList.add("is-seen");
      else {
        var seen = new win.IntersectionObserver(function (entries) {
          if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
          foot.classList.add("is-seen");
          seen.disconnect();
        }, { threshold: 0.12 });
        seen.observe(foot);
      }
      var eyes = foot.querySelector(".s-peek .s-eyes");
      if (eyes && !calm && win.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        doc.addEventListener("pointermove", function (event) {
          var box = eyes.getBoundingClientRect();
          if (box.bottom < 0 || box.top > win.innerHeight) return;
          var dx = event.clientX - (box.left + box.width / 2);
          var dy = event.clientY - (box.top + box.height / 2);
          var far = Math.max(1, Math.hypot(dx, dy));
          eyes.style.setProperty("--ex", (dx / far * 5).toFixed(1) + "px");
          eyes.style.setProperty("--ey", (dy / far * 4).toFixed(1) + "px");
        }, { passive: true });
      }
    }

    // Entrar ↔ criar conta: o formulário novo entra pelo lado certo. Só na
    // troca feita pela pessoa; a primeira pintura continua parada.
    var card = doc.querySelector(".bda-card");
    if (card) card.addEventListener("click", function (event) {
      var link = event.target.closest && event.target.closest("[data-switch]");
      if (!link) return;
      card.style.setProperty("--s-from", link.getAttribute("data-switch") === "login" ? "-18px" : "18px");
      card.classList.add("s-swap");
    }, true);
  }

  return { createTuck: createTuck, start: start };
});
