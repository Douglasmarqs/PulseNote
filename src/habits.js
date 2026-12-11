// Hábitos (aba do Planner). O mesmo cálculo roda no app e no servidor
// (WhatsApp, Pulsinho e lembretes) pelo espelho api/_lib/habits.js.
//
// Um hábito é { id, name, icon, tone, kind, target, unit, step, auto,
// categoryId, schedule: { type: "daily"|"days"|"weekly", days: [0..6], times },
// reminders: ["HH:MM", …] (até 3; "reminder" = o primeiro, por compatibilidade),
// log: { "YYYY-MM-DD": n }, skips: { "YYYY-MM-DD": 1 }, createdAt, paused, order }.
//  • kind "check": um toque por dia; "count": n por dia (ex.: 8 copos,
//    2.000 ml, 20 minutos). "step" é quanto cada toque soma (ex.: 250 ml).
//  • skips: dias "pulados" de propósito (viagem, doença, descanso): não
//    contam como falta e não quebram a sequência.
//  • auto: marca sozinho com o que a pessoa já faz no app:
//      nospend → nenhum gasto na categoria no dia ("Sem delivery")
//      save    → dinheiro guardado numa caixinha no dia
//      journal → uma nota criada no dia
//      tasks   → N tarefas concluídas no dia
//  • Semana começa na segunda (como o resto do Planner).

export const HABIT_TONES = ["green", "blue", "violet", "amber", "pink", "teal", "red", "orange"];
// Ícones que a pessoa pode escolher, em grupos (o botão "+" da janela).
// Todos existem no sprite do app (src/index.html, "i-<nome>").
export const HABIT_ICON_GROUPS = [
  { key: "body", label: "Corpo e saúde", icons: ["dumbbell", "walk", "bike", "heart", "pill", "tooth", "droplet", "apple", "salad", "bed", "moon", "no-smoke"] },
  { key: "mind", label: "Mente e estudo", icons: ["book", "lotus", "bulb", "graduation", "pencil", "note", "smile", "sun", "sunrise", "globe", "briefcase", "chat"] },
  { key: "home", label: "Casa e rotina", icons: ["house", "broom", "clock", "sprout", "leaf", "paw", "car", "family", "cart", "shirt", "task-check", "check-circle"] },
  { key: "money", label: "Dinheiro", icons: ["piggy", "coin", "wallet", "card", "bank", "trend-up", "target", "receipt", "bag", "fork", "coffee", "gift"] },
  { key: "fun", label: "Lazer e criatividade", icons: ["music", "camera", "paint", "film", "gamepad", "plane", "code", "laptop", "smartphone", "star", "flame", "trophy"] },
];
export const HABIT_ICONS = HABIT_ICON_GROUPS.flatMap((group) => group.icons);
export const HABIT_AUTO_KINDS = ["nospend", "save", "journal", "tasks"];
export const HABIT_LIMIT = 20;
export const HABIT_REMINDER_LIMIT = 3;
export const HABIT_COUNT_MAX = 100000;

// Unidades prontas dos hábitos de contar: meta e passo sugeridos e os
// atalhos da janela de quantidade. Outras unidades usam o passo × 1, 2, 5.
export const HABIT_UNITS = [
  { unit: "copos", target: 8, step: 1, quick: [1, 2, 3] },
  { unit: "ml", target: 2000, step: 250, quick: [150, 250, 350, 500] },
  { unit: "minutos", target: 20, step: 5, quick: [5, 10, 15, 30] },
  { unit: "páginas", target: 20, step: 5, quick: [1, 5, 10, 20] },
  { unit: "passos", target: 8000, step: 1000, quick: [500, 1000, 2000, 5000] },
  { unit: "km", target: 5, step: 1, quick: [1, 2, 3, 5] },
  { unit: "séries", target: 3, step: 1, quick: [1, 2, 3] },
  { unit: "vezes", target: 3, step: 1, quick: [1, 2, 3] },
];
export function habitUnitPreset(unit) {
  const key = plainText(unit);
  return HABIT_UNITS.find((u) => plainText(u.unit) === key) || null;
}
// Atalhos de quantidade de um hábito de contar (sem repetidos, crescentes).
export function habitQuickAmounts(habit) {
  const preset = habitUnitPreset(habit?.unit);
  const step = Math.max(1, Number(habit?.step) || 1);
  const list = preset && preset.step === step ? preset.quick : [step, step * 2, step * 5];
  return [...new Set(list.filter((n) => n >= 1 && n <= HABIT_COUNT_MAX))].sort((a, b) => a - b).slice(0, 4);
}
// "2.000 ml", "1 copo", "20 minutos".
export function formatHabitAmount(value, unit = "") {
  const n = Math.round(Number(value) || 0);
  const text = n.toLocaleString("pt-BR");
  const u = String(unit || "").trim();
  if (!u) return text;
  if (n === 1) {
    const singular = { copos: "copo", minutos: "minuto", "páginas": "página", paginas: "página", passos: "passo", "séries": "série", series: "série", vezes: "vez" }[u];
    return `${text} ${singular || u}`;
  }
  return `${text} ${u}`;
}
// Texto do lembrete de um hábito (push e WhatsApp); o formulário do app
// mostra a mesma prévia. "plain" entra no modelo do WhatsApp: uma linha só,
// sem emoji, continuando a frase do modelo.
export function habitReminderText(habit, value = 0) {
  const title = `${habitEmoji(habit)} ${habit.name}`;
  if (habit.kind === "count") {
    const goal = formatHabitAmount(habit.target, habit.unit);
    const left = formatHabitAmount(Math.max(0, habit.target - value), habit.unit);
    const step = formatHabitAmount(habit.step, habit.unit);
    const quick = habitQuickAmounts(habit);
    const example = formatHabitAmount(quick.find((n) => n > habit.step) || habit.step * 2, habit.unit);
    const so = value > 0 ? `${Math.round(value).toLocaleString("pt-BR")} de ${goal} até agora, faltam ${left}` : `meta de hoje: ${goal}`;
    return {
      title,
      body: `${so.charAt(0).toUpperCase()}${so.slice(1)}. Toque para somar ${step}.`,
      plain: `hora de "${habit.name}": ${so}. Responda "feito" para somar ${step} ou mande a quantidade (ex.: ${example}).`,
    };
  }
  return {
    title,
    body: "Hora do seu hábito. Já fez? Toque para marcar.",
    plain: `hora de "${habit.name}". Quando fizer, responda "feito" que eu marco. Se hoje não der, responda "pular" e a sequência continua.`,
  };
}

