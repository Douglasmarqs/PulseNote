// Detector de assinaturas — encontra cobranças que se repetem (streaming,
// apps, nuvem, academia...) a partir dos lançamentos e das recorrências.
// Puro e sem DOM: roda no navegador (window.PulseSubscriptions) e no Node
// (testes). Não grava nada; quem decide confirmar ou ignorar é o app.
(function exposeSubscriptionDetector(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PulseSubscriptions = api;
})(typeof window !== "undefined" ? window : globalThis, function subscriptionDetectorFactory() {
  const list = (value) => (Array.isArray(value) ? value : []);
  const ws = (item) => String(item?.workspaceId || "personal");
  const round2 = (value) => Math.round(value * 100) / 100;
  const normalize = (value) => String(value || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();
  // Chave do grupo: sem números soltos ("Netflix 09/2026" = "Netflix").
  const keyOf = (value) => normalize(value).split(" ").filter((t) => t && !/^\d+$/.test(t)).join(" ");

  // Serviços que quase sempre são assinatura. Contas de consumo (luz, água,
  // aluguel) ficam de fora: são fixas, mas não são "assinaturas".
  const SERVICE_RE = /\b(netflix|spotify|deezer|tidal|prime video|amazon prime|disney ?\+?|disney plus|star plus|hbo|hbo max|globoplay|youtube premium|youtube music|paramount|apple tv|apple music|apple one|crunchyroll|mubi|telecine|premiere|dazn|twitch|icloud|google one|google drive|dropbox|onedrive|microsoft 365|office 365|adobe|canva|notion|figma|chatgpt|openai|claude|midjourney|github|duolingo|babbel|kindle unlimited|audible|skeelo|ubook|xbox game pass|game pass|playstation plus|ps plus|nintendo online|smart ?fit|smartfit|bluefit|gympass|wellhub|totalpass|academia|clube|assinatura|mensalidade app|revista|jornal|estadao|uol|ifood clube|rappi pro|uber one|meli plus|nubank ultravioleta|tinder|bumble|linkedin premium|vpn|nordvpn)\b/;
  // Testado no texto original (o normalize troca "/" por espaço).
  const INSTALLMENT_RE = /\bparcela|\b\d{1,2}\s*\/\s*\d{1,2}\b|\b\d{1,2}\s+de\s+\d{1,2}\b/;
  const ANNUAL_RE = /\banual\b|\bano\b|\b12 meses\b/;

  const monthIndex = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  function addMonths(iso, months, day) {
    const idx = monthIndex(iso) + months;
    const y = Math.floor(idx / 12);
    const m = idx % 12;
    const d = Math.min(day || Number(iso.slice(8, 10)), daysInMonth(y, m));
    return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  function isSubscriptionLike(description, categoryId) {
    if (categoryId === "assinaturas") return true;
    return SERVICE_RE.test(normalize(description));
  }

  // Nome bonito: o texto original mais recente, sem "assinatura" na frente.
  function prettyName(description) {
    const text = String(description || "").trim().replace(/\s+/g, " ");
    const clean = text.replace(/^(assinatura|mensalidade)\s+(do|da|de)?\s*/i, "").trim() || text;
    return (clean.charAt(0).toUpperCase() + clean.slice(1)).slice(0, 60);
  }

  function priceChangeOf(charges) {
    if (charges.length < 2) return null;
    const last = charges.at(-1).amount;
    const prev = charges.at(-2).amount;
    const diff = round2(last - prev);
    if (Math.abs(diff) < Math.max(1, prev * 0.03)) return null;
    return { from: prev, to: last, diff, since: charges.at(-1).date };
  }

  // Analisa um grupo de cobranças (mesma descrição) e diz se é mensal,
  // anual ou nada. Uma cobrança por mês; se houver muitas no mesmo mês,
  // é compra frequente (ex.: "Amazon"), não assinatura.
  function classify(entries, todayIso) {
    const byMonth = new Map();
    for (const entry of entries) {
      const month = entry.date.slice(0, 7);
      const current = byMonth.get(month);
      if (!current || entry.date > current.date) byMonth.set(month, entry);
    }
    if (entries.length > byMonth.size * 1.34 + 0.01) return null;
    const charges = [...byMonth.values()].sort((a, b) => a.date.localeCompare(b.date));
    const last = charges.at(-1);
    const todayIdx = monthIndex(todayIso);
    const lastIdx = monthIndex(last.date);

    // Mensal: ao menos 2 meses nos últimos 4, sem buracos grandes, preço
    // estável (permite reajuste) e cobrado neste mês ou no anterior.
    const recent = charges.filter((c) => todayIdx - monthIndex(c.date) <= 3);
    if (recent.length >= 2 && todayIdx - lastIdx <= 1) {
      const gaps = recent.slice(1).map((c, i) => monthIndex(c.date) - monthIndex(recent[i].date));
      const steady = recent.slice(1).every((c, i) => c.amount / recent[i].amount >= 0.7 && c.amount / recent[i].amount <= 1.45);
      if (gaps.every((g) => g >= 1 && g <= 2) && steady) {
        const days = recent.map((c) => Number(c.date.slice(8, 10))).sort((a, b) => a - b);
        const day = days[Math.floor(days.length / 2)];
        return { cadence: "monthly", charges: recent, last, day, occurrences: recent.length };
      }
    }

    // Anual: duas cobranças com ~1 ano de distância, ou uma só que diz
    // "anual" na descrição; a última dentro dos últimos 12 meses.
    if (todayIdx - lastIdx <= 12) {
      const prev = charges.at(-2);
      const gap = prev ? lastIdx - monthIndex(prev.date) : 0;
      const similar = prev && last.amount / prev.amount >= 0.7 && last.amount / prev.amount <= 1.5;
      if ((prev && gap >= 11 && gap <= 13 && similar) || (charges.length === 1 && ANNUAL_RE.test(normalize(last.description)))) {
        return { cadence: "annual", charges: prev ? [prev, last] : [last], last, day: Number(last.date.slice(8, 10)), occurrences: prev ? 2 : 1 };
      }
    }
    return null;
  }

  function detectSubscriptions({ finances = [], recurrents = [], workspaceId = "personal", today, dismissed = [], confirmed = [] } = {}) {
    const todayIso = /^\d{4}-\d{2}-\d{2}$/.test(String(today || "")) ? today : new Date().toISOString().slice(0, 10);
    const dismissedSet = new Set(list(dismissed));
    const confirmedSet = new Set(list(confirmed));
    const fromIdx = monthIndex(todayIso) - 25; // anual precisa de 2 cobranças
    const groups = new Map();
    for (const entry of list(finances)) {
      if (ws(entry) !== workspaceId || entry.type === "receita") continue;
      const date = String(entry.date || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayIso || monthIndex(date) < fromIdx) continue;
      const amount = Number(entry.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const text = normalize(entry.description);
      if (text.length < 3 || INSTALLMENT_RE.test(String(entry.description).toLowerCase())) continue;
      const key = keyOf(entry.description);
      if (key.length < 3) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ date, amount, description: entry.description, category: entry.category || "outros" });
    }

    const items = [];
    const usedKeys = new Set();

    // 1) Recorrências cadastradas que são assinaturas: já confirmadas.
    for (const rec of list(recurrents)) {
      if (ws(rec) !== workspaceId || rec.type === "receita") continue;
      const amount = Number(rec.amount);
      if (!Number.isFinite(amount) || amount <= 0 || !isSubscriptionLike(rec.description, rec.categoryId)) continue;
      const key = keyOf(rec.description);
      const history = (groups.get(key) || []).slice().sort((a, b) => a.date.localeCompare(b.date));
      const day = Math.min(31, Math.max(1, Number(rec.day) || 1));
      const thisMonthDay = addMonths(todayIso.slice(0, 8) + "01", 0, day);
      const charged = history.some((c) => c.date.slice(0, 7) === todayIso.slice(0, 7));
      const nextDate = charged || thisMonthDay < todayIso ? addMonths(todayIso.slice(0, 8) + "01", 1, day) : thisMonthDay;
      usedKeys.add(key);
      items.push({
        key, source: "recurrent", recurrentId: rec.id, cadence: "monthly",
        name: prettyName(rec.description), description: rec.description, categoryId: rec.categoryId || "assinaturas",
        amount: round2(amount), monthly: round2(amount), yearly: round2(amount * 12), day,
        lastDate: history.at(-1)?.date || "", nextDate, occurrences: history.length,
        priceChange: priceChangeOf(history),
      });
    }

    // 2) Detectadas nos lançamentos (ainda não confirmadas).
    for (const [key, entries] of groups) {
      if (usedKeys.has(key) || dismissedSet.has(key)) continue;
      const last = entries.reduce((a, b) => (b.date > a.date ? b : a));
      if (!isSubscriptionLike(last.description, last.category)) continue;
      const found = classify(entries, todayIso);
      if (!found) continue;
      const amount = found.last.amount;
      const monthly = found.cadence === "annual" ? amount / 12 : amount;
      const nextDate = addMonths(found.last.date, found.cadence === "annual" ? 12 : 1, found.day);
      items.push({
        key, source: confirmedSet.has(key) ? "confirmed" : "detected", recurrentId: "", cadence: found.cadence,
        name: prettyName(found.last.description), description: found.last.description, categoryId: found.last.category,
        amount: round2(amount), monthly: round2(monthly), yearly: round2(found.cadence === "annual" ? amount : amount * 12),
        day: found.day, lastDate: found.last.date, nextDate, occurrences: found.occurrences,
        priceChange: priceChangeOf(found.charges),
      });
    }

    items.sort((a, b) => b.monthly - a.monthly || a.name.localeCompare(b.name));
    const monthlyTotal = round2(items.reduce((sum, item) => sum + item.monthly, 0));
    return {
      items,
      monthlyTotal,
      yearlyTotal: round2(items.reduce((sum, item) => sum + item.yearly, 0)),
      detectedCount: items.filter((item) => item.source === "detected").length,
      increases: items.filter((item) => item.priceChange && item.priceChange.diff > 0),
    };
  }

  return { detectSubscriptions, isSubscriptionLike, subscriptionKey: keyOf };
});
