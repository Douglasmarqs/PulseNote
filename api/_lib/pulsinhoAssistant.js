const { parseNicknameCommand, nicknameAlts, cleanNickname } = require("./nickname");
const { TONES, TONE_ORDER, EXAMPLE_INTRO, toneOf, parseToneCommand, toneMenuText } = require("./pulsinhoTone");
const { aiLimitReply, aiQuotaNotice } = require("./aiQuota");
const { buildFinanceForecast } = require("./financeForecast");
const { converse, detectSmallTalk, buildSmallTalkReply, brazilNow } = require("./pulsinhoBrain");
const { serializeAction, toLegacyProposedAction, normalizeActions } = require("./pulsinhoActions");
const { parseDeterministicIntent } = require("./parseCommandIntent");
const { buildCategoryList } = require("./financeCategories");
const { normalizeHabits } = require("./habits");

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value) || 0);
}

function normalized(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function purchaseAmountFromQuestion(question) {
  const text = normalized(question);
  if (!/(posso|da para|cabe|consigo).{0,35}(gastar|comprar|pagar)|se eu (gastar|comprar|pagar)/.test(text)) return 0;
  const matches = [...String(question).matchAll(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:\.\d{1,2})?)/gi)];
  if (!matches.length) return 0;
  const raw = matches[matches.length - 1][1];
  const normalizedNumber = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const value = Number(normalizedNumber);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0;
}

function categoryTotals(state, workspaceId, monthKey) {
  const totals = new Map();
  for (const entry of asArray(state.finances)) {
    const entryWorkspace = entry.workspaceId || "personal";
    if (entryWorkspace !== workspaceId || entry.type !== "despesa" || !entry.date?.startsWith(monthKey)) continue;
    const category = String(entry.category || "outros");
    totals.set(category, (totals.get(category) || 0) + (Number(entry.amount) || 0));
  }
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([category, amount]) => ({ category, amount: Math.round(amount * 100) / 100 }));
}

function buildAssistantContext(state, forecast) {
  const workspaceId = forecast.workspaceId;
  const monthKey = forecast.today.slice(0, 7);
  const pendingTasks = asArray(state.tasks)
    .filter((item) => item.status !== "Concluida" && item.status !== "Cancelada")
    .sort((a, b) => String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")))
    .slice(0, 8)
    .map(({ id, title, dueDate, dueTime, priority }) => ({ id, title, dueDate, dueTime, priority }));
  const upcomingEvents = asArray(state.events)
    .filter((item) => item.date >= forecast.today)
    .sort((a, b) => `${a.date}${a.time || ""}`.localeCompare(`${b.date}${b.time || ""}`))
    .slice(0, 8)
    .map(({ id, title, date, time, location }) => ({ id, title, date, time, location }));
  const habits = normalizeHabits(state.habits).filter((h) => !h.paused).slice(0, 8).map(({ id, name }) => ({ id, title: name }));
  const savings = asArray(state.savingsGoals).filter((g) => g && (g.workspaceId || "personal") === workspaceId).slice(0, 6)
    .map((g) => ({ title: String(g.name || "").slice(0, 80), saved: Number(g.saved) || 0, target: Number(g.target) || 0 }));

  return {
    date: forecast.today,
    workspaceId,
    finances: {
      currentBalance: forecast.currentBalance,
      projectedBalance: forecast.projectedBalance,
      safeToSpend: forecast.safeToSpend,
      dailySafeToSpend: forecast.dailySafeToSpend,
      reserve: forecast.reserve,
      confidence: forecast.confidence,
      reasons: forecast.reasons,
      nextCommitments: forecast.commitments.slice(0, 8),
      categoryTotals: categoryTotals(state, workspaceId, monthKey),
    },
    planner: { pendingTasks, upcomingEvents },
    habits,
    savings,
    noteTitles: asArray(state.notes).slice(0, 12).map((item) => String(item.title || "Nota sem título").slice(0, 80)),
  };
}

function sanitizeProposedAction(action) {
  if (!action || typeof action !== "object") return null;
  const allowedTypes = new Set(["create_task", "create_event", "create_note", "create_transaction", "navigate"]);
  const type = String(action.type || "").trim();
  if (!allowedTypes.has(type)) return null;
  const payload = action.payload && typeof action.payload === "object" ? action.payload : {};
  const safePayload = {};
  for (const [key, value] of Object.entries(payload).slice(0, 12)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(key)) continue;
    if (!["string", "number", "boolean"].includes(typeof value)) continue;
    safePayload[key] = typeof value === "string" ? value.slice(0, 240) : value;
  }
  const label = String(action.label || "Confirmar ação").trim().slice(0, 100);
  const summary = String(action.summary || "").trim().slice(0, 240);
  return { type, label: label || "Confirmar ação", summary, payload: safePayload, requiresConfirmation: true };
}

