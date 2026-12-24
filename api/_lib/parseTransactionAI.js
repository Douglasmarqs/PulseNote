// api/_lib/parseTransactionAI.js
// ============================================================
// Núcleo do "✨ Lançar por texto" (e agora também de foto de cupom):
// manda uma frase livre OU uma imagem + a lista de categorias do
// usuário para o Gemini e devolve um lançamento estruturado
// ({type, amount, categoryId, description, date}).
//
// Extraído de api/parse-transaction.js para ser reaproveitado também
// pelo webhook do WhatsApp (api/whatsapp-webhook.js) — é a MESMA lógica,
// só que agora mora num lugar só.
// ============================================================

// A família Gemini 2.5 está sendo desativada pela Google (desligamento
// completo até out/2026, mas o Flash-Lite já vinha falhando com 404/503
// bem antes disso — foi o que apareceu nos logs do webhook). Trocado
// para o sucessor indicado pela própria Google, mesmo nível
// rápido/barato/gratuito. O mesmo modelo lê imagem também (multimodal).
const { fetchGeminiJson, geminiAllowedForPersonalText, GEMINI_MODEL } = require("./geminiFetch");
const { fetchGatewayJson, fetchGatewayTranscript, gatewayCredential, gatewayModels } = require("./aiGatewayFetch");
const { guessSpecificCategoryId } = require("./localTextFallback");
const { normalizeMoneyWords } = require("./moneyWords");