export const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const HABIT_EMOJI = {
  dumbbell: "🏋️", droplet: "💧", book: "📖", pill: "💊", leaf: "🧘", sun: "🚶", graduation: "📚", clock: "😴",
  tooth: "🦷", heart: "❤️", bike: "🚴", music: "🎵", coffee: "☕", paw: "🐾", smartphone: "📵", pencil: "✍️",
  star: "⭐", "check-circle": "✅", fork: "🍔", piggy: "🐷", note: "📝", "task-check": "✅",
  walk: "🚶", apple: "🍎", salad: "🥗", bed: "🛏️", moon: "😴", "no-smoke": "🚭", lotus: "🧘", bulb: "💡",
  smile: "🙂", sunrise: "🌅", globe: "🌍", briefcase: "💼", chat: "💬", house: "🏠", broom: "🧹", sprout: "🌱",
  car: "🚗", card: "💳", "trend-up": "📈", target: "🎯", bag: "🛍️", family: "👨‍👩‍👧", cart: "🛒", shirt: "👕", coin: "🪙", wallet: "👛", bank: "🏦", receipt: "🧾",
  gift: "🎁", camera: "📷", paint: "🎨", film: "🎬", gamepad: "🎮", plane: "✈️", code: "💻", laptop: "💻",
  flame: "🔥", trophy: "🏆",
};

// Cor que cada ícone sugere (a pessoa pode trocar) e o nome falado de
// cada um (leitor de tela, dica e o que o Pulsinho entende no WhatsApp).
export const HABIT_ICON_TONE = {
  dumbbell: "green", walk: "amber", bike: "orange", heart: "red", pill: "pink", tooth: "teal", droplet: "blue", apple: "red",
  salad: "green", bed: "violet", moon: "violet", "no-smoke": "red",
  book: "violet", lotus: "teal", bulb: "amber", graduation: "blue", pencil: "violet", note: "violet", smile: "amber",
  sun: "amber", sunrise: "orange", globe: "blue", briefcase: "blue", chat: "teal",
  house: "orange", broom: "teal", clock: "violet", sprout: "green", leaf: "teal", paw: "amber", car: "blue",
  family: "orange", cart: "green", shirt: "blue", "task-check": "green", "check-circle": "green",
  piggy: "pink", coin: "amber", wallet: "green", card: "violet", bank: "blue", "trend-up": "green", target: "red", bag: "orange",
  receipt: "teal", fork: "amber", coffee: "orange", gift: "pink",
  music: "pink", camera: "blue", paint: "pink", film: "red", gamepad: "violet", plane: "blue", code: "teal",
  laptop: "blue", smartphone: "red", star: "amber", flame: "orange", trophy: "amber",
};
export const HABIT_ICON_LABELS = {
  dumbbell: "Academia", walk: "Caminhada", bike: "Bicicleta", heart: "Coração", pill: "Remédio", tooth: "Dentes", droplet: "Água",
  apple: "Fruta", salad: "Comida saudável", bed: "Cama", moon: "Sono", "no-smoke": "Sem cigarro",
  book: "Leitura", lotus: "Meditação", bulb: "Ideia", graduation: "Estudo", pencil: "Escrita", note: "Diário", smile: "Humor",
  sun: "Sol", sunrise: "Manhã", globe: "Idioma", briefcase: "Trabalho", chat: "Conversa",
  house: "Casa", broom: "Limpeza", clock: "Horário", sprout: "Plantas", leaf: "Natureza", paw: "Pet", car: "Carro",
  family: "Família", cart: "Compras", shirt: "Roupas", "task-check": "Tarefas", "check-circle": "Feito",
  piggy: "Cofrinho", coin: "Moeda", wallet: "Carteira", card: "Cartão", bank: "Banco", "trend-up": "Investimento", target: "Objetivo", bag: "Sacola",
  receipt: "Contas", fork: "Refeição", coffee: "Café", gift: "Presente",
  music: "Música", camera: "Foto", paint: "Arte", film: "Filme", gamepad: "Jogos", plane: "Viagem", code: "Programação",
  laptop: "Computador", smartphone: "Celular", star: "Estrela", flame: "Foguinho", trophy: "Troféu",
};
export const HABIT_TONE_LABELS = { green: "Verde", blue: "Azul", violet: "Roxo", amber: "Amarelo", pink: "Rosa", teal: "Verde-água", red: "Vermelho", orange: "Laranja" };
// Outras palavras (sem acento) que apontam para cada ícone, além do nome.
const ICON_WORDS = {
  dumbbell: ["treino", "treinar", "musculacao", "haltere", "malhar", "crossfit"], walk: ["caminhar", "andar", "correr", "corrida", "passos"],
  bike: ["bike", "pedalar", "ciclismo"], heart: ["amor", "cardio", "saude"], pill: ["vitamina", "comprimido", "pilula", "suplemento", "medicamento"],
  tooth: ["dente", "fio dental", "escovar"], droplet: ["gota", "copo", "copos"], apple: ["frutas", "maca"],
  salad: ["salada", "dieta", "legumes", "verdura", "verduras"], bed: ["arrumar a cama", "deitar"], moon: ["dormir", "lua", "noite"],
  "no-smoke": ["cigarro", "fumar", "parar de fumar"], book: ["livro", "livros", "ler"], lotus: ["meditar", "yoga", "respirar", "respiracao", "lotus"],
  bulb: ["lampada", "criatividade"], graduation: ["estudar", "faculdade", "curso", "aula"], pencil: ["escrever", "lapis", "caneta"],
  note: ["nota", "anotacao", "journal"], smile: ["sorriso", "gratidao", "feliz"], sunrise: ["acordar cedo", "nascer do sol", "acordar"],
  globe: ["ingles", "espanhol", "lingua", "mundo"], briefcase: ["emprego", "maleta", "trampo"], chat: ["ligar", "mensagem", "conversar"],
  broom: ["limpar", "faxina", "vassoura", "arrumar a casa"], clock: ["relogio", "pontualidade"], sprout: ["planta", "regar", "jardim", "broto"],
  leaf: ["folha"], paw: ["cachorro", "gato", "cao", "animal"], car: ["dirigir", "automovel"], family: ["filhos", "filho", "filha", "pais"],
  cart: ["mercado", "carrinho", "supermercado"], shirt: ["roupa", "camisa", "lavar roupa"], "task-check": ["tarefa", "checklist"],
  "check-circle": ["check", "padrao"], piggy: ["poupar", "guardar dinheiro", "economizar", "porquinho"], coin: ["dinheiro", "moedas"],
  card: ["cartao de credito"], "trend-up": ["investir", "investimentos", "grafico"], target: ["alvo", "meta"], receipt: ["boleto", "recibo", "conta"],
  bag: ["shopping"], fork: ["comida", "almoco", "jantar", "garfo"], coffee: ["xicara"], gift: ["presentes"],
  music: ["violao", "piano", "cantar", "instrumento", "guitarra"], camera: ["fotografia", "camera", "fotos"], paint: ["pintura", "desenhar", "desenho", "pintar"],
  film: ["cinema", "serie", "filmes"], gamepad: ["jogo", "videogame", "game", "games"], plane: ["viajar", "aviao"], code: ["programar", "codigo"],
  laptop: ["notebook", "pc"], smartphone: ["telefone", "tela", "redes sociais"], star: ["estrelinha"], flame: ["fogo", "chama"], trophy: ["conquista", "vitoria", "trofeu"],
};
const TONE_WORDS = [
  ["teal", ["verde agua", "turquesa", "ciano", "verde azulado"]], ["green", ["verde"]], ["blue", ["azul"]],
  ["violet", ["roxo", "roxa", "lilas", "violeta", "roxinho"]], ["amber", ["amarelo", "amarela", "dourado", "ouro"]],
  ["pink", ["rosa", "pink"]], ["red", ["vermelho", "vermelha"]], ["orange", ["laranja"]],
];
const noVariant = (text) => String(text || "").replace(/[\uFE0E\uFE0F]/g, "");