function sanitizeHistory(history) {
  return asArray(history)
    .filter((message) => ["user", "assistant"].includes(message?.role))
    .map((message) => ({ role: message.role, content: String(message.content || "").trim().slice(0, 1600) }))
    .filter((message) => message.content)
    .slice(-10);
}

function listNames(items, key = "title", limit = 3) {
  return asArray(items)
    .slice(0, limit)
    .map((item) => String(item?.[key] || "").trim())
    .filter(Boolean)
    .join(", ");
}

// Respostas operacionais não precisam depender de um provedor externo. Além
// de reduzir a latência do WhatsApp, este caminho mantém o Pulsinho útil em
// períodos de 429/503 sem inventar dados ou transformar uma pergunta em ação.
function buildLocalAssistantAnswer(question, context, forecast, { fallback = false, reason = "", note = false } = {}) {
  const text = normalized(question);
  const finance = context.finances;
  const tasks = context.planner.pendingTasks;
  const events = context.planner.upcomingEvents;
  const habits = context.habits;
  const savings = context.savings;
  const busy = reason === "ai_rate_limited";
  // Quando a IA falhou, a resposta pronta avisa — antes ela chegava sem
  // explicação e parecia que o Pulsinho tinha "perdido o modo IA".
  const prefix = fallback || note
    ? busy
      ? "Foram muitas perguntas seguidas e a IA pediu uns segundinhos de pausa, então respondi com seus dados salvos. "
      : "Minha IA de conversa não respondeu agora, então usei seus dados salvos. "
    : "";

  if (/(saldo|quanto tenho|como estao.*financ|resumo.*financ)/.test(text)) {
    return {
      reply: `${prefix}Seu saldo registrado é ${money(finance.currentBalance)} e a projeção de fechamento é ${money(finance.projectedBalance)}. A margem segura estimada para gastar é ${money(finance.safeToSpend)}.`,
      navigationTarget: "finances",
      followUps: ["Quais contas ainda vão cair?", "Quanto posso gastar por dia?", "Compare com o mês passado"],
      provider: "pulse-engine",
    };
  }

  if (/(quanto.*(dia|diario)|por dia|limite diario)/.test(text)) {
    return {
      reply: `${prefix}Pelos lançamentos e compromissos registrados, sua margem diária segura estimada é ${money(finance.dailySafeToSpend)}. A projeção preserva uma reserva de ${money(finance.reserve)}.`,
      navigationTarget: "finances",
      followUps: ["Posso gastar R$ 100 hoje?", "Quais contas ainda vão cair?", "Onde estou gastando mais?"],
      provider: "pulse-engine",
    };
  }

  if (/(contas|compromissos|parcelas|vencimentos).*(cair|pagar|previst|proxim)|o que ainda.*(pagar|cair)/.test(text)) {
    const commitments = asArray(finance.nextCommitments).slice(0, 5);
    const details = commitments.length
      ? commitments.map((item) => `${item.description || "Compromisso"} (${money(item.amount)}${item.date ? ` em ${item.date}` : ""})`).join("; ")
      : "não há compromissos financeiros futuros registrados";
    return {
      reply: `${prefix}${commitments.length ? "Próximos compromissos: " : "No momento, "}${details}.`,
      navigationTarget: "finances",
      followUps: ["Quanto sobra depois dessas contas?", "Quanto posso gastar por dia?", "Abrir análise financeira"],
      provider: "pulse-engine",
    };
  }

  if (/(categoria|onde|com o que).*(gasto|gastando)|maiores gastos/.test(text)) {
    const categories = asArray(finance.categoryTotals).slice(0, 4);
    const details = categories.length
      ? categories.map((item) => `${item.category}: ${money(item.amount)}`).join("; ")
      : "ainda não há despesas categorizadas neste mês";
    return {
      reply: `${prefix}${categories.length ? "Seus maiores grupos de gasto neste mês são: " : "Neste momento, "}${details}.`,
      navigationTarget: "finances",
      followUps: ["Compare com o mês passado", "Quanto posso gastar hoje?", "Abrir transações"],
      provider: "pulse-engine",
    };
  }

  if (/(tarefas|pendencias|o que.*fazer|prioridade.*hoje)/.test(text)) {
    const names = listNames(tasks);
    return {
      reply: `${prefix}${tasks.length ? `Você tem ${tasks.length} tarefa${tasks.length === 1 ? "" : "s"} pendente${tasks.length === 1 ? "" : "s"}. As próximas são: ${names}.` : "Você não tem tarefas pendentes registradas."}`,
      navigationTarget: "planner",
      followUps: ["Quais compromissos vêm agora?", "Abrir Planner", "Mostrar minhas metas"],
      provider: "pulse-engine",
    };
  }

  if (/(agenda|compromissos|eventos|reunioes)/.test(text)) {
    const names = listNames(events);
    return {
      reply: `${prefix}${events.length ? `Há ${events.length} compromisso${events.length === 1 ? "" : "s"} próximo${events.length === 1 ? "" : "s"}. ${names}.` : "Não há compromissos futuros registrados."}`,
      navigationTarget: "planner",
      followUps: ["Mostrar tarefas pendentes", "Abrir Planner", "O que é prioridade hoje?"],
      provider: "pulse-engine",
    };
  }

  if (/(habito|habitos)/.test(text)) {
    const names = listNames(habits);
    return {
      reply: `${prefix}${habits.length ? `Você acompanha ${habits.length} hábito${habits.length === 1 ? "" : "s"}: ${names}.` : "Você ainda não criou hábitos. Dá pra criar no Planner → Hábitos."}`,
      navigationTarget: "planner",
      followUps: ["Mostrar tarefas pendentes", "Como estão minhas finanças?"],
      provider: "pulse-engine",
    };
  }

  if (/(metas|objetivos)/.test(text)) {
    const list = savings.slice(0, 3).map((g) => `${g.title} (${money(g.saved)} de ${money(g.target)})`).join(", ");
    return {
      reply: `${prefix}${savings.length ? `Suas metas financeiras: ${list}.` : "Você ainda não tem metas financeiras. Crie em Finanças → Controle → Metas financeiras."}`,
      navigationTarget: "finances",
      followUps: ["Como estão minhas finanças?", "Mostrar tarefas pendentes"],
      provider: "pulse-engine",
    };
  }

  if (!fallback) return null;
  // Sem IA e sem um assunto reconhecível: resposta honesta e simpática, em
  // vez de despejar números que não foram pedidos.
  const next = tasks[0]?.title
    ? ` Aliás, sua próxima pendência é “${tasks[0].title}”.`
    : events[0]?.title ? ` Aliás, seu próximo compromisso é “${events[0].title}”.` : "";
  return {
    reply: `Tô aqui! 😊 ${busy ? "Foram muitas perguntas seguidas e a IA pediu uma pausa curtinha" : "Só que a minha IA de conversa não respondeu agora"} — me manda de novo em alguns segundos. Enquanto isso, comandos diretos funcionam normalmente: “gastei 30 no mercado”, “me lembra de pagar a luz amanhã às 9h” ou “minhas tarefas”.${next}`,
    navigationTarget: null,
    followUps: ["Como estão minhas finanças?", "Quais tarefas estão pendentes?", "Quais compromissos vêm agora?"],
    provider: "pulse-engine",
  };
}