function buildSystemPrompt({ todayIso, categoryList, mediaMode = false }) {
  return `Você extrai dados de um lançamento financeiro a partir do que o usuário mandou (uma frase em português, OU a foto/PDF de um cupom fiscal, boleto ou comprovante).
Data de hoje: ${todayIso}.

Categorias disponíveis (escolha exatamente um destes ids, sempre do tipo compatível):
${categoryList}

Regras OBRIGATÓRIAS:
- "amount": número positivo em reais (ex.: 32.5), com ponto decimal. Se for foto/PDF, use o valor FINAL efetivamente pago/cobrado: procure "VALOR TOTAL", "TOTAL A PAGAR", "VALOR A PAGAR", "VALOR PAGO", "Valor do Pix", "Valor transferido", "Valor do documento", "Valor cobrado" ou o valor em destaque do comprovante. Se houver desconto, use o total já com desconto; não use subtotal, troco, "valor recebido" em dinheiro, tributos aproximados nem saldo da conta. Não some itens à mão se houver total impresso. Obrigatório.
- "date": em foto/PDF, datas impressas vêm no formato brasileiro DD/MM/AAAA (dia antes do mês), use a data da compra/pagamento/transferência. Se houver referência de data relativa no texto ("ontem", "anteontem"/"antes de ontem", "semana passada", "segunda-feira", "dia 12", "27/06" etc.), calcule a data real YYYY-MM-DD a partir de hoje. Se for cupom fiscal com data impressa, use essa data. Para boleto NÃO pago, nunca use o vencimento como data de pagamento. Sem nenhuma referência, use hoje.
- "type": "despesa" por padrão. Use "receita" APENAS se for entrada de dinheiro (salário, recebimento, venda, reembolso, freelance, rendimento etc.), cupom fiscal é sempre "despesa". Comprovante de Pix/transferência: "receita" só se a pessoa RECEBEU (ex.: "Você recebeu", "Pix recebido", "Crédito em conta"); se ela enviou/pagou, "despesa".
- "categoryId": escolha o id que melhor descreve o que foi dito/comprado. Priorize o mais específico (ex.: se a frase cita "mercado" ou o cupom é de supermercado, escolha "mercado", não "outros"). Deve ser do mesmo tipo de "type". NUNCA escolha uma categoria genérica tipo "outros"/"outros_receita" se qualquer categoria mais específica da lista puder se aplicar pelo SENTIDO do que foi dito, mesmo sem a palavra exata (ex.: "gastei com o veterinário" → categoria de pet; "comprei fralda" → categoria de filhos/família; "paguei o seguro do carro" → categoria de seguros). Só use "outros"/"outros_receita" quando genuinamente nenhuma categoria da lista tiver relação com o que foi dito.
- Receitas: mapa pelo sentido: salário/holerite/13º/férias/PLR → salário; freela/cliente pagou/serviço/comissão → freelance; vendi/venda/OLX/Mercado Livre → vendas; dividendos/rendimento/juros recebidos → investimentos; reembolso/estorno/cashback/restituição → reembolso; aluguel recebido de inquilino → aluguel recebido; presente/mesada/bônus → presente; pensão/auxílio/benefício → pensão; prêmio/sorteio → prêmio.
- "description": 2 a 5 palavras que descrevam O QUE foi gasto/recebido, NÃO use o nome da categoria como descrição. Se for cupom, nota fiscal ou comprovante de cartão, use o nome do estabelecimento (ex.: "Supermercado Extra", "Farmácia Drogasil"). Se for Pix/transferência, use "Pix para" + o primeiro nome de quem recebeu (ou "Pix de" + nome, se for recebido). Se for boleto/conta, use o nome da empresa (ex.: "Conta de luz Cemig"). Se for texto, extraia do que foi dito, removendo só conectores ("gastei", "paguei", "recebi", "reais", "de", "com", "no", "na" etc.).
${mediaMode ? '- Para imagem/PDF, informe também "documentKind" (cupom, nota_fiscal, comprovante, boleto ou outro), "paymentStatus" (pago, pendente ou desconhecido) e "dueDate" somente quando o vencimento estiver legível. Informe "paymentMethod" (pix, boleto, cartao_debito, cartao_credito, dinheiro, transferencia ou desconhecido) apenas se o meio de pagamento estiver explícito no documento; um boleto ou uma nota fiscal por si só NÃO comprovam o meio usado nem a quitação. Boleto com código de barras e vencimento, sem comprovante de quitação, é pendente. Se o valor total não estiver legível, não invente.' : ''}

Exemplo 1: entrada: "gastei 32 reais no ifood ontem"
Saída: {"type":"despesa","amount":32,"categoryId":"alimentacao","description":"iFood","date":"${todayIso}"}

Exemplo 2: entrada: "paguei 80 reais de gasolina antes de ontem"
Saída: {"type":"despesa","amount":80,"categoryId":"combustivel","description":"Gasolina","date":"${todayIso}"}

Exemplo 3: entrada: "recebi salário 2500"
Saída: {"type":"receita","amount":2500,"categoryId":"salario","description":"Salário mensal","date":"${todayIso}"}

Exemplo 4: entrada: foto de cupom fiscal de supermercado, total R$ 143,90, datado de 10/07
Saída: {"type":"despesa","amount":143.90,"categoryId":"mercado","description":"Supermercado","date":"AAAA-07-10"}`;
}