// Ícone pedido em palavras ou emoji ("livro", "📚", "ícone de planta") →
// chave do ícone, ou "" se não houver um parecido.
export function resolveHabitIcon(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (HABIT_ICONS.includes(raw)) return raw;
  const bare = noVariant(raw);
  const extraEmoji = { "📚": "book", "🎓": "graduation", "🖥": "laptop", "🏠": "house", "🧹": "broom", "📝": "note", "🏃": "walk", "🏋": "dumbbell", "🧘‍♀": "lotus", "🌿": "leaf", "☀": "sun", "🌙": "moon", "💤": "moon", "🐶": "paw", "🐱": "paw", "🎸": "music", "🎹": "music", "🖌": "paint", "📖": "book", "💰": "coin", "💵": "coin", "🚭": "no-smoke", "🦷": "tooth", "🍏": "apple", "🥦": "salad", "🧠": "bulb", "❤": "heart", "🔥": "flame" };
  for (const [emoji, icon] of Object.entries(extraEmoji)) if (bare.includes(noVariant(emoji))) return icon;
  for (const icon of HABIT_ICONS) if (HABIT_EMOJI[icon] && bare.includes(noVariant(HABIT_EMOJI[icon]))) return icon;
  const text = ` ${plainText(raw).replace(/\b(icone|icones|o|a|de|do|da|um|uma|com|desenho|simbolo|emoji)\b/g, " ").replace(/\s+/g, " ").trim()} `;
  if (!text.trim()) return "";
  for (const icon of HABIT_ICONS) {
    if (text.trim() === plainText(HABIT_ICON_LABELS[icon]) || text.trim() === plainText(icon)) return icon;
  }
  return guessHabitIcon(text);
}

// Ícone que combina com o nome do hábito ("Regar as plantas" → planta),
// pela palavra mais longa que bater. "" se nada bater.
export function guessHabitIcon(name) {
  const text = ` ${plainText(name)} `;
  let best = "";
  let bestLength = 0;
  for (const icon of HABIT_ICONS) {
    for (const word of [plainText(HABIT_ICON_LABELS[icon]), ...arr(ICON_WORDS[icon])]) {
      if (word && word.length > bestLength && text.includes(` ${word} `)) { best = icon; bestLength = word.length; }
    }
  }
  return best;
}

// Cor pedida em palavras ("azul", "verde-água") → tom, ou "".
export function resolveHabitTone(value) {
  const raw = String(value || "").trim();
  if (HABIT_TONES.includes(raw)) return raw;
  const text = ` ${plainText(raw)} `;
  for (const [tone, words] of TONE_WORDS) if (words.some((w) => text.includes(` ${w} `))) return tone;
  return "";
}

