// Sugestões inteligentes (antigo "Pulse Autopilot").
// O motor continua no servidor (/api/autopilot): regras fixas, sem IA, e
// nenhuma mudança acontece sem a pessoa aprovar. A tela própria saiu; cada
// sugestão aparece como uma faixa discreta no lugar onde faz sentido:
//   Planner  → preparar um compromisso que está chegando
//   Notas    → organizar notas soltas em pastas, concluir item de checklist
//   Finanças → pausar recorrências de assinaturas já canceladas
//   Pulsinho → "Próximos passos" na conversa do Início (qualquer tipo)
// "Agora não" esconde aquela sugestão neste aparelho; se a situação mudar,
// o id muda e ela volta.

const SLOT_KINDS = {
  planner: ["upcoming_event"],
  notes: ["organize_notes", "pending_checklist"],
  finances: ["recurring_subscriptions"],
};
const KIND_ICONS = {
  overdue_task: "alert",
  upcoming_event: "calendar",
  pending_checklist: "clipboard-list",
  organize_notes: "folder",
  recurring_subscriptions: "repeat",
};
const DISMISS_KEY = "pn.smartDismissed";
const STEPS_MAX = 3;

function icon(id) {
  return `<svg class="i" aria-hidden="true"><use href="#i-${String(id).replace(/[^a-z0-9-]/g, "")}"/></svg>`;
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value) || 0);
}

function lowerFirst(text) {
  const value = String(text || "");
  return value.charAt(0).toLocaleLowerCase("pt-BR") + value.slice(1);
}

function listText(items, max = 3) {
  const list = (items || []).slice(0, max);
  if (!list.length) return "";
  const rest = (items || []).length - list.length;
  return `${list.join("; ")}${rest > 0 ? ` e mais ${rest}` : ""}`;
}

function stripPrefix(title) {
  return String(title || "").replace(/^(Revisar tarefa atrasada|Preparar compromisso|Continuar checklist):\s*/, "");
}