// Faz a chamada ao Gemini com o "contents" já montado (texto OU
// imagem+texto) e valida/normaliza a resposta. Uso interno — quem chama
// de fora é parseTransactionText() ou parseTransactionImage().
async function callGeminiForEntry({ contents, categories, today, mediaMode = false }) {
  if (!Array.isArray(categories) || categories.length === 0) {
    return { ok: false, status: 400, error: "invalid_categories" };
  }
  if (!process.env.GEMINI_API_KEY) {
    if (mediaMode) return { ok: false, status: 503, error: "ai_not_configured" };
    console.error("GEMINI_API_KEY não configurada.");
    return { ok: false, status: 500, error: "ai_not_configured" };
  }

  const todayIso = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
  const categoryIds = categories.map((c) => c.id);
  const categoryList = categories.map((c) => `- ${c.id} (${c.type}): ${c.label}`).join("\n");
  const systemPrompt = buildSystemPrompt({ todayIso, categoryList, mediaMode });

  const aiResult = await fetchGeminiJson({
    model: GEMINI_MODEL,
    apiKey: process.env.GEMINI_API_KEY,
    systemPrompt,
    contents,
    label: mediaMode ? "transaction_media" : "transaction",
    // Foto/PDF: o modelo "pensa" antes de responder e esse raciocínio usa o
    // mesmo limite de tokens. Com 200, cupons maiores voltavam cortados
    // (JSON incompleto → "não consegui ler"). Raciocínio baixo + folga.
    // Uma tentativa só: se falhar, quem tenta de novo é o GPT/Claude
    // (parseTransactionImage), dentro do tempo da Function e do app.
    // Texto: mesmo cuidado — com 200 o raciocínio padrão podia cortar o JSON.
    timeoutMs: mediaMode ? 20000 : 9000,
    thinkingLevel: "low",
    ...(mediaMode ? { attempts: 1 } : {}),
    generationConfig: {
      maxOutputTokens: mediaMode ? 2048 : 1024,
      responseMimeType: "application/json",
      responseSchema: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["despesa", "receita"] },
          amount: { type: "number" },
          categoryId: { type: "string", enum: categoryIds },
          description: { type: "string" },
          date: { type: "string" },
          ...(mediaMode ? {
            documentKind: { type: "string", enum: ["cupom", "nota_fiscal", "comprovante", "boleto", "outro"] },
            paymentStatus: { type: "string", enum: ["pago", "pendente", "desconhecido"] },
            paymentMethod: { type: "string", enum: ["pix", "boleto", "cartao_debito", "cartao_credito", "dinheiro", "transferencia", "desconhecido"] },
            dueDate: { type: "string" },
          } : {}),
        },
        required: ["type", "amount", "categoryId", "description", "date", ...(mediaMode ? ["documentKind", "paymentStatus"] : [])],
      },
    },
  });

  if (!aiResult.ok) return aiResult;
  return finishEntry(aiResult.parsed, { categories, todayIso, sourceText: contents.map((part) => part.text || "").join(" "), mediaMode });
}

// Validação/normalização comum à resposta do Gemini e do gateway.
// Valor que às vezes vem como texto ("R$ 1.234,56", "89,90").
function toAmount(value) {
  if (typeof value === "number") return value;
  let text = String(value ?? "").replace(/[^\d.,-]/g, "");
  if (!text) return NaN;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma > lastDot) text = text.replace(/\./g, "").replace(",", ".");
  else if (lastDot > lastComma && lastComma >= 0) text = text.replace(/,/g, "");
  else if (lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, "");
  return Number(text);
}

