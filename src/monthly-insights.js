// Relatório do mês — resume um mês fechado em números e escolhe os 3
// aprendizados mais úteis (o que mais mudou, quanto sobrou, limites,
// gastinhos...). Puro e sem DOM: roda no navegador (window.PulseMonthly) e
// no servidor (api/send-reminders.js, para o aviso automático do dia 1).
(function exposeMonthlyInsights(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PulseMonthly = api;
})(typeof window !== "undefined" ? window : globalThis, function monthlyInsightsFactory() {
  const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const MIN_EXPENSES = 5;
  const SMALL_LIMIT = 30;
  const list = (value) => (Array.isArray(value) ? value : []);
  const wsOf = (item) => String(item?.workspaceId || "personal");
  const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const round2 = (value) => Math.round(value * 100) / 100;
  const pctOf = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
  const money = (value) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
    .format(round2(num(value))).replace(/ /g, " ");
  const moneyShort = (value) => (Math.abs(value) >= 100 ? money(Math.round(value)).replace(/,00$/, "") : money(value));

  function shiftMonth(monthKey, delta) {
    const [y, m] = monthKey.split("-").map(Number);
    const idx = y * 12 + (m - 1) + delta;
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
  }
  const monthName = (monthKey) => MONTHS[Number(monthKey.slice(5, 7)) - 1] || "";
  function weekendDays(monthKey) {
    let count = 0;
    for (let d = 1; d <= daysIn(monthKey); d++) {
      const day = new Date(`${monthKey}-${String(d).padStart(2, "0")}T12:00:00Z`).getUTCDay();
      if (day === 0 || day === 6) count++;
    }
    return count;
  }
  const daysIn = (monthKey) => { const [y, m] = monthKey.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

  function monthTotals(entries, monthKey) {
    const byCat = new Map();
    let receitas = 0;
    let despesas = 0;
    const expenses = [];
    for (const f of entries) {
      if (!f.date.startsWith(monthKey)) continue;
      const amount = num(f.amount);
      if (amount <= 0) continue;
      if (f.type === "receita") receitas += amount;
      else if (f.type === "despesa") {
        despesas += amount;
        expenses.push(f);
        const cat = f.category || "outros";
        byCat.set(cat, (byCat.get(cat) || 0) + amount);
      }
    }
    return { receitas, despesas, byCat, expenses };
  }

  // Monta o relatório de `monthKey`. `categoryName(id)` dá o nome bonito.
  function buildMonthlyReport({ finances = [], finGoals = [], workspaceId = "personal", monthKey, categoryName } = {}) {
    if (!/^\d{4}-\d{2}$/.test(String(monthKey || ""))) return null;
    const nameOf = typeof categoryName === "function" ? categoryName : (id) => String(id || "Outros");
    const entries = list(finances).filter((f) => f && wsOf(f) === workspaceId && typeof f.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(f.date));
    const cur = monthTotals(entries, monthKey);
    const prevKey = shiftMonth(monthKey, -1);
    const prev = monthTotals(entries, prevKey);
    // Média por categoria nos 3 meses anteriores que tiveram despesas.
    const history = [1, 2, 3].map((d) => monthTotals(entries, shiftMonth(monthKey, -d))).filter((t) => t.despesas > 0);
    const avgOf = (cat) => (history.length ? history.reduce((s, t) => s + (t.byCat.get(cat) || 0), 0) / history.length : 0);
    const saldo = cur.receitas - cur.despesas;
    const report = {
      monthKey,
      monthName: monthName(monthKey),
      prevMonthName: monthName(prevKey),
      receitas: round2(cur.receitas),
      despesas: round2(cur.despesas),
      saldo: round2(saldo),
      savingsRate: cur.receitas > 0 ? pctOf(saldo, cur.receitas) : null,
      expensesCount: cur.expenses.length,
      prevDespesas: round2(prev.despesas),
      despesasChange: prev.despesas > 0 ? pctOf(cur.despesas - prev.despesas, prev.despesas) : null,
      ready: cur.expenses.length >= MIN_EXPENSES,
      insights: [],
    };
    if (!report.ready) return report;

    const total = cur.despesas;
    const candidates = [];
    const add = (kind, score, insight) => candidates.push({ kind, score, ...insight });

    // 1) Categorias que mais mudaram em relação à média.
    if (history.length) {
      let up = null;
      let down = null;
      const cats = new Set([...cur.byCat.keys(), ...history.flatMap((t) => [...t.byCat.keys()])]);
      for (const cat of cats) {
        const value = cur.byCat.get(cat) || 0;
        const avg = avgOf(cat);
        if (avg <= 0) continue;
        const diff = value - avg;
        if (Math.abs(diff) < Math.max(50, avg * 0.25)) continue;
        if (diff > 0 && (!up || diff > up.diff)) up = { cat, value, avg, diff };
        if (diff < 0 && (!down || diff < down.diff)) down = { cat, value, avg, diff };
      }
      if (up) {
        const pct = pctOf(up.diff, up.avg);
        add("catUp", 40 + Math.min(40, (up.diff / total) * 100) + Math.min(15, pct / 10), {
          id: `catUp:${up.cat}`, focus: up.cat, tone: "warn", icon: "trend-up",
          title: `${nameOf(up.cat)} subiu ${pct}%`,
          text: `Foram ${moneyShort(up.value)}, contra a média de ${moneyShort(up.avg)} — ${moneyShort(up.diff)} a mais.`,
          short: `${nameOf(up.cat)} subiu ${pct}% (${moneyShort(up.diff)} acima da média)`,
          compare: { label: monthName(monthKey).slice(0, 3), value: round2(up.value), baseLabel: "média", base: round2(up.avg) },
        });
      }
      if (down) {
        const pct = pctOf(-down.diff, down.avg);
        add("catDown", 30 + Math.min(35, (-down.diff / Math.max(total, 1)) * 100) + Math.min(10, pct / 10), {
          id: `catDown:${down.cat}`, focus: down.cat, tone: "good", icon: "trend-down",
          title: `${nameOf(down.cat)} caiu ${pct}%`,
          text: `${moneyShort(-down.diff)} a menos que a média: ${moneyShort(down.value)} contra ${moneyShort(down.avg)}.`,
          short: `${nameOf(down.cat)} caiu ${pct}% (${moneyShort(-down.diff)} a menos)`,
          compare: { label: monthName(monthKey).slice(0, 3), value: round2(down.value), baseLabel: "média", base: round2(down.avg) },
        });
      }
      // Gasto que não existia nos meses anteriores.
      let fresh = null;
      if (history.length >= 2) {
        for (const [cat, value] of cur.byCat) {
          if (avgOf(cat) > 0 || value < Math.max(100, total * 0.08)) continue;
          if (!fresh || value > fresh.value) fresh = { cat, value };
        }
      }
      if (fresh) {
        add("catNew", 28 + Math.min(30, (fresh.value / total) * 100), {
          id: `catNew:${fresh.cat}`, focus: fresh.cat, tone: "info", icon: "plus",
          title: `Gasto novo: ${nameOf(fresh.cat)}`,
          text: `${moneyShort(fresh.value)} em ${nameOf(fresh.cat)}, que não aparecia nos meses anteriores.`,
          short: `gasto novo em ${nameOf(fresh.cat)} (${moneyShort(fresh.value)})`,
        });
      }
    }

    // 2) Quanto sobrou do que entrou.
    if (cur.receitas > 0) {
      const rate = saldo / cur.receitas;
      if (rate < 0) {
        add("savings", 72, {
          id: "savings:neg", tone: "bad", icon: "alert",
          title: "Saiu mais do que entrou",
          text: `As despesas passaram as receitas em ${moneyShort(-saldo)}.`,
          short: `as despesas passaram as receitas em ${moneyShort(-saldo)}`,
        });
      } else if (rate >= 0.1) {
        add("savings", 32 + Math.min(30, rate * 60), {
          id: "savings:good", tone: "good", icon: "check-circle",
          title: `Você guardou ${pctOf(saldo, cur.receitas)}% do que entrou`,
          text: `Sobraram ${moneyShort(saldo)} de ${moneyShort(cur.receitas)} em receitas.`,
          short: `você guardou ${pctOf(saldo, cur.receitas)}% do que entrou (${moneyShort(saldo)})`,
        });
      } else {
        add("savings", 38, {
          id: "savings:low", tone: "warn", icon: "wallet",
          title: `Sobrou ${Math.floor(rate * 100)}% das receitas`,
          text: `${moneyShort(saldo)} de ${moneyShort(cur.receitas)}. Separar 10% no começo do mês ajuda a chegar lá.`,
          short: `sobrou ${Math.floor(rate * 100)}% das receitas`,
        });
      }
    }

    // 3) Limites do orçamento.
    const goals = list(finGoals).filter((g) => g && g.categoryId && num(g.limit) > 0 && wsOf(g) === workspaceId);
    const seenGoal = new Set();
    const budgets = goals.filter((g) => !seenGoal.has(g.categoryId) && seenGoal.add(g.categoryId))
      .map((g) => ({ cat: g.categoryId, limit: num(g.limit), spent: cur.byCat.get(g.categoryId) || 0 }));
    if (budgets.length >= 2) {
      const over = budgets.filter((b) => b.spent > b.limit).sort((a, b) => (b.spent - b.limit) - (a.spent - a.limit));
      if (!over.length) {
        add("budgets", 44, {
          id: "budgets:ok", tone: "good", icon: "target",
          title: `Os ${budgets.length} limites foram respeitados`,
          text: `Nenhuma categoria com limite passou do combinado em ${monthName(monthKey)}.`,
          short: `os ${budgets.length} limites do orçamento foram respeitados`,
        });
      } else {
        const worst = over[0];
        add("budgets", 46 + Math.min(20, ((worst.spent - worst.limit) / total) * 100), {
          id: `budgets:over:${worst.cat}`, focus: worst.cat, tone: "warn", icon: "target",
          title: `${budgets.length - over.length} de ${budgets.length} limites respeitados`,
          text: over.length === 1
            ? `${nameOf(worst.cat)} passou ${moneyShort(worst.spent - worst.limit)} do limite.`
            : `${nameOf(worst.cat)} foi o que mais passou: ${moneyShort(worst.spent - worst.limit)} acima.`,
          short: `${budgets.length - over.length} de ${budgets.length} limites respeitados (${nameOf(worst.cat)} passou ${moneyShort(worst.spent - worst.limit)})`,
        });
      }
    }

    // 4) Gastinhos que somam.
    const small = cur.expenses.filter((f) => num(f.amount) <= SMALL_LIMIT);
    const smallSum = small.reduce((s, f) => s + num(f.amount), 0);
    if (small.length >= 10 && smallSum >= Math.max(150, total * 0.08)) {
      add("small", 26 + Math.min(30, (smallSum / total) * 120), {
        id: "small", tone: "info", icon: "sparkle",
        title: `Gastos pequenos somaram ${moneyShort(smallSum)}`,
        text: `Foram ${small.length} compras de até ${moneyShort(SMALL_LIMIT)} — cerca de ${moneyShort(smallSum / daysIn(monthKey))} por dia, quase sem perceber.`,
        short: `${small.length} gastos pequenos somaram ${moneyShort(smallSum)}`,
      });
    }

    // 5) Um gasto que pesou sozinho — fora os fixos (aluguel, escola...),
    // que se repetem todo mês e não ensinam nada novo.
    const descKey = (f) => String(f.description || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
    const usual = new Set(history.flatMap((t) => t.expenses.map(descKey)).filter(Boolean));
    const biggest = cur.expenses.filter((f) => !usual.has(descKey(f)))
      .reduce((a, b) => (num(b.amount) > num(a?.amount) ? b : a), null);
    if (biggest && num(biggest.amount) >= 300 && num(biggest.amount) / total >= 0.25) {
      const label = String(biggest.description || nameOf(biggest.category)).trim().slice(0, 40);
      add("biggest", 22 + Math.min(30, (num(biggest.amount) / total) * 50), {
        id: `biggest:${biggest.id || label}`, focus: biggest.category || "outros", tone: "info", icon: "receipt",
        title: "Um gasto pesou no mês",
        text: `${label} (${moneyShort(num(biggest.amount))}) foi ${pctOf(num(biggest.amount), total)}% de tudo que saiu.`,
        short: `${label} foi ${pctOf(num(biggest.amount), total)}% dos gastos`,
      });
    }

    // 6) Fins de semana.
    if (cur.expenses.length >= 8) {
      const weekend = cur.expenses.filter((f) => { const d = new Date(`${f.date.slice(0, 10)}T12:00:00Z`).getUTCDay(); return d === 0 || d === 6; });
      const weekendSum = weekend.reduce((s, f) => s + num(f.amount), 0);
      const share = weekendSum / total;
      if (share >= 0.45 && weekend.length >= 3) {
        add("weekend", 20 + Math.min(25, (share - 0.3) * 80), {
          id: "weekend", tone: "info", icon: "calendar",
          title: `Fins de semana: ${pctOf(weekendSum, total)}% dos gastos`,
          text: `${moneyShort(weekendSum)} em sábados e domingos, que são só ${pctOf(weekendDays(monthKey), daysIn(monthKey))}% dos dias do mês.`,
          short: `${pctOf(weekendSum, total)}% dos gastos foram em fins de semana`,
        });
      }
    }

    // 7) Total do mês contra o anterior.
    if (prev.despesas > 0) {
      const change = (cur.despesas - prev.despesas) / prev.despesas;
      if (Math.abs(change) >= 0.1) {
        const pct = Math.round(Math.abs(change) * 100);
        add("total", 24 + Math.min(30, Math.abs(change) * 60), change > 0 ? {
          id: "total:up", tone: "warn", icon: "trend-up",
          title: `Gastos ${pct}% acima de ${report.prevMonthName}`,
          text: `${moneyShort(cur.despesas)} contra ${moneyShort(prev.despesas)} no mês anterior.`,
          short: `os gastos ficaram ${pct}% acima de ${report.prevMonthName}`,
        } : {
          id: "total:down", tone: "good", icon: "trend-down",
          title: `Gastos ${pct}% abaixo de ${report.prevMonthName}`,
          text: `${moneyShort(cur.despesas)} contra ${moneyShort(prev.despesas)} no mês anterior.`,
          short: `os gastos ficaram ${pct}% abaixo de ${report.prevMonthName}`,
        });
      }
    }

    // Os 3 de maior peso, um de cada tipo e sem repetir a mesma categoria.
    // "Total" e "categoria que subiu" dizem quase o mesmo: só entram juntos
    // se faltar assunto.
    candidates.sort((a, b) => b.score - a.score);
    const picked = [];
    const kinds = new Set();
    const focus = new Set();
    for (const item of candidates) {
      if (picked.length === 3) break;
      if (kinds.has(item.kind) || (item.focus && focus.has(item.focus))) continue;
      if (item.kind === "total" && (kinds.has("catUp") || kinds.has("catDown"))) continue;
      picked.push(item);
      kinds.add(item.kind);
      if (item.focus) focus.add(item.focus);
    }
    for (const item of candidates) {
      if (picked.length === 3) break;
      if (!picked.includes(item) && !kinds.has(item.kind)) { picked.push(item); kinds.add(item.kind); }
    }
    report.insights = picked.map(({ kind, score, focus: _focus, ...rest }) => ({ kind, ...rest }));
    return report;
  }

  // Texto de uma linha para o WhatsApp/push (sem quebras: é parâmetro de
  // template da Meta).
  function reportPlainText(report) {
    if (!report || !report.ready || !report.insights.length) return "";
    const items = report.insights.map((item, i) => `${i + 1}) ${item.short}`).join("; ");
    return `seu relatório de ${report.monthName} chegou: ${items}. Veja os detalhes em Finanças › Análise.`;
  }

  return { buildMonthlyReport, reportPlainText, shiftMonth, MIN_EXPENSES };
});
