// E2E da auditoria de 07/12 (Node + Playwright), no modo ?designPreview=1
// (dados de exemplo, nada real é alterado). Cobre:
//   • varredura de larguras 320 → 1920 px: sem rolagem lateral em nenhuma
//     tela, todo botão visível com nome acessível, nenhum erro de página;
//   • Notas no celular: "Nova nota" não cobre os chips de pastas;
//   • exclusão com confirmação (Esc mantém, Tab fica na janela, Excluir apaga);
//   • comprovante: seletor no toque, carregando → sucesso, erro → Tentar de novo;
//   • validação visível (Planner e lançamento);
//   • Configurações: destaque acompanha a rolagem;
//   • parser financeiro com frases naturais.
//
// Uso (na raiz do projeto):
//   (cd qa && npm i --no-save firebase@10.12.2)   # Firebase servido localmente
//   python3 -m http.server 8077 &
//   node qa/e2e_audit.js
// FIREBASE_DIR aponta outra pasta com node_modules/firebase, se preciso.
const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

const URL = process.env.PN_URL || "http://127.0.0.1:8077/src/index.html?designPreview=1";
const FB = process.env.FIREBASE_DIR
  ? path.join(process.env.FIREBASE_DIR, "node_modules/firebase")
  : path.join(__dirname, "node_modules/firebase");
const WIDTHS = [320, 375, 390, 430, 768, 1024, 1366, 1440, 1920];
const VIEWS = ["dashboard", "planner", "notes", "finances", "settings"];

let failures = 0;
function check(name, ok, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
}

async function openApp(browser, width, height = 900) {
  const phone = width <= 430;
  const context = await browser.newContext(phone
    ? { ...devices["iPhone 13"], viewport: { width, height: 844 }, deviceScaleFactor: 1 }
    : { viewport: { width, height } });
  const page = await context.newPage();
  page.errs = [];
  page.on("pageerror", (error) => page.errs.push(String(error)));
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.includes("gstatic.com/firebasejs")) {
      const file = path.join(FB, url.split("/").pop().split("?")[0]);
      return route.fulfill({ status: 200, body: fs.existsSync(file) ? fs.readFileSync(file) : "export {}", headers: { "content-type": "application/javascript" } });
    }
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) return route.continue();
    return route.abort();
  });
  await page.goto(URL);
  await page.waitForFunction(() => !document.getElementById("appLoadingOverlay"), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.querySelector("#pwaInstallBanner")?.remove());
  return { context, page };
}