// Data impressa em formato brasileiro, caso venha assim.
function toIsoDate(value) {
  const text = String(value || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const br = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!br) return "";
  const year = br[3].length === 2 ? `20${br[3]}` : br[3];
  return `${year}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
}

function finishEntry(parsed, { categories, todayIso, sourceText, mediaMode = false }) {
  const type = parsed.type === "receita" ? "receita" : "despesa";
  const amount = Math.round(toAmount(parsed.amount) * 100) / 100;
  const validIds = new Set(categories.filter((c) => c.type === type).map((c) => c.id));
  let categoryId = validIds.has(parsed.categoryId)
    ? parsed.categoryId
    : type === "receita" ? "outros_receita" : "outros";
  const explicitCategoryId = guessSpecificCategoryId(sourceText, type, categories);
  if (explicitCategoryId) categoryId = explicitCategoryId;
  const description = String(parsed.description || "").slice(0, 60).trim();
  let date = toIsoDate(parsed.date) || todayIso;
  // Comprovante não é do futuro: data lida depois de hoje (ano/mês trocado
  // ou vencimento de boleto) vira hoje — o vencimento vai em dueDate.
  if (mediaMode && date > todayIso) date = todayIso;

  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 422, error: "ai_invalid_amount" };
  }

  const result = { ok: true, entry: { type, amount, categoryId, description, date } };
  if (mediaMode) {
    const kinds = ["cupom", "nota_fiscal", "comprovante", "boleto", "outro"];
    const statuses = ["pago", "pendente", "desconhecido"];
    result.mediaAssessment = {
      documentKind: kinds.includes(parsed.documentKind) ? parsed.documentKind : "outro",
      paymentStatus: statuses.includes(parsed.paymentStatus) ? parsed.paymentStatus : "desconhecido",
      dueDate: toIsoDate(parsed.dueDate),
    };
    const methods = {
      pix: "Pix", boleto: "Boleto", cartao_debito: "Cartão de débito",
      cartao_credito: "Cartão de crédito", dinheiro: "Dinheiro", transferencia: "Transferência",
    };
    if (methods[parsed.paymentMethod]) result.mediaAssessment.paymentMethod = methods[parsed.paymentMethod];
  }
  return result;
}

// categories: [{id, type, label}], today: "YYYY-MM-DD", text: string livre
// Retorna { ok: true, entry } ou { ok: false, status, error }
async function parseTransactionText({ text: rawText, categories, today }) {
  if (!rawText || typeof rawText !== "string" || !rawText.trim() || rawText.length > 200) {
    return { ok: false, status: 400, error: "invalid_text" };
  }
  // Valor por extenso vira algarismo ("gastei um real hoje" → "1 real").
  const text = normalizeMoneyWords(rawText);
  if (!Array.isArray(categories) || categories.length === 0) {
    return { ok: false, status: 400, error: "invalid_categories" };
  }
  // Texto com dados financeiros: GPT/Claude pelo gateway primeiro. O
  // Gemini fica como reserva só no plano pago (ou sem gateway configurado).
  const gatewayReady = Boolean(gatewayCredential() && gatewayModels().length);
  if (gatewayReady) {
    const todayIso = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
    const categoryList = categories.map((c) => `- ${c.id} (${c.type}): ${c.label}`).join("\n");
    const gateway = await fetchGatewayJson({
      label: "transaction_text",
      timeoutMs: 9000,
      maxTokens: 250,
      systemPrompt: `${buildSystemPrompt({ todayIso, categoryList })}\n\nResponda APENAS com o JSON {"type","amount","categoryId","description","date"}.`,
      userPrompt: text.trim().slice(0, 200),
    });
    if (gateway.ok && gateway.parsed) {
      const entry = finishEntry(gateway.parsed, { categories, todayIso, sourceText: text });
      if (entry.ok) return entry;
    }
    if (!geminiAllowedForPersonalText()) return { ok: false, status: 502, error: "ai_request_failed" };
  }
  return callGeminiForEntry({
    contents: [{ text: text.trim().slice(0, 200) }],
    categories,
    today,
  });
}

// imageBase64: string base64 SEM o prefixo "data:...;base64,", mimeType:
// ex. "image/jpeg". Usado pelo webhook do WhatsApp quando a pessoa manda
// foto ou PDF de cupom/boleto/comprovante em vez de texto.
async function parseTransactionImage({ imageBase64, mimeType, categories, today, caption = "" }) {
  if (!imageBase64 || typeof imageBase64 !== "string") {
    return { ok: false, status: 400, error: "invalid_image" };
  }
  if (!Array.isArray(categories) || categories.length === 0) {
    return { ok: false, status: 400, error: "invalid_categories" };
  }
  const type = String(mimeType || "image/jpeg").split(";")[0].trim().toLowerCase() || "image/jpeg";
  const instruction = `Extraia os dados desta foto ou PDF de cupom, nota fiscal, boleto ou comprovante. Legenda da pessoa: ${String(caption || "").slice(0, 300)}. Siga as regras do systemInstruction.`;
  const gemini = await callGeminiForEntry({
    contents: [
      { inlineData: { mimeType: type, data: imageBase64 } },
      { text: instruction },
    ],
    categories,
    today,
    mediaMode: true,
  });
  if (gemini.ok) return gemini;
  // Reserva: o Gemini falhou (fora do ar, limite, resposta cortada ou sem
  // valor legível) → GPT/Claude pelo gateway, que também leem foto e PDF.
  const fallback = await parseMediaViaGateway({ base64: imageBase64, mimeType: type, categories, today, instruction });
  if (fallback?.ok) return fallback;
  console.warn("media_parse_failed", { gemini: gemini.error || "unknown", gateway: fallback?.error || "skipped", mimeType: type });
  // Limite do Gemini tem mensagem própria; "sem valor legível" do gateway
  // explica melhor que uma falha de rede do Gemini.
  return gemini.status !== 429 && fallback?.status === 422 ? fallback : gemini;
}

const GATEWAY_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

async function parseMediaViaGateway({ base64, mimeType, categories, today, instruction }) {
  const isPdf = mimeType === "application/pdf";
  if (!isPdf && !GATEWAY_IMAGE_TYPES.has(mimeType)) return null;
  if (!(gatewayCredential() && gatewayModels().length)) return { ok: false, status: 503, error: "ai_gateway_not_configured" };
  const todayIso = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
  const categoryList = categories.map((c) => `- ${c.id} (${c.type}): ${c.label}`).join("\n");
  const filePart = isPdf
    ? { type: "file", file: { data: base64, media_type: "application/pdf", filename: "comprovante.pdf" } }
    : { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } };
  const gateway = await fetchGatewayJson({
    label: "transaction_media",
    timeoutMs: 18000,
    totalBudgetMs: 22000,
    maxTokens: 400,
    systemPrompt: `${buildSystemPrompt({ todayIso, categoryList, mediaMode: true })}\n\nResponda APENAS com o JSON {"type","amount","categoryId","description","date","documentKind","paymentStatus","paymentMethod","dueDate"}.`,
    userContent: [{ type: "text", text: instruction }, filePart],
  });
  if (!gateway.ok || !gateway.parsed) return { ok: false, status: gateway.status || 502, error: gateway.error || "ai_request_failed" };
  return finishEntry(gateway.parsed, { categories, todayIso, sourceText: instruction, mediaMode: true });
}

// A pessoa também pode enviar uma foto de anotação (ou um PDF simples) em
// vez de digitar. Guardamos somente a transcrição confirmada, nunca a imagem
// binária no documento Firestore de 1 MiB.
async function parseNoteImage({ imageBase64, mimeType, caption = "" }) {
  if (!imageBase64 || typeof imageBase64 !== "string") {
    return { ok: false, status: 400, error: "invalid_image" };
  }
  if (!process.env.GEMINI_API_KEY) {
    return { ok: false, status: 503, error: "ai_not_configured" };
  }
  const result = await fetchGeminiJson({
    model: GEMINI_MODEL,
    apiKey: process.env.GEMINI_API_KEY,
    label: "note_ocr",
    timeoutMs: 14000,
    systemPrompt: "Transcreva fielmente a anotação desta imagem/PDF em português. Não invente trechos ilegíveis, dados pessoais ou valores. Retorne título curto e conteúdo em JSON. Se não houver texto legível, use conteúdo vazio.",
    contents: [
      { inlineData: { mimeType: mimeType || "image/jpeg", data: imageBase64 } },
      { text: `Legenda fornecida: ${String(caption).slice(0, 300)}. Transcreva o texto visível.` },
    ],
    generationConfig: {
      maxOutputTokens: 700,
      responseMimeType: "application/json",
      responseSchema: {
        type: "object",
        properties: { title: { type: "string" }, content: { type: "string" } },
        required: ["title", "content"],
      },
    },
  });
  if (!result.ok) return result;
  const title = String(result.parsed?.title || "").trim().slice(0, 80);
  const content = String(result.parsed?.content || "").trim().slice(0, 4000);
  if (!content) return { ok: false, status: 422, error: "unreadable_note" };
  return { ok: true, note: { title: title || content.slice(0, 40), description: content } };
}

// Áudios do WhatsApp chegam como OGG/Opus na maior parte dos aparelhos.
// Em vez de criar outro classificador para eles, primeiro obtemos uma
// transcrição curta e depois reaproveitamos exatamente o mesmo parser de
// comandos usado para mensagens de texto. Isso mantém "criar tarefa",
// "anotar", "marcar compromisso" e lançamentos financeiros coerentes.
//
// O Gemini às vezes demora mais que o áudio inteiro: com 9 s por tentativa e
// raciocínio padrão, uma fala de 3 s estourava o tempo duas vezes. Agora ele
// tem mais tempo e raciocínio baixo, e a transcrição do gateway entra junto
// se ele falhar, vier vazio ou passar de AUDIO_BACKUP_AFTER_MS. Vale a
// primeira que entender a fala.
//
// Erros: "audio_not_understood" (ouviu, mas não havia fala compreensível) e
// "audio_unavailable" (falha técnica: quem mandou o áudio não errou nada).
const AUDIO_BACKUP_AFTER_MS = 4000;

async function transcribeWithGemini(audioBase64, mimeType, attempts) {
  const result = await fetchGeminiJson({
    model: GEMINI_MODEL,
    apiKey: process.env.GEMINI_API_KEY,
    label: "audio_transcription",
    attempts,
    timeoutMs: 12000,
    thinkingLevel: "low",
    systemPrompt: "Transcreva o áudio em português brasileiro. Retorne somente JSON. Não invente palavras; se não houver fala compreensível, use uma transcrição vazia. Escreva valores em dinheiro com algarismos (ex.: \"gastei 24,90 no mercado\").",
    contents: [
      { inlineData: { mimeType, data: audioBase64 } },
      { text: "Transcreva a fala deste áudio." },
    ],
    generationConfig: {
      // O raciocínio usa o mesmo limite: com 300 o JSON podia vir cortado.
      maxOutputTokens: 1024,
      responseMimeType: "application/json",
      responseSchema: {
        type: "object",
        properties: { transcript: { type: "string" } },
        required: ["transcript"],
      },
    },
  });
  return result.ok ? { ok: true, text: String(result.parsed?.transcript || "").trim() } : result;
}

async function transcribeAudio({ audioBase64, mimeType, backupAfterMs = AUDIO_BACKUP_AFTER_MS }) {
  if (!audioBase64 || typeof audioBase64 !== "string") {
    return { ok: false, status: 400, error: "invalid_audio" };
  }
  const type = String(mimeType || "").split(";")[0].trim().toLowerCase() || "audio/ogg";
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasGateway = Boolean(gatewayCredential());
  if (!hasGemini && !hasGateway) {
    return { ok: false, status: 500, error: "ai_not_configured" };
  }

  const results = await new Promise((resolve) => {
    const done = [];
    const expected = Number(hasGemini) + Number(hasGateway);
    let backupStarted = false;
    let timer = null;
    const settle = (result) => {
      done.push(result);
      if ((result.ok && result.text) || done.length === expected) {
        clearTimeout(timer);
        resolve(done);
      }
    };
    const run = (work) => work.catch(() => ({ ok: false, status: 502, error: "ai_request_failed" })).then(settle);
    const startBackup = () => {
      if (!hasGateway || backupStarted) return;
      backupStarted = true;
      run(fetchGatewayTranscript({ audioBase64, mimeType: type }));
    };
    if (!hasGemini) return startBackup();
    run(transcribeWithGemini(audioBase64, type, 2).then((result) => {
      if (!result.ok || !result.text) startBackup();
      return result;
    }));
    timer = setTimeout(startBackup, backupAfterMs);
  });

  const heard = results.find((result) => result.ok && result.text);
  if (heard) return { ok: true, transcript: heard.text.slice(0, 500) };
  if (results.some((result) => result.ok)) return { ok: false, status: 422, error: "audio_not_understood" };
  return { ok: false, status: results.find((result) => result.status === 429) ? 429 : 502, error: "audio_unavailable" };
}

module.exports = { parseTransactionText, parseTransactionImage, parseNoteImage, transcribeAudio, _test: { toAmount, toIsoDate, finishEntry } };
