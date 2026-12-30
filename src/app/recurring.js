// LANÇAMENTOS RECORRENTES — sugestões, menu de ações e lançamento automático
// Módulo extraído do app.js. Importa do app.js pela MESMA URL versionada
// que o index.html usa (?v=84) — assim o navegador reaproveita a mesma
// instância do módulo. test/app-modules.test.js garante isso.
import {
  activeWorkspaceId, assertMonthNotClosed, bdIcon, canEditFinanceWorkspace, confirmAction, escapeHtml,
  finActiveMonth, finLogActivity, finMonthLabel, formatCurrency, formatDate, getAllCategories,
  isMonthClosed, renderFinRecurrents, renderFinances, renderRecurringSuggestions,
  requireFinanceWorkspaceEdit, saveState, showToast, state, todayIso,
} from "../app.js?v=135";
import { pnFlagFields, pnParseMoney } from "../form-validation.js?v=2";

// ============================================================
// LANÇAMENTOS RECORRENTES
// ============================================================
function recurringSuggestionsForWorkspace() {
  const detector = window.PulseRecurringDetector?.detectRecurringSuggestions;
  if (typeof detector !== "function") return [];
  return detector({
    finances: state.finances || [],
    recurrents: state.finRecurrents || [],
    workspaceId: activeWorkspaceId,
  });
}


function reviewRecurringSuggestion(key) {
  if (!requireFinanceWorkspaceEdit()) return;
  const suggestion = recurringSuggestionsForWorkspace().find((item) => item.key === key);
  if (!suggestion) {
    renderRecurringSuggestions();
    return;
  }

  document.querySelector("#finOpenRecurModal")?.click();
  const type = document.querySelector("#recurType");
  type.value = suggestion.type;
  type.dispatchEvent(new Event("change", { bubbles: true }));
  document.querySelector("#recurDesc").value = suggestion.description;
  document.querySelector("#recurAmount").value = suggestion.amount.toFixed(2).replace(".", ",");
  document.querySelector("#recurDay").value = String(suggestion.day);
  const category = document.querySelector("#recurCategory");
  if ([...category.options].some((option) => option.value === suggestion.categoryId)) {
    category.value = suggestion.categoryId;
  }
  document.querySelector("#recurDesc")?.focus();
}


// Menu contextual (estilo "•••") das recorrências: substitui os antigos
// três botões (▶ ⏭ ✕) por uma única ação que abre um pequeno menu flutuante.
let activeRecurMenuEl = null;
function closeRecurrentActionMenu() {
  activeRecurMenuEl?.remove();
  activeRecurMenuEl = null;
  document.removeEventListener("click", closeRecurrentActionMenu);
}
function openRecurrentActionMenu(anchorBtn, id) {
  if (!requireFinanceWorkspaceEdit()) return;
  closeRecurrentActionMenu();
  const rec = (state.finRecurrents || []).find((r) => r.id === id);
  if (!rec) return;
  const skipped = isRecurrentSkipped(rec, finActiveMonth);

  const menu = document.createElement("div");
  menu.className = "fin-recur-menu";
  menu.innerHTML = `
    <button type="button" data-action="apply">${bdIcon("play")}<span>Lançar agora</span></button>
    <button type="button" data-action="toggleSkip">${skipped ? `${bdIcon("undo")}<span>Reativar neste mês</span>` : `${bdIcon("arrow-right")}<span>Pular este mês</span>`}</button>
    <button type="button" data-action="delete" class="danger">${bdIcon("trash")}<span>Excluir recorrência</span></button>
  `;
  document.body.appendChild(menu);

  const rect = anchorBtn.getBoundingClientRect();
  const menuWidth = menu.offsetWidth || 200;
  const left = Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8);
  menu.style.top = `${rect.bottom + 6 + window.scrollY}px`;
  menu.style.left = `${Math.max(8, left) + window.scrollX}px`;

  menu.querySelector('[data-action="apply"]').addEventListener("click", (e) => {
    e.stopPropagation();
    applyRecurrent(id);
    closeRecurrentActionMenu();
  });
  menu.querySelector('[data-action="toggleSkip"]').addEventListener("click", (e) => {
    e.stopPropagation();
    toggleSkipRecurrentMonth(id, finActiveMonth);
    closeRecurrentActionMenu();
  });
  menu.querySelector('[data-action="delete"]').addEventListener("click", (e) => {
    e.stopPropagation();
    closeRecurrentActionMenu();
    deleteRecurrent(id);
  });

  activeRecurMenuEl = menu;
  setTimeout(() => document.addEventListener("click", closeRecurrentActionMenu), 0);
}