// Modelos. "words" são as palavras que, numa mensagem curta, marcam o
// hábito sem gastar IA ("fiz academia", "bebi 2 copos", "li").
export const HABIT_PRESETS = [
  { key: "gym", name: "Academia", icon: "dumbbell", tone: "green", schedule: { type: "days", days: [1, 3, 5] }, words: ["academia", "treino", "treinei", "treinar", "malhei", "malhar", "musculacao", "crossfit", "pilates"] },
  { key: "water", name: "Beber água", icon: "droplet", tone: "blue", kind: "count", target: 8, unit: "copos", words: ["agua", "copo", "copos", "garrafa", "garrafinha", "garrafas"] },
  { key: "read", name: "Ler 10 minutos", icon: "book", tone: "violet", words: ["leitura", "livro", "lendo", "paginas", "capitulo"], weak: ["li", "ler"] },
  { key: "meds", name: "Tomar remédio", icon: "pill", tone: "pink", reminder: "08:00", words: ["remedio", "remedios", "vitamina", "vitaminas", "comprimido", "suplemento", "medicamento", "anticoncepcional"] },
  { key: "meditate", name: "Meditar", icon: "lotus", tone: "teal", words: ["meditei", "meditar", "meditacao", "respiracao"] },
  { key: "walk", name: "Caminhar", icon: "walk", tone: "amber", words: ["caminhei", "caminhar", "caminhada", "andei", "corri", "corrida"] },
  { key: "study", name: "Estudar", icon: "graduation", tone: "blue", words: ["estudei", "estudar", "estudo", "estudos"] },
  { key: "sleep", name: "Dormir antes das 23h", icon: "moon", tone: "violet", reminder: "22:30", words: ["dormi", "dormir", "deitei"] },
  { key: "floss", name: "Fio dental", icon: "tooth", tone: "teal", words: ["fio", "dental"] },
];

export const HABIT_AUTO_PRESETS = [
  { key: "nodelivery", name: "Sem delivery", icon: "fork", tone: "amber", auto: "nospend", categoryId: "alimentacao", hint: "pelos lançamentos" },
  { key: "save", name: "Guardar dinheiro", icon: "piggy", tone: "pink", auto: "save", hint: "pelas caixinhas" },
  { key: "journal", name: "Escrever no diário", icon: "note", tone: "violet", auto: "journal", hint: "pelas notas" },
  { key: "tasks", name: "Concluir 3 tarefas", icon: "task-check", tone: "green", auto: "tasks", target: 3, hint: "pelas tarefas" },
];