// Pedidos de ação ("agenda uma reunião", "cria tarefa") nunca devem cair
// nas respostas prontas de consulta — "agenda" também é verbo.
const ACTION_REQUEST_RE = /\b(cri[ae]r?|anot[ae]r?|marc[ae]r?|agend[ae]r?|lembr[ae]r?|registr[ae]r?|adicion[ae]r?|coloc[ae]r?|salv[ae]r?|lanc[ae]r?|apag[ae]r?|exclu[ia]r?|delet[ae]r?|remov[ae]r?|conclu\w*|terminei|finalizei|gastei|paguei|comprei|recebi|ganhei|avancei|guardei|edit[ae]r?|corrig\w*|mud[ae]r?)\b/;

function isActionRequest(question) {
  return ACTION_REQUEST_RE.test(normalized(question));
}

// Comando claro → ações tipadas, sem IA (mesma validação das ações da IA).
const NOTE_PREFIX = /^\s*(?:anotar?|anote|nota)\s*[:\-–—]?\s*/i;
function quickCommandActions(text, { state, now, workspaceId }) {
  const categories = buildCategoryList(state);
  const intent = parseDeterministicIntent(text, now.today, categories, { deferCompound: true });
  if (!intent?.ok) return [];
  let raw = null;
  if (intent.intent === "expense" && intent.entry) {
    const e = intent.entry;
    raw = { type: "add_transaction", transactionType: e.type, amount: e.amount, description: e.description, categoryId: e.categoryId, date: e.date };
  } else if (intent.intent === "task_action" && intent.task?.action === "create") {
    const t = intent.task;
    raw = {
      type: "add_task", title: t.title, date: t.dueDate, time: t.dueTime, reminderMinutes: t.reminder, priority: t.priority,
      ...(t.repeat ? { repeat: t.repeat, repeatCount: t.repeatCount || undefined, repeatUntil: t.repeatUntil || undefined } : {}),
    };
  } else if (intent.intent === "task_action" && intent.task?.action === "priority") {
    raw = { type: "edit_task", query: intent.task.query, priority: intent.task.priority };
  } else if (intent.intent === "note_action" && intent.note?.action === "create") {
    raw = { type: "add_note", content: text.replace(NOTE_PREFIX, "").trim(), title: intent.note.title };
  } else if (intent.intent === "event_create" && intent.event) {
    const ev = intent.event;
    raw = { type: "add_event", title: ev.title, date: ev.date, time: ev.time, reminderMinutes: ev.reminder, location: ev.location };
  }
  if (!raw) return [];
  const { actions } = normalizeActions([raw], {
    state, categories, today: now.today, nowTime: now.time, channel: "app", workspaceId: workspaceId || "personal", rawMessage: text,
  });
  return actions.filter((action) => action.risk === "auto");
}