// Verifica se um recorrente está marcado para NÃO lançar em um mês específico
function isRecurrentSkipped(rec, monthKey) {
  return (rec.skippedMonths || []).includes(monthKey);
}

// Pula (ou reativa) uma ocorrência específica de um recorrente, sem precisar
// cancelar a recorrência inteira — útil pra, por exemplo, não lançar a
// assinatura da academia no mês em que você já pagou fora do app.
function toggleSkipRecurrentMonth(id, monthKey) {
  const rec = (state.finRecurrents || []).find((r) => r.id === id);
  if (!rec) return;
  if (!requireFinanceWorkspaceEdit(rec.workspaceId || "personal")) return;
  if (!rec.skippedMonths) rec.skippedMonths = [];
  const idx = rec.skippedMonths.indexOf(monthKey);
  if (idx >= 0) {
    rec.skippedMonths.splice(idx, 1);
    showToast(`↩️ "${rec.description}" volta a lançar em ${finMonthLabel(monthKey)}.`);
  } else {
    rec.skippedMonths.push(monthKey);
    showToast(`⏭️ "${rec.description}" não será lançado em ${finMonthLabel(monthKey)}.`);
  }
  saveState();
  renderFinRecurrents();
}

async function deleteRecurrent(id) {
  const rec = (state.finRecurrents || []).find((r) => r.id === id);
  if (!rec || !requireFinanceWorkspaceEdit(rec.workspaceId || "personal")) return;
  const ok = await confirmAction({
    title: `Excluir a recorrência “${rec.description}”?`,
    message: "Ela deixa de ser lançada nos próximos meses. Lançamentos já feitos continuam salvos.",
    confirmLabel: "Excluir",
  });
  if (!ok) return;
  state.finRecurrents = (state.finRecurrents || []).filter((r) => r.id !== id);
  saveState();
  renderFinRecurrents();
  showToast("Recorrente removido.");
}

function applyRecurrent(id) {
  const rec = (state.finRecurrents || []).find((r) => r.id === id);
  if (!rec) return;
  if (!requireFinanceWorkspaceEdit(rec.workspaceId || "personal")) return;
  if (!assertMonthNotClosed(finActiveMonth)) return;
  if (isRecurrentSkipped(rec, finActiveMonth)) {
    showToast(`"${rec.description}" está marcado para pular em ${finMonthLabel(finActiveMonth)}. Toque em ↩ pra reativar.`);
    return;
  }

  const [y, m] = finActiveMonth.split("-").map(Number);
  const day    = Math.min(rec.day, new Date(y, m, 0).getDate()); // ajusta para dias válidos do mês
  const date   = `${finActiveMonth}-${String(day).padStart(2, "0")}`;

  state.finances.unshift({
    id: crypto.randomUUID(),
    type: rec.type,
    amount: rec.amount,
    category: rec.categoryId,
    description: rec.description,
    date,
    workspaceId: rec.workspaceId || "personal",
  });
  finLogActivity("recurring", `Recorrência lançada: ${rec.description} (${formatCurrency(rec.amount)})`, rec.workspaceId || "personal");
  saveState();
  renderFinances();
  showToast(`✅ "${rec.description}" lançado em ${formatDate(date)}!`);
}