// ── datas (sempre "YYYY-MM-DD", sem fuso) ──────────────────────
export function isIsoDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}
function toDate(iso) {
  return new Date(`${iso}T12:00:00Z`);
}
export function addDays(iso, days) {
  const date = toDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function weekdayOf(iso) {
  return toDate(iso).getUTCDay();
}
export function weekStartOf(iso) {
  return addDays(iso, -((weekdayOf(iso) + 6) % 7));
}
function daysBetween(a, b) {
  return Math.round((toDate(b) - toDate(a)) / 86400000);
}

function arr(value) {
  return Array.isArray(value) ? value : [];
}
function clean(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}
function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= min ? Math.min(max, n) : fallback;
}
export function plainText(value) {
  return String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

// ── normalização ───────────────────────────────────────────────
export function normalizeSchedule(raw) {
  const type = ["daily", "days", "weekly"].includes(raw?.type) ? raw.type : "daily";
  const days = [...new Set(arr(raw?.days).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
  if (type === "days" && (!days.length || days.length === 7)) return { type: "daily", days: [], times: 0 };
  if (type === "weekly") return { type, days: [], times: clampInt(raw?.times, 1, 6, 3) };
  return { type, days: type === "days" ? days : [], times: 0 };
}

export function normalizeHabit(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = clean(raw.id, 80);
  const name = clean(raw.name, 40);
  if (!id || !name) return null;
  const auto = HABIT_AUTO_KINDS.includes(raw.auto) ? raw.auto : "";
  const kind = auto ? "auto" : raw.kind === "count" ? "count" : "check";
  let target = 1;
  if (kind === "count") target = clampInt(raw.target, 2, HABIT_COUNT_MAX, 8);
  else if (auto === "tasks") target = clampInt(raw.target, 1, 20, 3);
  else if (auto === "save") target = Math.max(0, Math.round((Number(raw.target) || 0) * 100) / 100);
  const log = {};
  if (!auto && raw.log && typeof raw.log === "object" && !Array.isArray(raw.log)) {
    const keys = Object.keys(raw.log).filter(isIsoDay).sort().slice(-400);
    for (const key of keys) {
      const value = clampInt(raw.log[key], 1, kind === "count" ? HABIT_COUNT_MAX : 1, 0);
      if (value) log[key] = value;
    }
  }
  const skips = {};
  if (!auto && raw.skips && typeof raw.skips === "object" && !Array.isArray(raw.skips)) {
    for (const key of Object.keys(raw.skips).filter(isIsoDay).sort().slice(-400)) if (raw.skips[key]) skips[key] = 1;
  }
  const reminders = auto === "nospend" ? [] : normalizeReminders(raw);
  const firstLog = Object.keys(log)[0] || "";
  return {
    id,
    name,
    icon: HABIT_ICONS.includes(raw.icon) ? raw.icon : "check-circle",
    tone: HABIT_TONES.includes(raw.tone) ? raw.tone : "violet",
    kind,
    target,
    unit: kind === "count" ? clean(raw.unit, 16) || "vezes" : "",
    step: kind === "count" ? Math.min(clampInt(raw.step, 1, HABIT_COUNT_MAX, 1), target) : 1,
    auto,
    categoryId: auto === "nospend" ? clean(raw.categoryId, 60) || "alimentacao" : "",
    schedule: normalizeSchedule(raw.schedule),
    reminder: reminders[0] || "",
    reminders,
    log,
    skips,
    createdAt: isIsoDay(raw.createdAt) ? raw.createdAt : firstLog,
    paused: Boolean(raw.paused),
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 0,
    preset: clean(raw.preset, 20),
    updatedAt: clean(raw.updatedAt, 40),
  };
}

// Lembretes: lista "reminders" (até 3, em ordem) e o "reminder" antigo.
// Se "reminder" mudou e não está na lista (ex.: o Pulsinho trocou o
// horário), ele substitui o primeiro.
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export function normalizeReminders(raw) {
  let list = arr(raw?.reminders).map(String).filter((t) => TIME_RE.test(t));
  const single = String(raw?.reminder || "");
  if (TIME_RE.test(single) && !list.includes(single)) list = [single, ...list.slice(1)];
  return [...new Set(list)].sort().slice(0, HABIT_REMINDER_LIMIT);
}

export function normalizeHabits(list) {
  return arr(list).map(normalizeHabit).filter(Boolean)
    .sort((a, b) => a.order - b.order || String(a.createdAt).localeCompare(String(b.createdAt)));
}

// ── índice dos dados que os automáticos leem ───────────────────
// Montado uma vez por tela (lançamentos podem ser milhares).
export function habitIndex(data = {}) {
  const spend = new Map(); // "data|categoria" → { count, total }
  for (const f of arr(data.finances)) {
    if (!f || f.type !== "despesa" || !isIsoDay(f.date) || (f.workspaceId || "personal") !== "personal") continue;
    const key = `${f.date}|${f.category || "outros"}`;
    const cur = spend.get(key) || { count: 0, total: 0 };
    cur.count += 1;
    cur.total += Number(f.amount) || 0;
    spend.set(key, cur);
  }
  const deposits = new Map();
  for (const goal of arr(data.savingsGoals)) {
    for (const dep of arr(goal?.deposits)) {
      if (!dep || !isIsoDay(dep.d)) continue;
      deposits.set(dep.d, (deposits.get(dep.d) || 0) + (Number(dep.a) || 0));
    }
  }
  const notes = new Map();
  for (const note of arr(data.notes)) {
    const day = String(note?.createdAt || "").slice(0, 10);
    if (!note || note.draft || !isIsoDay(day)) continue;
    notes.set(day, (notes.get(day) || 0) + 1);
  }
  const tasks = new Map();
  for (const task of arr(data.tasks)) {
    const day = String(task?.completedAt || "").slice(0, 10);
    if (!task || task.status !== "Concluida" || !isIsoDay(day)) continue;
    tasks.set(day, (tasks.get(day) || 0) + 1);
  }
  return { isHabitIndex: true, spend, deposits, notes, tasks };
}
function ix(value) {
  return value && value.isHabitIndex ? value : habitIndex(value || {});
}

// Valor e "feito" de um dia.
export function habitDayValue(habit, iso, index) {
  const x = ix(index);
  if (habit.auto === "nospend") {
    const s = x.spend.get(`${iso}|${habit.categoryId}`) || { count: 0, total: 0 };
    return { value: s.count, done: s.count === 0, spent: s.total };
  }
  if (habit.auto === "save") {
    const value = Math.round((x.deposits.get(iso) || 0) * 100) / 100;
    return { value, done: value > 0 && value >= (habit.target || 0) };
  }
  if (habit.auto === "journal") {
    const value = x.notes.get(iso) || 0;
    return { value, done: value > 0 };
  }
  if (habit.auto === "tasks") {
    const value = x.tasks.get(iso) || 0;
    return { value, done: value >= habit.target };
  }
  const value = Number(habit.log?.[iso]) || 0;
  return { value, done: value >= (habit.kind === "count" ? habit.target : 1) };
}

export function isScheduledOn(habit, iso) {
  return habit.schedule.type !== "days" || habit.schedule.days.includes(weekdayOf(iso));
}

// Estado de um dia na bolinha da semana / no calendário:
// future | before | off | extra | done | sofar | skip | open | rest | missed
export function habitDayState(habit, iso, today, index) {
  if (iso > today) return "future";
  if (habit.createdAt && iso < habit.createdAt) return "before";
  const { done } = habitDayValue(habit, iso, index);
  if (!isScheduledOn(habit, iso)) return done && !habit.auto ? "extra" : "off";
  if (done) return iso === today && habit.auto === "nospend" ? "sofar" : "done";
  // Dia pulado de propósito: não é falta e não quebra a sequência.
  if (!habit.auto && habit.skips?.[iso]) return "skip";
  // "Sem gastar com…": um gasto na categoria já decide o dia, mesmo hoje.
  if (habit.auto === "nospend") return "missed";
  if (iso === today) return "open";
  if (habit.schedule.type === "weekly") return "rest";
  return "missed";
}
const isDone = (st) => st === "done" || st === "sofar" || st === "extra";

export function habitWeekCount(habit, weekStart, until, index) {
  let n = 0;
  for (let i = 0; i < 7; i += 1) {
    const iso = addDays(weekStart, i);
    if (iso > until) break;
    if (isDone(habitDayState(habit, iso, until, index))) n += 1;
  }
  return n;
}

// Dias feitos num intervalo (mesmo critério das bolinhas). Sem início,
// conta desde a criação do hábito (no máximo 400 dias para trás).
export function habitDoneDays(habit, from, until, index) {
  const x = ix(index);
  let iso = from || habit.createdAt || addDays(until, -399);
  if (daysBetween(iso, until) > 399) iso = addDays(until, -399);
  let n = 0;
  for (; iso <= until; iso = addDays(iso, 1)) {
    if (isDone(habitDayState(habit, iso, until, x))) n += 1;
  }
  return n;
}

export function habitWeek(habit, today, index) {
  const start = weekStartOf(today);
  return WEEK_ORDER.map((_, i) => {
    const iso = addDays(start, i);
    return { iso, state: habitDayState(habit, iso, today, index), today: iso === today };
  });
}

// Sequência atual: dias seguidos feitos (folgas não quebram; hoje ainda
// em aberto também não). Hábitos "X por semana" contam semanas.
export function habitStreak(habit, today, index) {
  const x = ix(index);
  if (habit.schedule.type === "weekly") {
    let start = weekStartOf(today);
    let count = habitWeekCount(habit, start, today, x) >= habit.schedule.times ? 1 : 0;
    for (let i = 0; i < 60; i += 1) {
      start = addDays(start, -7);
      const end = addDays(start, 6);
      if (habit.createdAt && end < habit.createdAt) break;
      if (habitWeekCount(habit, start, end, x) >= habit.schedule.times) count += 1;
      else break;
    }
    return { count, unit: "semana" };
  }
  let count = 0;
  let iso = today;
  for (let i = 0; i < 400; i += 1, iso = addDays(iso, -1)) {
    const st = habitDayState(habit, iso, today, x);
    if (st === "before") break;
    if (st === "off" || st === "open" || st === "skip") continue;
    if (st === "extra") continue;
    if (isDone(st)) { count += 1; continue; }
    break;
  }
  return { count, unit: "dia" };
}

export function habitBestStreak(habit, today, index) {
  const x = ix(index);
  if (habit.schedule.type === "weekly") {
    const current = habitStreak(habit, today, x).count;
    let best = current;
    let run = 0;
    let start = weekStartOf(habit.createdAt && daysBetween(habit.createdAt, today) < 400 ? habit.createdAt : addDays(today, -399));
    for (; start <= today; start = addDays(start, 7)) {
      const end = addDays(start, 6) > today ? today : addDays(start, 6);
      if (habitWeekCount(habit, start, end, x) >= habit.schedule.times) best = Math.max(best, ++run);
      else if (end < today) run = 0;
    }
    return best;
  }
  let best = 0;
  let run = 0;
  let iso = habit.createdAt && daysBetween(habit.createdAt, today) < 400 ? habit.createdAt : addDays(today, -399);
  for (; iso <= today; iso = addDays(iso, 1)) {
    const st = habitDayState(habit, iso, today, x);
    if (isDone(st) && st !== "extra") best = Math.max(best, ++run);
    else if (st === "missed") run = 0;
  }
  return best;
}

// % dos dias combinados que foram feitos (últimos 30 dias).
export function habitRate(habit, today, index, days = 30) {
  const x = ix(index);
  let planned = 0;
  let done = 0;
  if (habit.schedule.type === "weekly") {
    for (let w = 0; w < Math.ceil(days / 7); w += 1) {
      const start = addDays(weekStartOf(today), -7 * w);
      const end = addDays(start, 6) > today ? today : addDays(start, 6);
      if (habit.createdAt && end < habit.createdAt) break;
      const count = habitWeekCount(habit, start, end, x);
      if (end === today && count < habit.schedule.times && w === 0) continue; // semana em andamento
      planned += habit.schedule.times;
      done += Math.min(count, habit.schedule.times);
    }
  } else {
    for (let i = 0; i < days; i += 1) {
      const st = habitDayState(habit, addDays(today, -i), today, x);
      if (st === "before") break;
      if (st === "off" || st === "open" || st === "extra" || st === "future" || st === "skip") continue;
      planned += 1;
      if (isDone(st)) done += 1;
    }
  }
  return planned ? Math.round((done / planned) * 100) : null;
}

// Hoje: quais hábitos valem para hoje e quantos já foram.
export function habitsToday(habits, today, index) {
  const x = ix(index);
  const items = arr(habits).filter((h) => !h.paused).map((habit) => {
    const state = habitDayState(habit, today, today, x);
    const weekDone = habit.schedule.type === "weekly" ? habitWeekCount(habit, weekStartOf(today), today, x) : 0;
    const done = isDone(state);
    const due = state !== "off" && state !== "before" && state !== "skip"
      && (habit.schedule.type !== "weekly" || done || weekDone < habit.schedule.times);
    return { habit, state, done, due, value: habitDayValue(habit, today, x).value, weekDone };
  });
  const due = items.filter((i) => i.due);
  return { items, due: due.length, done: due.filter((i) => i.done).length, missing: due.filter((i) => !i.done).map((i) => i.habit) };
}

// Comparação com a semana passada até o mesmo dia (para o topo da aba).
export function habitsWeekCompare(habits, today, index) {
  const x = ix(index);
  const rate = (start, end) => {
    let planned = 0;
    let done = 0;
    for (const habit of arr(habits).filter((h) => !h.paused && h.schedule.type !== "weekly")) {
      for (let iso = start; iso <= end; iso = addDays(iso, 1)) {
        const st = habitDayState(habit, iso, end, x);
        if (st === "before" || st === "off" || st === "open" || st === "extra" || st === "skip") continue;
        planned += 1;
        if (isDone(st)) done += 1;
      }
    }
    return planned ? done / planned : null;
  };
  const start = weekStartOf(today);
  const yesterday = addDays(today, -1);
  if (yesterday < start) return { now: null, prev: null };
  return { now: rate(start, yesterday), prev: rate(addDays(start, -7), addDays(yesterday, -7)) };
}

// Resumo de uma semana fechada (domingo): feito x combinado por hábito.
export function habitsWeekReport(habits, weekStart, index) {
  const x = ix(index);
  const end = addDays(weekStart, 6);
  return arr(habits).filter((h) => !h.paused && (!h.createdAt || h.createdAt <= end)).map((habit) => {
    let planned = 0;
    let done = 0;
    for (let i = 0; i < 7; i += 1) {
      const iso = addDays(weekStart, i);
      const st = habitDayState(habit, iso, end, x);
      if (st === "before") continue;
      if (habit.schedule.type !== "weekly" && st !== "off" && st !== "extra" && st !== "skip") planned += 1;
      if (isDone(st)) done += 1;
    }
    if (habit.schedule.type === "weekly") planned = habit.schedule.times;
    return { habit, done: Math.min(done, planned || done), planned };
  }).filter((row) => row.planned > 0);
}

// "Sem gastar com…": dias sem gasto na semana e quanto isso significa
// perto da média das 8 semanas anteriores.
export function habitNoSpendWeek(habit, today, index) {
  const x = ix(index);
  if (habit.auto !== "nospend") return null;
  const start = weekStartOf(today);
  let baseTotal = 0;
  for (let i = 1; i <= 56; i += 1) baseTotal += x.spend.get(`${addDays(start, -i)}|${habit.categoryId}`)?.total || 0;
  let days = 0;
  let spent = 0;
  let elapsed = 0;
  for (let iso = start; iso <= today; iso = addDays(iso, 1)) {
    elapsed += 1;
    const s = x.spend.get(`${iso}|${habit.categoryId}`);
    spent += s?.total || 0;
    if (!s?.count) days += 1;
  }
  const saved = Math.round((baseTotal / 56) * elapsed - spent);
  return { days, elapsed, saved: baseTotal > 0 ? saved : 0 };
}

// Marcar/desmarcar/somar num dia. Devolve o log novo (sem mudar o hábito).
export function applyHabitCheck(habit, { date, delta, value } = {}) {
  const log = { ...(habit.log || {}) };
  const current = Number(log[date]) || 0;
  let next;
  if (habit.kind === "count") next = value !== undefined ? Number(value) : current + (delta === undefined ? (Number(habit.step) || 1) : Number(delta));
  else next = value !== undefined ? (Number(value) > 0 ? 1 : 0) : delta !== undefined ? (Number(delta) > 0 ? 1 : 0) : (current ? 0 : 1);
  next = Math.max(0, Math.min(habit.kind === "count" ? HABIT_COUNT_MAX : 1, Math.round(Number(next) || 0)));
  if (next) log[date] = next;
  else delete log[date];
  return log;
}

// Pular / voltar a valer um dia. Devolve o mapa novo de dias pulados.
export function applyHabitSkip(habit, { date, skip = true } = {}) {
  const skips = { ...(habit.skips || {}) };
  if (skip) skips[date] = 1;
  else delete skips[date];
  return skips;
}

// ── textos ──────────────────────────────────────────────────────
export function habitScheduleLabel(habit) {
  const s = habit.schedule;
  if (s.type === "weekly") return `${s.times}x por semana`;
  if (s.type !== "days") return "todo dia";
  const key = s.days.join(",");
  if (key === "1,2,3,4,5") return "dias úteis";
  if (key === "0,6") return "fim de semana";
  return WEEK_ORDER.filter((d) => s.days.includes(d)).map((d) => WEEKDAY_SHORT[d]).join(" · ");
}

export function habitEmoji(habit) {
  return HABIT_EMOJI[habit?.icon] || "✅";
}

export function habitPreset(key) {
  return HABIT_PRESETS.find((p) => p.key === key) || HABIT_AUTO_PRESETS.find((p) => p.key === key) || null;
}

// Hábito com o mesmo nome (para não criar dois iguais).
export function habitTwin(habits, name, exceptId = "") {
  const key = plainText(name);
  return arr(habits).find((h) => h.id !== exceptId && plainText(h.name) === key) || null;
}

// ── check-in por mensagem curta (WhatsApp, sem IA) ─────────────
const NUMBER_WORDS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
const NAME_STOP = new Set("de da do das dos a o e em no na para pra por com sem min minutos minuto antes depois hora horas tomar beber fazer ir ter dia todo 10 15 20 30".split(" "));
const BLOCK_RE = /\b(muda|mudar|mude|troca|trocar|troque|altera|alterar|edita|editar|define|definir|coloca|colocar|icone|cor|meta|r|reais|real|conto|contos|pila|gastei|paguei|comprei|recebi|custou|lembra|lembrete|lembrar|amanha|tarefa|lista|nota|anota|quanto|quantos|como|qual|quando|vou|preciso|tenho|nao|desmarca|desmarcar|desfaz|desfazer|apaga|apagar|cria|criar|novo|nova)\b/;

function habitWords(habit) {
  // Sem modelo pronto, o ícone diz a intenção (📖 → "li", 💧 → "bebi").
  const preset = HABIT_PRESETS.find((p) => p.key === habit.preset)
    || (habit.icon !== "check-circle" ? HABIT_PRESETS.find((p) => p.icon === habit.icon) : null);
  const nameWords = plainText(habit.name).split(" ").filter((w) => w.length >= 3 && !NAME_STOP.has(w));
  return { strong: [...new Set([...(preset?.words || []), ...nameWords])], weak: preset?.weak || [] };
}

// Quantidade dita na mensagem, já na unidade do hábito ("500ml" num
// hábito em ml → 500; "2 copos" num hábito em ml → 500; "1,5 litro" num
// hábito de copos → 6; "meia hora" num hábito em minutos → 30). Sem número,
// vale o passo do hábito. null se não fizer sentido.
const ML_PER_CUP = 250;
function amountFor(habit, t) {
  const unit = plainText(habit.unit);
  const isCups = /copo/.test(unit);
  const isMl = unit === "ml" || /mililitro/.test(unit);
  const isLiters = /^(l|litro|litros)$/.test(unit);
  const isMinutes = /^(min|minuto|minutos)$/.test(unit);
  const isHours = /^(h|hora|horas)$/.test(unit);
  const toUnit = (ml) => (isMl ? ml : isCups ? Math.max(1, Math.round(ml / ML_PER_CUP)) : isLiters ? Math.max(1, Math.round(ml / 1000)) : null);
  const volume = t.match(/\b(\d{1,5})(?: (\d))?\s*(ml|l|litro|litros)\b/);
  if (volume && (isMl || isCups || isLiters)) {
    const n = Number(volume[2] ? `${volume[1]}.${volume[2]}` : volume[1]);
    return toUnit(volume[3] === "ml" ? n : n * 1000);
  }
  if (/\b(meio|meia) litro\b/.test(t) && (isMl || isCups)) return toUnit(500);
  if (/\blitro\b/.test(t) && !/\d/.test(t) && (isMl || isCups || isLiters)) return toUnit(1000);
  if (isMl) {
    const cups = t.match(/\b(\d{1,2})\s*cop(o|os)\b/);
    if (cups) return Number(cups[1]) * ML_PER_CUP;
    const word = t.split(" ").find((w) => NUMBER_WORDS[w]);
    if (word && /\bcop(o|os)\b/.test(t)) return NUMBER_WORDS[word] * ML_PER_CUP;
    if (/\bcopo\b/.test(t)) return ML_PER_CUP;
  }
  if (isMinutes) {
    if (/\bmeia hora\b/.test(t)) return 30;
    const hours = t.match(/\b(\d{1,2})\s*(h|hora|horas)\b/);
    if (hours) return Number(hours[1]) * 60;
    if (/\buma hora\b/.test(t)) return 60;
  }
  if (isHours) {
    const minutes = t.match(/\b(\d{1,3})\s*(min|minuto|minutos)\b/);
    if (minutes) return Math.max(1, Math.round(Number(minutes[1]) / 60));
  }
  const km = t.match(/\b(\d{1,3})(?: (\d))?\s*km\b/);
  if (km) return Math.max(1, Math.round(Number(km[2] ? `${km[1]}.${km[2]}` : km[1])));
  const num = t.match(/\b(\d{1,6})\b/);
  if (num) return Number(num[1]);
  const word = t.split(" ").find((w) => NUMBER_WORDS[w]);
  if (word) return NUMBER_WORDS[word];
  return Math.max(1, Number(habit.step) || 1);
}

function scoreHabits(t, tokens, habits) {
  return arr(habits).filter((h) => h && !h.auto && !h.paused).map((habit) => {
    const { strong, weak } = habitWords(habit);
    let score = 0;
    if (t.includes(plainText(habit.name))) score = 3;
    for (const token of tokens) {
      if (strong.includes(token)) score = Math.max(score, 2);
      else if (token.length >= 5 && strong.some((w) => w.length >= 5 && w.slice(0, 5) === token.slice(0, 5))) score = Math.max(score, 1);
      else if (tokens.length <= 3 && weak.includes(token)) score = Math.max(score, 1);
    }
    // "bebi 500ml", "tomei 1 litro": volume conta para o hábito de água.
    if (!score && habit.kind === "count" && /copo|^ml$|litro/.test(plainText(habit.unit))
      && (/\b\d{1,5}( \d)?\s*(ml|l)\b/.test(t) || /\b(copo|copos|litro|litros)\b/.test(t))) score = 1;
    return { habit, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}

export function matchHabitCheckin(text, habits) {
  const raw = String(text || "").trim();
  // "1,5 litro" e "2.5 km" são quantidade; "12,50" sozinho parece dinheiro.
  const decimalOk = /\d+[.,]\d+\s*(l|litro|litros|km)\b/i.test(raw);
  const t = plainText(raw);
  if (!t || raw.endsWith("?") || (/\d+[.,]\d/.test(raw) && !decimalOk)) return null;
  const tokens = t.split(" ");
  if (tokens.length > 8 || BLOCK_RE.test(t)) return null;
  const scored = scoreHabits(t, tokens, habits);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return null;
  const habit = scored[0].habit;
  let amount = 1;
  if (habit.kind === "count") {
    amount = amountFor(habit, t);
    if (!(amount >= 1 && amount <= HABIT_COUNT_MAX)) return null;
  }
  // "fiz academia ontem" marca ontem (até anteontem; mais que isso, só no app).
  const offset = /\banteontem\b/.test(t) ? -2 : /\bontem\b/.test(t) ? -1 : 0;
  return { habit, amount, offset };
}

// "pula a academia hoje", "hoje é folga da corrida", "pular leitura ontem"
// → { habit, offset }. null se não for um pedido de pular.
const SKIP_RE = /\b(pula|pular|pulo|pulei|pule|folga|dispensa|dispensar)\b/;
export function matchHabitSkip(text, habits) {
  const raw = String(text || "").trim();
  const t = plainText(raw);
  if (!t || raw.endsWith("?") || !SKIP_RE.test(t)) return null;
  const rest = t.replace(SKIP_RE, " ").replace(/\b(hoje|ontem|anteontem|o|a|os|as|de|da|do|e|dia|na|no|vou|eu|com|pra|para)\b/g, " ").replace(/\s+/g, " ").trim();
  if (!rest || rest.split(" ").length > 5) return null;
  const scored = scoreHabits(rest, rest.split(" "), habits);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return null;
  const offset = /\banteontem\b/.test(t) ? -2 : /\bontem\b/.test(t) ? -1 : 0;
  return { habit: scored[0].habit, offset };
}