// Apelido e jeito do Pulsinho pedidos na conversa do app ("me chama de
// Dodô", "modo carinhoso", "intimidade"). A resposta leva "profile": o app
// grava na hora (mesmos campos do WhatsApp) — antes a IA dizia "combinado"
// e nada era salvo.
function profileCommandReply(question, { state = {}, name = "", accountName = "" }) {
  const accountFirst = String(accountName || "").trim().split(/\s+/)[0] || "";
  const nick = parseNicknameCommand(question);
  if (nick) {
    if (nick.kind === "set") {
      const alts = nick.alts || [];
      const also = alts.length ? ` (e às vezes de ${alts.join(" ou ")})` : "";
      return {
        reply: `Combinado, ${nick.nickname}! 💜 Vou te chamar assim${also} daqui pra frente, aqui e no WhatsApp.`,
        profile: { nickname: nick.nickname, nicknameAlts: alts },
        followUps: state.pulsinhoTone ? [] : ["Intimidade"],
      };
    }
    if (nick.kind === "clear") {
      return {
        reply: `Tudo bem! Volto a te chamar ${accountFirst ? `de ${accountFirst}` : "pelo seu nome"} 😊`,
        profile: { nickname: null, nicknameAlts: null },
        followUps: [],
      };
    }
    const current = cleanNickname(state.nickname);
    const alts = nicknameAlts(state);
    if (nick.kind === "show") {
      return {
        reply: current
          ? `Eu te chamo de ${current}${alts.length ? ` (e às vezes de ${alts.join(" ou ")})` : ""} 😊 Para trocar, é só dizer “me chama de” + apelido.`
          : `Ainda não tenho um apelido seu${accountFirst ? `, então te chamo de ${accountFirst}` : ""}. Se quiser um, diga “me chama de” + apelido.`,
        followUps: [],
      };
    }
    return {
      reply: "Claro! Me diz assim: “me chama de” + apelido. Pode ser mais de um, que eu alterno: “me chama de Dodô ou Doug”. Também dá pra mudar em Configurações → Jeito do Pulsinho.",
      followUps: [],
    };
  }
  const tone = parseToneCommand(question);
  if (!tone) return null;
  if (tone.kind === "set") {
    const t = TONES[tone.tone];
    const n = String(name || "").startsWith("\u2063") ? String(name).slice(1).trim() : (String(name || "").trim().split(/\s+/)[0] || "");
    return {
      reply: `${t.confirm(n)}\n\n${EXAMPLE_INTRO} “${t.example(n)}”`,
      profile: { pulsinhoTone: tone.tone },
      followUps: [],
    };
  }
  return {
    reply: toneMenuText(toneOf(state)).replace(/\*/g, ""),
    followUps: TONE_ORDER.map((id) => `Modo ${TONES[id].label.toLowerCase()}`),
  };
}