function bindFinRecurModal() {
  const modal    = document.querySelector("#finRecurModal");
  const openBtn  = document.querySelector("#finOpenRecurModal");
  const closeBtn = document.querySelector("#finCloseRecurModal");
  const saveBtn  = document.querySelector("#finSaveRecur");
  const typeSel  = document.querySelector("#recurType");
  const catSel   = document.querySelector("#recurCategory");

  function updateCatOptions() {
    const type = typeSel?.value || "despesa";
    catSel.innerHTML = getAllCategories(type).map((c) => `<option value="${c.id}">${escapeHtml(c.label)}</option>`).join("");
  }

  openBtn?.addEventListener("click", () => { updateCatOptions(); modal.hidden = false; });
  closeBtn?.addEventListener("click", () => { modal.hidden = true; });
  modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
  typeSel?.addEventListener("change", updateCatOptions);

  saveBtn?.addEventListener("click", () => {
    if (!requireFinanceWorkspaceEdit()) return;
    const desc   = document.querySelector("#recurDesc").value.trim();
    const amount = Math.round(pnParseMoney(document.querySelector("#recurAmount").value) * 100) / 100;
    const type   = typeSel.value;
    const catId  = catSel.value;
    const day    = parseInt(document.querySelector("#recurDay").value, 10);

    if (pnFlagFields([
      [document.querySelector("#recurDesc"), desc ? "" : "Descreva a recorrência (ex.: Netflix, Aluguel)."],
      [document.querySelector("#recurAmount"), amount > 0 ? "" : "Informe um valor maior que zero."],
      [document.querySelector("#recurDay"), day >= 1 && day <= 31 ? "" : "Use um dia entre 1 e 31."],
    ])) return;
    if (!state.finRecurrents) state.finRecurrents = [];
    state.finRecurrents.push({ id: crypto.randomUUID(), description: desc, amount, type, categoryId: catId, day, workspaceId: activeWorkspaceId, skippedMonths: [], createdAt: todayIso });
    finLogActivity("recurring", `Recorrência criada: ${desc} (todo dia ${day})`);
    saveState();
    renderFinRecurrents();
    modal.hidden = true;
    ["#recurDesc","#recurAmount","#recurDay"].forEach((sel) => { document.querySelector(sel).value = ""; });
    showToast("✅ Recorrente salvo!");
  });
}

// ── Lança automaticamente recorrentes com vencimento hoje que ainda não
// foram lançados no mês ativo (roda uma vez por sessão ao abrir Finanças)
function autoApplyRecurrents() {
  const today = todayIso;
  const monthKey = today.slice(0, 7);
  const [, , dd] = today.split("-").map(Number);
  let applied = false;
  let stamped = false;
  let toastDelay = 0;
  (state.finRecurrents || []).forEach((rec) => {
    const workspaceId = rec.workspaceId || "personal";
    if (!canEditFinanceWorkspace(workspaceId)) return;
    if (isMonthClosed(monthKey, workspaceId)) return;
    // Recupera o que ficou para trás no mês: antes só lançava se o app fosse
    // aberto EXATAMENTE no dia (aluguel no dia 1º sumia se a pessoa só
    // abrisse no dia 3). Agora qualquer dia já passado do mês entra, na data
    // certa, uma única vez.
    const [yy, mm] = monthKey.split("-").map(Number);
    const dueDay = Math.min(Number(rec.day) || 0, new Date(yy, mm, 0).getDate());
    if (!dueDay || dueDay > dd) return;
    if (rec.active === false) return;
    if (isRecurrentSkipped(rec, monthKey)) return;
    // Recorrências antigas (sem data de criação) passam a contar de hoje, para
    // não duplicar um lançamento que a pessoa já tenha feito à mão.
    if (!rec.createdAt) { rec.createdAt = today; stamped = true; if (dueDay !== dd) return; }
    // Só recupera a partir do mês em que a recorrência foi criada.
    if (rec.createdAt && String(rec.createdAt).slice(0, 7) > monthKey) return;
    const dueDate = `${monthKey}-${String(dueDay).padStart(2, "0")}`;
    if (rec.createdAt && String(rec.createdAt).slice(0, 10) > dueDate) return;
    const alreadyLaunched = (state.finances || []).some(
      (f) => f.date?.startsWith(monthKey) && f.description === rec.description && f.amount === rec.amount && f.type === rec.type && (f.workspaceId || "personal") === workspaceId
    );
    if (alreadyLaunched) return;
    state.finances.unshift({
      id: crypto.randomUUID(),
      type: rec.type,
      amount: rec.amount,
      category: rec.categoryId,
      description: rec.description,
      date: dueDate,
      workspaceId,
    });
    applied = true;
    finLogActivity("recurring", `Recorrência lançada: ${rec.description} (${formatCurrency(rec.amount)})`, workspaceId);
    // Escalona os toasts quando mais de um recorrente cai no mesmo dia,
    // já que só existe um toast na tela por vez.
    window.setTimeout(() => showToast(`🔁 Recorrente lançado: ${rec.description}`), toastDelay);
    toastDelay += 2400;
  });
  // Só sincroniza com o servidor se algo foi realmente adicionado —
  // a versão anterior sempre chamava saveState() mesmo sem lançar nada,
  // o que disparava um ciclo de sync desnecessário ao abrir o app.
  if (applied || stamped) saveState();
}

export {
  applyRecurrent, autoApplyRecurrents, bindFinRecurModal, deleteRecurrent, isRecurrentSkipped,
  openRecurrentActionMenu, recurringSuggestionsForWorkspace, reviewRecurringSuggestion,
  toggleSkipRecurrentMonth,
};