function localIso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// "hoje", "amanhã" ou "qua, 16/10" — nunca a data ISO crua.
function whenText(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return "";
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (iso === localIso(today)) return "hoje";
  if (iso === localIso(tomorrow)) return "amanhã";
  const [y, m, d] = iso.split("-").map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return `${day}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

// Texto curto de cada faixa: título, linha de apoio e o botão principal.
export function nudgeCopy(suggestion) {
  const meta = suggestion.metadata || {};
  const name = stripPrefix(suggestion.title);
  switch (suggestion.kind) {
    case "overdue_task":
      return { title: name, sub: `Venceu ${whenText(meta.dueDate) || "há alguns dias"}`, action: "reschedule_task_tomorrow", label: "Para amanhã" };
    case "upcoming_event": {
      const when = whenText(meta.date);
      const at = when ? `${when.charAt(0).toLocaleUpperCase("pt-BR")}${when.slice(1)}${meta.time ? ` às ${meta.time}` : ""}` : "";
      return { title: name, sub: `${at ? `${at} · ` : ""}quer se preparar antes?`, action: "create_prep_task", label: "Criar preparo" };
    }
    case "pending_checklist": {
      const left = Number(meta.pendingCount) || 1;
      const next = (suggestion.items || [])[0] || "";
      return { title: `${name}: ${left === 1 ? "falta 1 item" : `faltam ${left} itens`}`, sub: next ? `Próximo: ${next}` : "", action: "mark_checklist_item", label: "Concluir item" };
    }
    case "organize_notes": {
      const count = (meta.plan || []).length;
      const folders = [...new Set((meta.plan || []).map((item) => item.folder))];
      return { title: `${count} ${count === 1 ? "nota sem pasta" : "notas sem pasta"}`, sub: folders.length ? `Sugestão: ${folders.join(", ")}` : "", action: "organize_notes_folders", label: "Organizar" };
    }
    case "recurring_subscriptions": {
      const count = (meta.ids || []).length;
      return { title: "Cancelou alguma assinatura?", sub: `${count} somam ${money(meta.monthly)}/mês · pause para não lançar mais`, action: "pause_subscription_recurrents", label: "Pausar" };
    }
    default: {
      const option = (suggestion.actionOptions || []).find((item) => item?.action);
      return { title: name, sub: suggestion.reason || suggestion.description || "", action: option?.action, label: option?.label || "Resolver" };
    }
  }
}

// Texto da confirmação: diz exatamente o que vai mudar antes de aprovar.
function actionSentence(suggestion, option) {
  const items = suggestion.items || [];
  const name = stripPrefix(suggestion.title);
  switch (option.action) {
    case "pause_subscription_recurrents":
      return `Vou pausar no PulseNote as recorrências dessas assinaturas (${listText(items)}). Isso não cancela o serviço — faça o cancelamento no app de cada um. Dá para retomar em Finanças › Automação.`;
    case "organize_notes_folders":
      return `Vou mover as notas sem pasta para as pastas sugeridas (${listText(items)}).`;
    case "reschedule_task_tomorrow":
      return `Vou mudar o prazo de “${name}” para amanhã.`;
    case "complete_task":
      return `Vou marcar “${name}” como concluída.`;
    case "mark_checklist_item":
      return `Vou marcar “${items[0] || "o próximo item"}” como feito na nota “${name}”.`;
    case "create_prep_task":
      return `Vou criar a tarefa “Preparar: ${name}” para hoje.`;
    default:
      return `Vou ${lowerFirst(option.label || "executar esta ação")} (${name}). Nada mais será alterado.`;
  }
}

function readDismissed() {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(DISMISS_KEY);
    const list = JSON.parse(raw || "[]");
    return new Set(Array.isArray(list) ? list : []);
  } catch { return new Set(); }
}

function writeDismissed(set) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(DISMISS_KEY, JSON.stringify([...set].slice(-60)));
  } catch { /* sem armazenamento: some só nesta sessão */ }
}

export function createAutopilotUI({ getToken, notify, onChange = () => {} }) {
  const modal = document.getElementById("autopilotConfirmModal");
  const modalDescription = document.getElementById("autopilotConfirmDescription");
  const applyButton = document.getElementById("autopilotConfirmApply");
  let suggestions = [];
  let available = false;
  let fetchedAt = 0;
  let pendingLoad = null;
  let queuedReload = null;
  let pendingAction = null;
  let focusBeforeModal = null;
  let requestSerial = 0;
  let pendingSerial = 0;
  let refreshTimer = null;
  let bound = false;
  const dismissed = readDismissed();

  function isDesignPreview() {
    return getToken()?.uid === "local-design-preview";
  }

  function loadDesignPreviewSuggestion() {
    const today = new Date();
    const tomorrow = localIso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
    const lastWeek = localIso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 3));
    suggestions = [{
      id: "preview-overdue", kind: "overdue_task", source: "planner", priority: "high",
      title: "Revisar tarefa atrasada: Enviar proposta ao cliente",
      actionOptions: [{ action: "reschedule_task_tomorrow", label: "Reagendar para amanhã" }, { action: "complete_task", label: "Marcar como concluída" }],
      metadata: { dueDate: lastWeek },
    }, {
      id: "preview-event", kind: "upcoming_event", source: "planner", priority: "medium",
      title: "Preparar compromisso: Reunião com a equipe",
      actionOptions: [{ action: "create_prep_task", label: "Criar tarefa de preparação" }],
      metadata: { date: tomorrow, time: "10:00" },
    }, {
      id: "preview-notes", kind: "organize_notes", source: "notes", priority: "low",
      title: "Organizar suas notas",
      actionOptions: [{ action: "organize_notes_folders", label: "Organizar em 3 pastas" }],
      items: ["Ideias soltas → Pessoal", "Resumo do curso → Estudos", "Pauta do cliente → Trabalho"],
      metadata: { plan: [{ folder: "Pessoal" }, { folder: "Estudos" }, { folder: "Trabalho" }, { folder: "Trabalho" }] },
    }, {
      id: "preview-subs", kind: "recurring_subscriptions", source: "finances", priority: "medium",
      title: "Reduzir gastos recorrentes",
      actionOptions: [{ action: "pause_subscription_recurrents", label: "Já cancelei: pausar estas recorrências" }],
      items: ["Streaming Plus – R$ 49,90/mês", "Produtividade Pro – R$ 29,90/mês"],
      metadata: { monthly: 79.8, ids: ["a", "b"] },
    }];
    available = true;
    fetchedAt = Date.now();
    render();
  }

  function isVisible() {
    return ["dashboardView", "plannerView", "notesView", "financesView"].some((id) =>
      document.getElementById(id)?.classList.contains("active-view"));
  }

  function visibleSuggestions() {
    return available ? suggestions.filter((item) => !dismissed.has(item.id) && nudgeCopy(item).action) : [];
  }

  function slotHtml(suggestion) {
    const copy = nudgeCopy(suggestion);
    return `<div class="sg-nudge" data-sg-id="${escapeText(suggestion.id)}">
      <span class="sg-ico" data-kind="${escapeText(suggestion.kind || "")}">${icon(KIND_ICONS[suggestion.kind] || "sparkle")}</span>
      <span class="sg-copy"><strong>${escapeText(copy.title)}</strong>${copy.sub ? `<small>${escapeText(copy.sub)}</small>` : ""}</span>
      <span class="sg-acts">
        <button type="button" class="sg-go" data-sg-run="${escapeText(suggestion.id)}">${escapeText(copy.label)}</button>
        <button type="button" class="sg-x" data-sg-dismiss="${escapeText(suggestion.id)}" aria-label="Agora não" title="Agora não">${icon("x")}</button>
      </span>
    </div>`;
  }

  function renderSlot(slot, list) {
    const next = list[0];
    const html = next ? slotHtml(next) : "";
    if (slot.dataset.sgShown === (next?.id || "")) return;
    slot.dataset.sgShown = next?.id || "";
    slot.innerHTML = html;
    slot.hidden = !next;
  }

  function render() {
    const list = visibleSuggestions();
    for (const slot of document.querySelectorAll?.("[data-smart-slot]") || []) {
      const kinds = SLOT_KINDS[slot.dataset.smartSlot] || [];
      renderSlot(slot, list.filter((item) => kinds.includes(item.kind)));
    }
    const steps = document.getElementById("bdChatSteps");
    if (steps) {
      const top = list.slice(0, STEPS_MAX);
      const key = top.map((item) => item.id).join("|");
      if (steps.dataset.sgShown !== key) {
        steps.dataset.sgShown = key;
        steps.innerHTML = top.length
          ? `<p class="sg-steps-title">${icon("sparkle")}Próximos passos</p>${top.map(slotHtml).join("")}`
          : "";
      }
      steps.dataset.count = String(top.length);
    }
    onChange(list.length);
  }

  function closeConfirm() {
    if (modal) modal.hidden = true;
    pendingAction = null;
    if (applyButton) applyButton.disabled = false;
    focusBeforeModal?.focus?.();
    focusBeforeModal = null;
  }

  function confirmAction(suggestion) {
    const copy = nudgeCopy(suggestion);
    const option = (suggestion.actionOptions || []).find((item) => item?.action === copy.action);
    if (!modal || !option) return;
    pendingAction = { suggestionId: suggestion.id, action: option.action };
    focusBeforeModal = document.activeElement;
    const title = document.getElementById("autopilotConfirmTitle");
    if (title) title.textContent = "Confirmar?";
    const sub = document.getElementById("apConfirmSub");
    if (sub) sub.textContent = copy.title;
    modalDescription.textContent = actionSentence(suggestion, option);
    const rows = document.getElementById("apConfirmRows");
    if (rows) {
      const lines = option.action === "pause_subscription_recurrents" && suggestion.metadata?.monthly
        ? [{ icon: "bars", label: "Deixa de lançar", value: `${money(suggestion.metadata.monthly)}/mês`, tone: "positive" }]
        : [];
      rows.innerHTML = lines.map((row) => `<li><span>${icon(row.icon)}${escapeText(row.label)}</span><b class="${row.tone === "positive" ? "is-pos" : ""}">${escapeText(row.value)}</b></li>`).join("");
      rows.hidden = !lines.length;
    }
    if (document.body && modal.parentElement !== document.body) document.body.appendChild(modal);
    modal.hidden = false;
    (applyButton || document.getElementById("autopilotConfirmCancel"))?.focus?.();
  }

  function dismiss(id) {
    dismissed.add(id);
    writeDismissed(dismissed);
    render();
  }

  async function readJson(response) {
    try { return await response.json(); } catch { return {}; }
  }

  async function load({ force = false } = {}) {
    if (!getToken()) return;
    if (isDesignPreview()) {
      if (!fetchedAt) loadDesignPreviewSuggestion();
      return;
    }
    if (!force && fetchedAt && Date.now() - fetchedAt < 60_000) return;
    // A leitura em andamento pode ter começado antes de uma mudança vinda do
    // WhatsApp. Depois dela terminar, uma atualização forçada precisa fazer
    // uma nova leitura, nunca reutilizar a resposta antiga.
    if (pendingLoad) {
      if (!force) return pendingLoad;
      if (!queuedReload) {
        queuedReload = pendingLoad.then(() => {
          queuedReload = null;
          return isVisible() ? load({ force: true }) : undefined;
        }, (error) => {
          queuedReload = null;
          throw error;
        });
      }
      return queuedReload;
    }
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    const serial = ++requestSerial;
    pendingSerial = serial;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    pendingLoad = (async () => {
      try {
        const token = await getToken()?.getIdToken();
        if (!token) return;
        const response = await fetch("/api/autopilot", {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const body = await readJson(response);
        if (serial !== requestSerial) return;
        // Sem o recurso no plano (ou pausado pelo admin) as faixas apenas
        // não aparecem — nada de aviso de erro no meio das telas.
        if (!response.ok) {
          available = false;
          suggestions = [];
          fetchedAt = Date.now();
          render();
          return;
        }
        available = true;
        suggestions = Array.isArray(body.suggestions) ? body.suggestions : [];
        fetchedAt = Date.now();
        render();
      } catch (error) {
        if (serial !== requestSerial) return;
        console.warn("Sugestões inteligentes indisponíveis:", error?.name || error);
      } finally {
        clearTimeout(timeout);
        pendingLoad = null;
      }
    })();
    return pendingLoad;
  }

  async function executeConfirmed() {
    if (!pendingAction || !applyButton) return;
    if (isDesignPreview()) {
      suggestions = suggestions.filter((item) => item.id !== pendingAction.suggestionId);
      closeConfirm();
      render();
      notify("Simulação concluída no preview. Nenhum dado real foi alterado.");
      return;
    }
    const action = pendingAction;
    applyButton.disabled = true;
    try {
      const token = await getToken()?.getIdToken();
      if (!token) throw new Error("Sua sessão expirou. Entre novamente.");
      const response = await fetch("/api/autopilot", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...action, confirm: true }),
      });
      const body = await readJson(response);
      if (!response.ok) {
        const stale = response.status === 409;
        throw new Error(stale ? "Isso já mudou desde que a sugestão apareceu. Atualizei a lista." : body.message || "Não foi possível concluir esta ação.");
      }
      suggestions = suggestions.filter((item) => item.id !== action.suggestionId);
      closeConfirm();
      render();
      notify(body.result?.message || "Pronto. Seus dados foram atualizados.");
      fetchedAt = 0;
      await load({ force: true });
    } catch (error) {
      applyButton.disabled = false;
      modalDescription.textContent = error.message || "Falha ao executar. Tente novamente.";
      fetchedAt = 0;
      void load({ force: true });
    }
  }

  function onSlotClick(event) {
    const run = event.target.closest?.("[data-sg-run]");
    if (run) {
      const suggestion = suggestions.find((item) => item.id === run.dataset.sgRun);
      if (suggestion) confirmAction(suggestion);
      return;
    }
    const close = event.target.closest?.("[data-sg-dismiss]");
    if (close) dismiss(close.dataset.sgDismiss);
  }

  function bind() {
    bound = true;
    document.addEventListener("click", (event) => {
      if (event.target.closest?.("[data-smart-slot], #bdChatSteps")) onSlotClick(event);
    });
    document.getElementById("autopilotConfirmCancel")?.addEventListener("click", closeConfirm);
    document.getElementById("autopilotConfirmClose")?.addEventListener("click", closeConfirm);
    applyButton?.addEventListener("click", executeConfirmed);
    modal?.addEventListener("click", (event) => { if (event.target === modal) closeConfirm(); });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && modal && !modal.hidden) closeConfirm();
    });
  }

  function invalidate() {
    fetchedAt = 0;
    // Descarta qualquer GET iniciado antes do snapshot. O próprio GET não
    // escreve no Firestore, então esta atualização não causa um novo ciclo.
    requestSerial++;
    if (refreshTimer !== null) clearTimeout(refreshTimer);
    refreshTimer = null;
    if (!bound || !isVisible()) return;
    // Snapshots consecutivos (cache, servidor e eco de gravação) viram uma
    // única busca. Se houver GET pendente, load(force) aguarda sua conclusão.
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (isVisible()) void load({ force: true });
    }, 500);
  }
  function show() { return load({ force: Boolean(pendingLoad && pendingSerial !== requestSerial) }); }
  return { bind, load, invalidate, show, render, count: () => visibleSuggestions().length };
}