async function askPulsinho({ state, question, workspaceId, workspaceName = "", providerPreference, history, name = "", accountName = "", channel = "app", now = brazilNow(), callModel, skipBrain = false, webSearch, quota = null, aiLimit = null }) {
  const cleanQuestion = String(question || "").trim().slice(0, 1600);
  if (cleanQuestion.length < 1) return { ok: false, status: 400, error: "invalid_question" };
  const safeState = state || {};
  const safeHistory = sanitizeHistory(history);
  const purchaseAmount = purchaseAmountFromQuestion(cleanQuestion);
  const forecast = buildFinanceForecast(safeState, { workspaceId, purchaseAmount });
  const brainOptions = {
    state: safeState, history: safeHistory, name, channel, categories: buildCategoryList(safeState), providerPreference,
    workspaceId: workspaceId || "personal", workspaceName, now, allowSmallTalk: false,
    ...(callModel ? { callModel } : {}), ...(webSearch ? { webSearch } : {}), ...(quota ? { quota } : {}),
  };

  // Apelido / jeito do Pulsinho (só no app; o WhatsApp trata antes).
  if (channel === "app") {
    const profile = profileCommandReply(cleanQuestion, { state: safeState, name, accountName });
    if (profile) {
      return { ok: true, kind: "answer", forecast, provider: "pulse-engine", actions: [], navigationTarget: null, ...profile };
    }
  }

  // "Posso gastar 350?": o simulador calcula (números exatos) e a IA
  // explica em conversa. Sem IA, a resposta pronta do simulador vale.
  if (purchaseAmount > 0) {
    const fallbackReply = `${forecast.summary} Depois dos compromissos previstos, o saldo de fechamento ficaria em ${money(forecast.projectedBalanceAfterPurchase)}. ${forecast.reasons[0] || "A projeção usa os dados registrados no PulseNote."}`;
    const brain = skipBrain ? { ok: false } : await converse({
      ...brainOptions,
      message: cleanQuestion,
      facts: {
        simulacaoDeCompra: {
          valor: purchaseAmount, cabeNoOrcamento: forecast.canAfford, resumo: forecast.summary,
          saldoProjetadoDepois: forecast.projectedBalanceAfterPurchase, menorSaldoAteFimDoMes: forecast.lowestBalance,
          reservaPreservada: forecast.reserve, motivos: asArray(forecast.reasons).slice(0, 3),
        },
      },
    });
    return {
      ok: true,
      kind: "simulation",
      forecast,
      reply: brain.ok && brain.reply ? brain.reply : fallbackReply,
      navigationTarget: "finances",
      followUps: brain.ok && brain.followUps?.length ? brain.followUps : ["Quais contas ainda vão cair?", "Quanto posso gastar por dia?", "Compare com o mês passado"],
      provider: brain.ok ? brain.provider : "forecast-engine",
      actions: [],
    };
  }

  // Bate-papo (oi, bom dia, obrigado...) responde na hora, sem IA.
  const small = detectSmallTalk(cleanQuestion, { history: safeHistory });
  if (small && small.kind !== "prefix") {
    return {
      ok: true, kind: "answer", forecast, provider: "pulse-engine", actions: [], navigationTarget: null,
      reply: buildSmallTalkReply(small, { name, state: safeState, now, channel, seed: `${now.today}|${cleanQuestion}` }),
      followUps: ["O que tenho para hoje?", "Como estão minhas finanças?", "Me lembra de beber água às 15h"],
    };
  }

  // Modo rápido: lançamento inequívoco do app ("gastei 32 no ifood",
  // "paguei 10 reais no mercado" — valor + categoria explícita) vira ação na
  // hora, sem esperar a IA (economiza segundos e a cota do dia). Tarefas e
  // compromissos seguem com a IA, que escreve títulos melhores; frases
  // compostas e correções também.
  if (channel === "app" && !skipBrain) {
    const quick = quickCommandActions(cleanQuestion, { state: safeState, now, workspaceId });
    if (quick.length && quick.every((action) => action.type === "add_transaction")) {
      return {
        ok: true, kind: "answer", forecast, provider: "pulse-engine", navigationTarget: null, fast: true,
        reply: `Pronto! ✅\n${quick.map((action) => action.summary).join("\n")}`,
        followUps: [],
        actions: quick.map(serializeAction),
      };
    }
  }

  // IA para todo o resto — inclusive consultas como "saldo" ou "minhas
  // tarefas". As respostas prontas só entram se a IA falhar.
  const brain = skipBrain ? { ok: false } : await converse({ ...brainOptions, message: cleanQuestion });
  if (brain.ok) {
    const actions = brain.actions.map(serializeAction);
    const firstConfirm = brain.actions.find((action) => action.risk === "confirm");
    const notice = aiQuotaNotice(brain.quota, { channel });
    return {
      ok: true,
      kind: "answer",
      forecast,
      reply: notice ? `${brain.reply}\n\n${notice}` : brain.reply,
      ...(brain.quota && !brain.quota.unlimited ? { aiUsage: { used: brain.quota.used, limit: brain.quota.limit, remaining: brain.quota.remaining } } : {}),
      followUps: brain.followUps,
      navigationTarget: brain.navigationTarget,
      provider: brain.provider,
      actions,
      ...(brain.sources ? { sources: brain.sources } : {}),
      // Compatibilidade com versões antigas do app (um único pedido).
      proposedAction: firstConfirm ? toLegacyProposedAction(firstConfirm) : null,
    };
  }

  const limit = brain.error === "ai_daily_limit" ? brain.quota : aiLimit;

  // Sem IA (cota do dia esgotada ou IA fora do ar), comandos claros do
  // app ainda viram ação pelo modo rápido: gasto, tarefa, nota, evento.
  if (channel === "app") {
    const quick = quickCommandActions(cleanQuestion, { state: safeState, now, workspaceId });
    if (quick.length) {
      const tail = limit ? "\n\nFiz pelo modo rápido: as conversas com IA de hoje já acabaram." : "";
      return {
        ok: true, kind: "answer", forecast, provider: "pulse-engine", navigationTarget: null, followUps: [],
        reply: `Pronto! ✅\n${quick.map((action) => action.summary).join("\n")}${tail}`,
        actions: quick.map(serializeAction),
        ...(limit ? { limitReached: true, aiUsage: { used: limit.used, limit: limit.limit, remaining: 0 } } : {}),
      };
    }
  }

  const context = buildAssistantContext(safeState, forecast);
  const fallbackReason = brain.error || "assistant_unavailable";
  const local = !isActionRequest(cleanQuestion) ? buildLocalAssistantAnswer(cleanQuestion, context, forecast, { reason: fallbackReason, note: !skipBrain && !limit }) : null;
  if (local) return { ok: true, kind: "answer", forecast, actions: [], aiFallback: fallbackReason, ...local };
  // Cota de conversas com IA do dia esgotada: explica em vez de fingir erro.
  if (limit) {
    return {
      ok: true, kind: "answer", forecast, actions: [], navigationTarget: null, provider: "pulse-engine", limitReached: true,
      reply: aiLimitReply(limit, { channel }),
      aiUsage: { used: limit.used, limit: limit.limit, remaining: 0 },
      followUps: ["Quais tarefas estão pendentes?", "Como estão minhas finanças?", "Quais compromissos vêm agora?"],
    };
  }
  return { ok: true, kind: "answer", forecast, actions: [], aiFallback: fallbackReason, ...buildLocalAssistantAnswer(cleanQuestion, context, forecast, { fallback: true, reason: fallbackReason }) };
}

module.exports = {
  profileCommandReply,
  askPulsinho,
  isActionRequest,
  buildAssistantContext,
  buildLocalAssistantAnswer,
  purchaseAmountFromQuestion,
  sanitizeHistory,
  sanitizeProposedAction,
};
