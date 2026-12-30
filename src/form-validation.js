// Validação visível dos formulários (app e telas de login).
//
// Antes, campo obrigatório vazio dependia do balão nativo do navegador (que
// some sozinho e às vezes nem aparece no app instalado do iPhone) ou de um
// aviso flutuante genérico ("Preencha todos os campos"). Agora cada campo com
// problema ganha uma mensagem fixa logo abaixo dele, `aria-invalid="true"`,
// `aria-describedby` apontando para a mensagem (lida por leitores de tela via
// role="alert") e o foco vai para o primeiro campo a corrigir. A mensagem some
// assim que a pessoa corrige o campo.
//
// Regras automáticas (submit de qualquer <form> do documento):
//   [required] vazio            → "Preencha <rótulo>."
//   type="email" inválido       → "Informe um e-mail válido."
//   [minlength]                 → "Use pelo menos N caracteres."
//   type="number" com min/max   → "Use um número entre min e max."
//   [data-pn-money]             → valor em reais maior que zero
//   type="date" vazio/ inválido → "Escolha a data."
// Formulários com data-pn-validate="off" ficam de fora (ex.: chat).

const ERROR_CLASS = "pn-field-error";

function fieldLabel(field) {
  const explicit = field.dataset.pnLabel;
  if (explicit) return explicit;
  const label = field.labels?.[0];
  if (label) {
    const own = label.querySelector(".field-label, span:not(.bf-input):not(.bda-input)");
    const text = (own?.textContent || [...label.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ")).trim();
    if (text) return text.replace(/\s*\*$/, "");
  }
  return (field.getAttribute("aria-label") || field.getAttribute("placeholder") || "").replace(/^Ex\.:.*$/i, "").trim();
}

// Valor em reais como a pessoa digita. NaN quando não é um número.
//   "1.500" = mil e quinhentos (ponto separando milhar), "1.234,56",
//   "32,5" e "32.5" (teclado que só tem ponto) valem o que parecem.
export function pnParseMoney(value) {
  const raw = String(value ?? "").replace(/\s/g, "").replace(/^(-?)R\$/i, "$1");
  if (!raw) return NaN;
  const thousands = /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(raw);
  const normalized = thousands || raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : NaN;
}

// Mensagem do primeiro problema do campo, ou "" se estiver certo.
export function pnFieldProblem(field) {
  // Campo fora da tela (aba de outro tipo, seção recolhida) não bloqueia o envio.
  if (field.disabled || field.type === "hidden" || field.closest("[hidden]") || !field.getClientRects().length) return "";
  const value = String(field.value ?? "");
  const trimmed = value.trim();
  const label = fieldLabel(field);
  if (field.required && !trimmed) {
    if (field.dataset.pnMsg) return field.dataset.pnMsg;
    if (field.type === "date") return label ? `Escolha ${label.toLowerCase().startsWith("data") ? "a" : "o"} ${label.toLowerCase()}.` : "Escolha a data.";
    return label ? `Preencha “${label}”.` : "Preencha este campo.";
  }
  if (!trimmed) return "";
  if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return "Informe um e-mail válido.";
  if (field.minLength > 0 && trimmed.length < field.minLength) return `Use pelo menos ${field.minLength} caracteres.`;
  if (field.type === "number") {
    const n = Number(value);
    const min = field.min !== "" ? Number(field.min) : -Infinity;
    const max = field.max !== "" ? Number(field.max) : Infinity;
    if (!Number.isFinite(n) || n < min || n > max) return Number.isFinite(min) && Number.isFinite(max) ? `Use um número entre ${min} e ${max}.` : "Informe um número válido.";
  }
  if (field.matches("[data-pn-money]")) {
    const amount = pnParseMoney(value);
    if (!Number.isFinite(amount)) return "Use só números (ex.: 32,50).";
    if (amount <= 0) return "Informe um valor maior que zero.";
  }
  if (field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return "Escolha uma data válida.";
  return "";
}

let errorSeq = 0;
const invalidFields = new Set();
// Mostra (ou troca) a mensagem de erro de um campo.
export function pnFieldError(field, message) {
  if (!field) return;
  const id = field.dataset.pnErrorId || `pnErr${++errorSeq}`;
  field.dataset.pnErrorId = id;
  let note = document.getElementById(id);
  if (!note) {
    note = document.createElement("p");
    note.id = id;
    note.className = ERROR_CLASS;
    note.setAttribute("role", "alert");
    const anchor = field.closest(".bf-input, .bda-input, .pn-field-wrap") || field;
    anchor.insertAdjacentElement("afterend", note);
  }
  note.textContent = message;
  invalidFields.add(field);
  field.setAttribute("aria-invalid", "true");
  const described = new Set((field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean));
  described.add(id);
  field.setAttribute("aria-describedby", [...described].join(" "));
  field.closest("label, .field, .bda-field")?.classList.add("has-error");
}

export function pnClearFieldError(field) {
  if (field) invalidFields.delete(field);
  if (!field || field.getAttribute("aria-invalid") !== "true") return;
  field.removeAttribute("aria-invalid");
  const id = field.dataset.pnErrorId;
  if (id) {
    document.getElementById(id)?.remove();
    const rest = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter((x) => x && x !== id);
    if (rest.length) field.setAttribute("aria-describedby", rest.join(" "));
    else field.removeAttribute("aria-describedby");
  }
  field.closest("label, .field, .bda-field")?.classList.remove("has-error");
}

// Marca vários campos de uma vez ([[campo, mensagem], ...], só os com
// mensagem) e leva o foco ao primeiro. Devolve true se havia erro.
export function pnFlagFields(pairs) {
  const bad = pairs.filter(([field, message]) => field && message);
  pairs.forEach(([field, message]) => { if (field && !message) pnClearFieldError(field); });
  bad.forEach(([field, message]) => pnFieldError(field, message));
  if (bad.length) {
    const first = bad[0][0];
    first.focus({ preventScroll: true });
    first.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }
  return bad.length > 0;
}

// Valida todos os campos do formulário; devolve true se estiver tudo certo.
export function pnValidateForm(form) {
  const fields = [...form.querySelectorAll("input, select, textarea")]
    .filter((field) => field.required || field.matches("[data-pn-money], [minlength], [type=email], [type=number], [type=date]"));
  return !pnFlagFields(fields.map((field) => [field, pnFieldProblem(field)]));
}

let installed = false;
export function installFormValidation(root = document) {
  // Sem os balões nativos (inconsistentes e efêmeros): a validação é nossa.
  const mark = (scope) => scope.querySelectorAll?.("form:not([data-pn-validate=off])").forEach((form) => { form.noValidate = true; });
  mark(root);
  if (installed) return;
  installed = true;
  // Erro de um formulário que saiu da tela (janela fechada, aba trocada)
  // não reaparece velho na próxima abertura. Só trabalha quando há erro.
  let sweep = 0;
  const sweepHidden = () => {
    sweep = 0;
    invalidFields.forEach((field) => {
      if (!field.isConnected) { invalidFields.delete(field); return; }
      if (!field.getClientRects().length) pnClearFieldError(field);
    });
  };
  new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach((node) => {
      if (node.nodeType !== 1) return;
      if (node.matches("form:not([data-pn-validate=off])")) node.noValidate = true;
      mark(node);
    });
    if (invalidFields.size && !sweep) sweep = requestAnimationFrame(sweepHidden);
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "open"] });
  document.addEventListener("reset", (event) => {
    if (event.target instanceof HTMLFormElement) event.target.querySelectorAll("[aria-invalid=true]").forEach(pnClearFieldError);
  }, true);
  // Captura: roda antes dos handlers de submit de cada formulário e os
  // impede de rodar quando há campo a corrigir.
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.pnValidate === "off") return;
    if (!pnValidateForm(form)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  const clear = (event) => {
    const field = event.target;
    if (!(field instanceof Element) || field.getAttribute("aria-invalid") !== "true") return;
    // Some quando o campo fica certo (não a cada tecla com outro erro).
    if (!pnFieldProblem(field)) pnClearFieldError(field);
  };
  document.addEventListener("input", clear, true);
  document.addEventListener("change", clear, true);
}