// Botões visíveis sem nome acessível (texto, aria-label, aria-labelledby, title).
const UNNAMED_BUTTONS = () => [...document.querySelectorAll("button, [role=button]")]
  .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden")
  .filter((el) => {
    const labelledby = el.getAttribute("aria-labelledby");
    const name = el.getAttribute("aria-label") || (labelledby && labelledby.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ")) || el.innerText || el.getAttribute("title") || "";
    return !name.trim();
  })
  .map((el) => el.outerHTML.slice(0, 90));

async function sweep(browser) {
  console.log("\n=== Varredura de larguras ===");
  for (const width of WIDTHS) {
    const { context, page } = await openApp(browser, width);
    const problems = [];
    for (const view of VIEWS) {
      await page.evaluate((v) => setView(v), view);
      await page.waitForTimeout(450);
      const result = await page.evaluate(() => ({
        overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      }));
      if (result.overflow > 1) problems.push(`${view}: rolagem lateral de ${result.overflow}px`);
      const unnamed = await page.evaluate(UNNAMED_BUTTONS);
      if (unnamed.length) problems.push(`${view}: botões sem nome ${JSON.stringify(unnamed.slice(0, 3))}`);
    }
    if (width <= 430) {
      await page.evaluate(() => setView("notes"));
      await page.waitForTimeout(400);
      const gap = await page.evaluate(() => {
        const button = document.querySelector("#notesNewNote")?.getBoundingClientRect();
        const row = document.querySelector(".bn-chips-row")?.getBoundingClientRect();
        return button && row ? Math.round(button.left - row.right) : null;
      });
      if (gap === null || gap < 0) problems.push(`notas: Nova nota sobre os chips (folga ${gap}px)`);
    }
    if (page.errs.length) problems.push(`erros: ${page.errs.slice(0, 2).join(" | ")}`);
    check(`${width}px: telas sem rolagem lateral, botões nomeados, sem erros`, problems.length === 0, problems.join("; "));
    await context.close();
  }
}

async function flows(browser, width) {
  const label = width <= 430 ? "celular" : "computador";
  console.log(`\n=== Fluxos — ${label} (${width}px) ===`);
  const { context, page } = await openApp(browser, width);
  const ev = (fn, arg) => page.evaluate(fn, arg);

  // Exclusão com confirmação
  await ev(() => setView("planner"));
  await page.waitForTimeout(500);
  const count = () => ev(() => document.querySelectorAll(".pt-body").length);
  const before = await count();
  await ev(() => document.querySelector(".pt-body")?.click());
  await page.waitForTimeout(450);
  await ev(() => document.querySelector("[data-ts-delete]")?.click());
  await page.waitForTimeout(250);
  const dialog = await ev(() => {
    const d = document.querySelector("#pnConfirm [role=alertdialog]");
    return d && { title: d.querySelector("h2")?.textContent || "", focus: document.activeElement?.dataset.answer };
  });
  check("excluir tarefa abre a confirmação com foco em Cancelar", dialog && /^Excluir a tarefa/.test(dialog.title) && dialog.focus === "0", dialog);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  check("Esc cancela e mantém a tarefa", (await count()) === before);
  await ev(() => document.querySelector("[data-ts-delete]")?.click());
  await page.waitForTimeout(250);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  check("Tab não sai da janela", await ev(() => Boolean(document.activeElement?.closest("#pnConfirm"))));
  await ev(() => document.querySelector('#pnConfirm [data-answer="1"]')?.click());
  await page.waitForTimeout(500);
  check("Excluir apaga a tarefa", (await count()) === before - 1, `${before} → ${await count()}`);

  // Validação visível
  await ev(() => openPlannerQuickAdd("task"));
  await page.waitForTimeout(400);
  await ev(() => document.querySelector("#plannerQuickAddForm [type=submit]").click());
  await page.waitForTimeout(250);
  const plannerError = await ev(() => {
    const field = document.querySelector("#pqaTitle");
    return { invalid: field.getAttribute("aria-invalid"), message: document.getElementById(field.dataset.pnErrorId || "")?.textContent, focus: document.activeElement === field };
  });
  check("Planner: título vazio mostra mensagem, aria-invalid e foco", plannerError.invalid === "true" && Boolean(plannerError.message) && plannerError.focus, plannerError);
  await page.fill("#pqaTitle", "Teste e2e");
  check("mensagem some ao corrigir", await ev(() => !document.querySelector("#pqaTitle").hasAttribute("aria-invalid")));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  await ev(() => setView("finances"));
  await page.waitForTimeout(600);
  await ev(() => { document.querySelector("#expenseAmount").value = "0"; document.querySelector("#expenseForm").requestSubmit(); });
  await page.waitForTimeout(250);
  check("lançamento com valor 0 é barrado com mensagem", await ev(() => document.querySelector("#expenseAmount").getAttribute("aria-invalid") === "true"));

  // Comprovante
  let mode = "ok";
  await page.route("**/api/parse-transaction", async (route) => {
    if (mode === "ok") {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ amount: 32.5, description: "Almoço", type: "despesa", categoryId: "alimentacao", date: "2026-12-06" }) });
    }
    return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "daily_limit" }) });
  });
  await ev(() => document.querySelector("#finReceiptBtn")?.scrollIntoView({ block: "center" }));
  const tinyJpeg = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");
  const receiptStatus = () => ev(() => {
    const status = document.querySelector("#finReceiptStatus");
    return { hidden: status.hidden, state: status.dataset.state, amount: document.querySelector("#expenseAmount")?.value };
  });
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 4000 }).catch(() => null), page.click("#finReceiptBtn")]);
  check("Foto / PDF abre o seletor de arquivo", Boolean(chooser));
  if (chooser) {
    await chooser.setFiles({ name: "recibo.jpg", mimeType: "image/jpeg", buffer: tinyJpeg });
    await page.waitForTimeout(200);
    const loading = await receiptStatus();
    check("comprovante: estado 'lendo'", loading.state === "loading" && !loading.hidden, loading);
    await page.waitForTimeout(1300);
    const done = await receiptStatus();
    check("comprovante: sucesso preenche o valor", done.state === "success" && done.amount === "32,50", done);
    mode = "error";
    const [again] = await Promise.all([page.waitForEvent("filechooser", { timeout: 4000 }).catch(() => null), page.click("#finReceiptBtn")]);
    await again?.setFiles({ name: "recibo.jpg", mimeType: "image/jpeg", buffer: tinyJpeg });
    await page.waitForTimeout(900);
    const failed = await receiptStatus();
    check("comprovante: erro com 'Tentar de novo'", failed.state === "error" && await ev(() => Boolean(document.querySelector("[data-receipt-retry]"))), failed);
  }

  // Parser financeiro (o mesmo do campo "Preencher")
  const parsed = await ev(async () => {
    const src = [...document.querySelectorAll("script[type=module]")].map((s) => s.src).find((s) => s.includes("app.js"));
    const mod = await import(src);
    return ["gastei um real hoje", "compra de 1 real", "almoço de R$ 32 ontem", "paguei 10 reais no mercado"].map((text) => mod.parseFinanceText(text).amount);
  });
  check("parser: 1, 1, 32 e 10 nas quatro frases", JSON.stringify(parsed) === "[1,1,32,10]", parsed);

  // Configurações (computador): destaque acompanha a rolagem
  if (width > 760) {
    await ev(() => setView("settings"));
    await page.waitForTimeout(500);
    const active = () => ev(() => document.querySelector(".st-nav-item.active")?.dataset.st);
    const top = await active();
    await page.mouse.move(width / 2, 500);
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(500);
    const bottom = await active();
    check("Configurações: topo = Conta; fim da página = Segurança", top === "conta" && bottom === "seguranca", { top, bottom });
    await ev(() => document.querySelector('.st-nav-item[data-st="plano"]').click());
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    check("fechar o painel devolve o destaque anterior", (await active()) === "seguranca");
  }

  check(`sem erros de página (${label})`, page.errs.length === 0, page.errs.slice(0, 3));
  await context.close();
}

(async () => {
  if (!fs.existsSync(FB)) {
    console.error(`Firebase local não encontrado em ${FB}. Rode: (cd qa && npm i --no-save firebase@10.12.2)`);
    process.exit(2);
  }
  const browser = await chromium.launch();
  try {
    await sweep(browser);
    await flows(browser, 390);
    await flows(browser, 1366);
  } finally {
    await browser.close();
  }
  console.log(`\n${failures ? `✗ ${failures} falha(s)` : "✓ tudo certo"}`);
  process.exit(failures ? 1 : 0);
})();
