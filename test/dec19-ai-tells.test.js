"use strict";

// Lista "o que entrega site feito por IA": sem travessão nos textos que a
// pessoa lê, sem texto genérico nem gradiente roxo na entrada, favicon em
// todas as páginas.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { withoutDashes } = require("../api/_lib/plainDash");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

// Textos de um arquivo JS: cada string ('…', "…") e cada pedaço de template
// (`…` entre as ${}), com as aspas. Leitor próprio (sem dependência):
// pula comentários e expressões regulares.
const REGEX_AFTER_WORD = new Set(["return", "typeof", "case", "do", "else", "in", "of", "void", "delete", "throw", "new", "instanceof", "yield", "await"]);
function jsStrings(src) {
  const out = [];
  const braces = []; // pilha: "t" = chave que fecha um ${ de template
  let i = 0;
  let prev = ""; // último caractere significativo (ou palavra) fora de texto
  const readTemplate = () => {
    // i está logo depois de ` ou de } que fecha ${
    const start = i - 1;
    while (i < src.length) {
      const c = src[i];
      if (c === "\\") { i += 2; continue; }
      if (c === "`") { i += 1; out.push(src.slice(start, i)); prev = "a"; return; }
      if (c === "$" && src[i + 1] === "{") { out.push(src.slice(start, i)); i += 2; braces.push("t"); prev = "{"; return; }
      i += 1;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { const n = src.indexOf("\n", i); i = n < 0 ? src.length : n; continue; }
    if (c === "/" && src[i + 1] === "*") { const n = src.indexOf("*/", i + 2); i = n < 0 ? src.length : n + 2; continue; }
    if (/\s/.test(c)) { i += 1; continue; }
    if (c === "'" || c === '"') {
      const start = i; i += 1;
      while (i < src.length && src[i] !== c && src[i] !== "\n") i += src[i] === "\\" ? 2 : 1;
      i += 1; out.push(src.slice(start, i)); prev = "a"; continue;
    }
    if (c === "`") { i += 1; readTemplate(); continue; }
    if (c === "{") { braces.push("b"); prev = "{"; i += 1; continue; }
    if (c === "}") { const kind = braces.pop(); i += 1; if (kind === "t") readTemplate(); else prev = "}"; continue; }
    if (c === "/") {
      const regex = !prev || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || REGEX_AFTER_WORD.has(prev);
      if (regex) {
        i += 1; let inClass = false;
        while (i < src.length && src[i] !== "\n") {
          const r = src[i];
          if (r === "\\") { i += 2; continue; }
          if (r === "[") inClass = true; else if (r === "]") inClass = false; else if (r === "/" && !inClass) break;
          i += 1;
        }
        i += 1; while (/[a-z]/i.test(src[i] || "")) i += 1;
        prev = "a"; continue;
      }
      prev = "/"; i += 1; continue;
    }
    if (/[\w$]/.test(c)) { let j = i; while (j < src.length && /[\w$]/.test(src[j])) j += 1; const word = src.slice(i, j); prev = REGEX_AFTER_WORD.has(word) ? word : "a"; i = j; continue; }
    if (c === ")" || c === "]") { prev = "a"; i += 1; continue; }
    prev = c; i += 1;
  }
  return out;
}

// Tira comentários HTML <!-- … --> sem expressão regular (corta pelo índice).
function withoutHtmlComments(html) {
  let out = "";
  let at = 0;
  for (;;) {
    const open = html.indexOf("<!--", at);
    if (open < 0) return out + html.slice(at);
    out += html.slice(at, open);
    const close = html.indexOf("-->", open + 4);
    if (close < 0) return out;
    at = close + 3;
  }
}

function listJs(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return listJs(rel);
    return entry.name.endsWith(".js") ? [rel] : [];
  });
}

test("nenhum texto do app, do servidor ou da IA usa travessão", () => {
  const offenders = [];
  for (const file of [...listJs("src"), ...listJs("api")]) {
    const src = read(file);
    for (const raw of jsStrings(src)) {
      if (!raw.includes("—")) continue;
      // "—" sozinho é marcador de "sem valor" em tabela, não pontuação.
      if (/^["'`]?—["'`]?$/.test(raw) || /">—<\/span>/.test(raw)) continue;
      // A própria regra para a IA cita o caractere que ela não deve usar.
      if (raw.replace(/Nunca use travessão \(—\)/, "").indexOf("—") < 0) continue;
      offenders.push(`${file}: ${raw.slice(0, 80)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("páginas públicas sem travessão no texto visível nem no título", () => {
  for (const file of ["src/login.html", "src/forgot-password.html", "src/privacy.html", "src/index.html", "src/llms.txt", "src/manifest.json"]) {
    const visible = withoutHtmlComments(read(file)).replace(/\/\*[\s\S]*?\*\//g, "").replace(/id="bdDateText">—</, "");
    assert.ok(!visible.includes("—"), `${file} ainda tem travessão`);
  }
  assert.match(read("src/login.html"), /<title>Entrar · PulseNote<\/title>/);
});

test("respostas da IA e mensagens do WhatsApp saem sem travessão, sem mexer em conteúdo colado", () => {
  assert.equal(withoutDashes("Fiz isso — e mais aquilo."), "Fiz isso, e mais aquilo.");
  assert.equal(withoutDashes("— leite\n— pão"), "• leite\n• pão");
  assert.equal(withoutDashes("Pronto —"), "Pronto");
  assert.equal(withoutDashes("senha do wifi: casa—2024"), "senha do wifi: casa—2024");
  assert.equal(withoutDashes("de 10–20 reais"), "de 10–20 reais");
  assert.match(read("api/_lib/pulsinhoBrain.js"), /Nunca use travessão/);
  assert.match(read("api/_lib/pulsinhoBrain.js"), /const reply = withoutDashes\(/);
  assert.match(read("api/whatsapp-webhook.js"), /let text = withoutDashes\(/);
  assert.match(read("api/send-reminders.js"), /text: withoutDashes\(bodyText\)/);
});

test("entrada com exemplo real do produto, sem frase genérica e sem gradiente roxo", () => {
  const html = read("src/login.html");
  assert.ok(!/Sua vida, organizada/.test(html));
  assert.ok(!/bda-wave/.test(html), "a onda em degradê saiu");
  assert.match(html, /class="bda-demo"/);
  assert.match(html, /almoço 32 no débito/);
  const css = read("src/auth-boards.css");
  assert.ok(!/gradient/.test(css), "nada de degradê na tela de entrada");
  assert.ok(!/bd-bg-glow/.test(css), "fundo liso, sem brilho roxo");
  for (const file of ["src/boards.css", "src/refine.css", "src/console.css", "src/console-vitrine.css"]) {
    assert.ok(!/linear-gradient\(135deg, ?#(?:5b4ff5|6a5cff), ?#4d40f9\)/.test(read(file)), `${file}: botão principal é cor sólida`);
  }
});

test("todas as páginas têm favicon completo", () => {
  for (const file of ["src/index.html", "src/login.html", "src/forgot-password.html", "src/privacy.html", "src/console.html"]) {
    const html = read(file);
    assert.match(html, /rel="icon"[^>]+favicon-32\.png/, file);
    assert.match(html, /rel="icon"[^>]+favicon-16\.png/, file);
    assert.match(html, /rel="apple-touch-icon"/, file);
  }
});
