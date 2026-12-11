// EXPORTAÇÃO — relatório do mês em XLSX nativo e PDF
// Módulo extraído do app.js. Importa do app.js pela MESMA URL versionada
// que o index.html usa (?v=84) — assim o navegador reaproveita a mesma
// instância do módulo. test/app-modules.test.js garante isso.
import {
  activeWorkspaceId, escapeHtml, finCatName, finMonthLabel, finUpcomingItems, findCategory,
  formatCurrency, formatDate, getCarryOverBalance, getUser, isMonthClosed, safeFormatDate,
  showToast, state, toLocalIso,
} from "../app.js?v=106";

// ============================================================
// EXPORTAÇÃO — XLSX nativo (sem bibliotecas externas)
//
// O XLSX é um arquivo ZIP contendo XMLs no padrão OOXML. Geramos
// toda a estrutura aqui no navegador usando apenas APIs nativas
// (TextEncoder + Uint8Array) — sem SheetJS, sem CDN, sem servidor.
//
// Estrutura gerada:
//   [Content_Types].xml
//   _rels/.rels
//   xl/workbook.xml          (lista as 3 abas)
//   xl/_rels/workbook.xml.rels
//   xl/styles.xml            (7 estilos: header, receita, despesa,
//                             total, número, bold, default)
//   xl/sharedStrings.xml     (todas as strings únicas → índice)
//   xl/worksheets/sheet1.xml (Resumo)
//   xl/worksheets/sheet2.xml (Lançamentos)
//   xl/worksheets/sheet3.xml (Por Categoria)
// ============================================================

function buildXlsxBlob(monthKey) {
  const entries = (state.finances || [])
    .filter((f) => f.date.startsWith(monthKey) && (f.workspaceId || "personal") === activeWorkspaceId)
    .sort((a, b) => a.date.localeCompare(b.date));

  const label    = finMonthLabel(monthKey);
  const isClosed = isMonthClosed(monthKey);
  const receitas = entries.filter((f) => f.type === "receita").reduce((s, f) => s + f.amount, 0);
  const despesas = entries.filter((f) => f.type === "despesa").reduce((s, f) => s + f.amount, 0);
  const saldo    = receitas - despesas;
  const carry    = getCarryOverBalance(monthKey, activeWorkspaceId);
  const geradoEm = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(new Date());

  // Distribuição por categoria (despesas)
  const byCat = {};
  entries.filter((f) => f.type === "despesa").forEach((f) => {
    const cat = findCategory(f.category);
    if (!byCat[f.category]) byCat[f.category] = { label: finCatName(f.category) || cat.label, total: 0 };
    byCat[f.category].total += f.amount;
  });
  const catList = Object.values(byCat).sort((a, b) => b.total - a.total);

  // ── Shared strings (todas as strings são centralizadas aqui) ──
  const strIndex = new Map();
  const strings  = [];
  function s(str) {
    const k = String(str ?? "");
    if (!strIndex.has(k)) { strIndex.set(k, strings.length); strings.push(k); }
    return strIndex.get(k);
  }

  // Pre-warm strings usadas em múltiplos lugares
  s(""); s("Relatório Financeiro"); s(label); s("Status"); s("Fechado"); s("Aberto");
  s("Receitas"); s("Despesas"); s("Saldo"); s("Total de lançamentos"); s("Gerado em"); s(geradoEm);
  s("Data"); s("Descrição"); s("Categoria"); s("Tipo"); s("Valor (R$)");
  s("Receita"); s("Despesa");
  catList.forEach((c) => s(c.label));
  entries.forEach((f) => {
    s(f.description || "");
    s(finCatName(f.category));
  });

  // ── Helpers para gerar o XML das células ──────────────────────
  // Índices de estilo (xl/styles.xml define nessa ordem exata):
  // 0 = default, 1 = header (bold, fundo azul), 2 = receita (verde),
  // 3 = despesa (vermelho), 4 = saldo (azul bold), 5 = número padrão,
  // 6 = número moeda BR
  const ST = { def: 0, hdr: 1, rec: 2, desp: 3, saldo: 4, num: 5, brl: 6, bold: 7, date: 8 };
  // Data como número de série do Excel: ordena e filtra como data de verdade.
  const excelDate = (iso) => {
    const [yy, mm, dd] = String(iso).split("-").map(Number);
    return Math.round((Date.UTC(yy, mm - 1, dd) - Date.UTC(1899, 11, 30)) / 86400000);
  };

  function colRef(c) {
    // c = índice de coluna 0-based → letra(s) A, B, …, Z, AA, …
    let s2 = "";
    let n = c + 1;
    while (n > 0) { s2 = String.fromCharCode(64 + (n - 1) % 26 + 1) + s2; n = Math.floor((n - 1) / 26); }
    return s2;
  }

  // Célula de string compartilhada (tipo="s")
  function cs(col, row, strIdx, style = ST.def) {
    return `<c r="${colRef(col)}${row}" t="s" s="${style}"><v>${strIdx}</v></c>`;
  }
  // Célula de número
  function cn(col, row, value, style = ST.num) {
    return `<c r="${colRef(col)}${row}" s="${style}"><v>${value}</v></c>`;
  }
  // Célula de moeda (BRL)
  function cbrl(col, row, value, style = ST.brl) {
    return cn(col, row, value, style);
  }

  // ── Aba 1: Resumo ──────────────────────────────────────────────
  const sheet1Rows = [
    // Linha 1: Título
    `<row r="1">${cs(0,1,s("Relatório Financeiro"),ST.hdr)}${cs(1,1,s(label),ST.hdr)}</row>`,
    // Linha 2: Status
    `<row r="2">${cs(0,2,s("Status"),ST.bold)}${cs(1,2,s(isClosed ? "Fechado" : "Aberto"),isClosed ? ST.rec : ST.def)}</row>`,
    // Linha 3: Gerado em
    `<row r="3">${cs(0,3,s("Gerado em"),ST.bold)}${cs(1,3,s(geradoEm))}</row>`,
    // Linha 5: Totais
    `<row r="5">${cs(0,5,s("Receitas"),ST.hdr)}${cbrl(1,5,receitas,ST.rec)}</row>`,
    `<row r="6">${cs(0,6,s("Despesas"),ST.hdr)}${cbrl(1,6,despesas,ST.desp)}</row>`,
    `<row r="7">${cs(0,7,s("Saldo do mês"),ST.hdr)}${cbrl(1,7,saldo,saldo >= 0 ? ST.rec : ST.desp)}</row>`,
    `<row r="8">${cs(0,8,s("Saldo vindo do mês anterior"),ST.bold)}${cbrl(1,8,carry,ST.brl)}</row>`,
    `<row r="9">${cs(0,9,s("Saldo final"),ST.hdr)}${cbrl(1,9,carry + saldo,carry + saldo >= 0 ? ST.rec : ST.desp)}</row>`,
    `<row r="10">${cs(0,10,s("Total de lançamentos"),ST.bold)}${cn(1,10,entries.length,ST.num)}</row>`,
  ];

  // ── Aba 2: Lançamentos ─────────────────────────────────────────
  const sheet2Rows = [
    `<row r="1">${cs(0,1,s("Data"),ST.hdr)}${cs(1,1,s("Descrição"),ST.hdr)}${cs(2,1,s("Categoria"),ST.hdr)}${cs(3,1,s("Tipo"),ST.hdr)}${cs(4,1,s("Valor (R$)"),ST.hdr)}</row>`,
    ...entries.map((f, i) => {
      const r = i + 2;
      const isRec = f.type === "receita";
      const valStyle = isRec ? ST.rec : ST.desp;
      const signedAmt = isRec ? f.amount : -f.amount;
      return `<row r="${r}">${cn(0,r,excelDate(f.date),ST.date)}${cs(1,r,s(f.description||""))}${cs(2,r,s(finCatName(f.category)))}${cs(3,r,s(isRec ? "Receita" : "Despesa"),isRec ? ST.rec : ST.desp)}${cbrl(4,r,signedAmt,valStyle)}</row>`;
    }),
    // Linha de total
    (() => {
      const r = entries.length + 3;
      return `<row r="${r}">${cs(0,r,s("TOTAL"),ST.hdr)}${cs(1,r,s(""))}${cs(2,r,s(""))}${cs(3,r,s(""))}${cbrl(4,r,receitas-despesas,saldo>=0 ? ST.rec : ST.desp)}</row>`;
    })(),
  ];

  // ── Aba 3: Por Categoria ───────────────────────────────────────
  const sheet3Rows = [
    `<row r="1">${cs(0,1,s("Categoria"),ST.hdr)}${cs(1,1,s("Valor (R$)"),ST.hdr)}${cs(2,1,s("% das Despesas"),ST.hdr)}</row>`,
    ...catList.map((c, i) => {
      const r = i + 2;
      const pct = despesas > 0 ? Math.round((c.total / despesas) * 1000) / 10 : 0;
      return `<row r="${r}">${cs(0,r,s(c.label))}${cbrl(1,r,c.total,ST.desp)}${cn(2,r,pct,ST.num)}</row>`;
    }),
  ];

  // ── Shared strings XML ────────────────────────────────────────
  const ssXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">
${strings.map((str) => `<si><t xml:space="preserve">${str.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</t></si>`).join("")}
</sst>`;

  // ── Styles ────────────────────────────────────────────────────
  // numFmtId 164 = "#,##0.00" (BR: precisamos substituir pontos/vírgulas
  // depois, mas no XLSX o separador depende das configurações locais do
  // Excel, então definimos o formato ISO como reserva e o Excel adapta)
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="5">
  <font><sz val="11"/><name val="Calibri"/><color rgb="FF1A1F2E"/></font>
  <font><sz val="11"/><b/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
  <font><sz val="11"/><b/><name val="Calibri"/><color rgb="FF1A1F2E"/></font>
  <font><sz val="11"/><b/><name val="Calibri"/><color rgb="FF047857"/></font>
  <font><sz val="11"/><b/><name val="Calibri"/><color rgb="FFBE123C"/></font>
</fonts>
<fills count="7">
  <fill><patternFill patternType="none"/></fill>
  <fill><patternFill patternType="gray125"/></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FF5B4FF5"/></patternFill></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FFE8F8F0"/></patternFill></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FFFDEBEF"/></patternFill></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FF2B2470"/></patternFill></fill>
  <fill><patternFill patternType="none"/></fill>
</fills>
<borders count="2">
  <border/>
  <border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9">
  <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
  <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  <xf numFmtId="164" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"/>
  <xf numFmtId="164" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"/>
  <xf numFmtId="164" fontId="1" fillId="5" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>
  <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
  <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyNumberFormat="1"/>
  <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
  <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  // Larguras de coluna e cabeçalho congelado (a 1ª linha fica fixa ao rolar).
  function makeSheetXml(rows, widths = [], freeze = false) {
    const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
    const view = freeze ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
${view}${cols}<sheetData>${rows.join("")}</sheetData>
</worksheet>`;
  }

  // ── Montar o ZIP (OOXML = ZIP de XMLs) ───────────────────────
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>
<sheet name="Resumo" sheetId="1" r:id="rId1"/>
<sheet name="Lançamentos" sheetId="2" r:id="rId2"/>
<sheet name="Por Categoria" sheetId="3" r:id="rId3"/>
</sheets>
</workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`,
    "xl/styles.xml": stylesXml,
    "xl/sharedStrings.xml": ssXml,
    "xl/worksheets/sheet1.xml": makeSheetXml(sheet1Rows, [30, 26]),
    "xl/worksheets/sheet2.xml": makeSheetXml(sheet2Rows, [13, 42, 24, 12, 16], true),
    "xl/worksheets/sheet3.xml": makeSheetXml(sheet3Rows, [28, 16, 16], true),
  };

  return zipFiles(files);
}

// Baixa o .xlsx gerado por buildXlsxBlob() — a função em si já existia
// (montava o arquivo certinho), só faltava um botão chamando ela e
// disparando o download de verdade no navegador.
function downloadXlsxReport(monthKey) {
  const blob = buildXlsxBlob(monthKey);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `PulseNote-relatorio-${monthKey}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  showToast("Planilha do mês baixada.");
}

// ── Gerador de ZIP puro em JS (sem pako/JSZip) ───────────────
// Implementação mínima do formato ZIP (RFC 1952 / PKZIP) suficiente
// para gerar OOXML válido: compressão STORED (método 0, sem deflate)
// — o Excel aceita ZIPs sem compressão perfeitamente e não precisamos
// de uma lib externa para deflate.
function zipFiles(filesObj) {
  const enc = new TextEncoder();

  function u32le(n) { return [(n)&0xff,(n>>8)&0xff,(n>>16)&0xff,(n>>24)&0xff]; }
  function u16le(n) { return [(n)&0xff,(n>>8)&0xff]; }

  function crc32(data) {
    let crc = 0xffffffff;
    const table = crc32.table || (crc32.table = (() => {
      const t = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let j = 0; j < 8; j++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[i] = c;
      }
      return t;
    })());
    for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  const parts    = [];
  const central  = [];
  let   offset   = 0;

  for (const [name, content] of Object.entries(filesObj)) {
    const nameBytes = enc.encode(name);
    const dataBytes = typeof content === "string" ? enc.encode(content) : content;
    const crc       = crc32(dataBytes);
    const size      = dataBytes.length;

    const lhdr = [
      0x50,0x4b,0x03,0x04,  // Local file header signature
      ...u16le(20),          // Version needed (2.0)
      ...u16le(0),           // Flags
      ...u16le(0),           // Compression method: STORED
      ...u16le(0),           // Last mod time
      ...u16le(0),           // Last mod date
      ...u32le(crc),
      ...u32le(size),        // Compressed size
      ...u32le(size),        // Uncompressed size
      ...u16le(nameBytes.length),
      ...u16le(0),           // Extra field length
      ...nameBytes,
    ];

    parts.push(new Uint8Array(lhdr));
    parts.push(dataBytes);

    central.push({ nameBytes, crc, size, offset });
    offset += lhdr.length + size;
  }

  const cdStart = offset;
  for (const e of central) {
    const cd = [
      0x50,0x4b,0x01,0x02, // Central dir signature
      ...u16le(20),         // Version made by
      ...u16le(20),         // Version needed
      ...u16le(0),          // Flags
      ...u16le(0),          // Compression: STORED
      ...u16le(0),          // Mod time
      ...u16le(0),          // Mod date
      ...u32le(e.crc),
      ...u32le(e.size),
      ...u32le(e.size),
      ...u16le(e.nameBytes.length),
      ...u16le(0),          // Extra
      ...u16le(0),          // Comment
      ...u16le(0),          // Disk start
      ...u16le(0),          // Internal attrs
      ...u32le(0),          // External attrs
      ...u32le(e.offset),
      ...e.nameBytes,
    ];
    parts.push(new Uint8Array(cd));
    offset += cd.length;
  }

  const cdSize = offset - cdStart;
  const eocd = [
    0x50,0x4b,0x05,0x06,  // End of central dir
    ...u16le(0),           // Disk number
    ...u16le(0),           // Disk w/ central dir
    ...u16le(central.length),
    ...u16le(central.length),
    ...u32le(cdSize),
    ...u32le(cdStart),
    ...u16le(0),           // Comment length
  ];
  parts.push(new Uint8Array(eocd));

  const total = parts.reduce((s, p) => s + p.length, 0);
  const buf   = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) { buf.set(p, pos); pos += p.length; }
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ── Ponto de entrada do botão Exportar ───────────────────────
// Relatório mensal em HTML pensado para "Salvar como PDF": A4, tipografia
// limpa, KPIs com comparação ao mês anterior, leitura rápida ("Destaques"),
// gráficos em SVG e tabelas que não quebram no meio entre páginas.
function exportMonthReport(monthKey) {
  const inWs = (f) => (f.workspaceId || "personal") === activeWorkspaceId;
  const entries = (state.finances || []).filter((f) => f.date.startsWith(monthKey) && inWs(f))
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  if (!entries.length) {
    showToast("Nenhum lançamento no período para exportar.");
    return;
  }

  const esc = escapeHtml;
  const money = (v) => formatCurrency(v);
  const label    = finMonthLabel(monthKey);
  const isClosed = isMonthClosed(monthKey);
  const ownerName = (getUser()?.name || "Usuário").split(" ").slice(0, 2).join(" ");
  const geradoEm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
  const spaceName = activeWorkspaceId === "personal" ? "Espaço pessoal" : "Espaço compartilhado";

  const sum = (list, type) => list.filter((f) => f.type === type).reduce((s, f) => s + Number(f.amount || 0), 0);
  const receitas = sum(entries, "receita");
  const despesas = sum(entries, "despesa");
  const saldo    = receitas - despesas;
  // Sobra que veio dos meses anteriores (mesma regra da tela de Finanças):
  // o relatório mostra o caminho completo, do saldo inicial ao final.
  const carry    = getCarryOverBalance(monthKey, activeWorkspaceId);
  const saldoFinal = carry + saldo;
  const savingsPct = receitas > 0 ? (saldo / receitas) * 100 : 0;
  const usedRaw  = receitas > 0 ? Math.round((despesas / receitas) * 100) : (despesas > 0 ? 100 : 0);
  const usedPct  = Math.min(100, usedRaw);
  const countIn  = entries.filter((f) => f.type === "receita").length;
  const countOut = entries.filter((f) => f.type === "despesa").length;

  // Histórico de 6 meses (gráfico + tabela) — o 5º item é o mês anterior.
  const months6 = [];
  const [ay, am] = monthKey.split("-").map(Number);
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(ay, am - 1 - i, 1);
    const mk = toLocalIso(d).slice(0, 7);
    const me = (state.finances || []).filter((f) => f.date.startsWith(mk) && inWs(f));
    months6.push({ mk, lbl: safeFormatDate(d, { month: "short" }, "-").replace(".", ""), r: sum(me, "receita"), d: sum(me, "despesa") });
  }
  const prev = months6[4];
  const hasPrev = prev.r > 0 || prev.d > 0;
  const delta = (now, before, goodWhenUp) => {
    if (!hasPrev || !before) return `<span class="kpi-delta">sem comparação</span>`;
    const pct = ((now - before) / Math.abs(before)) * 100;
    if (Math.abs(pct) < 0.5) return `<span class="kpi-delta">igual a ${esc(prev.lbl)}</span>`;
    const up = pct > 0;
    const good = goodWhenUp ? up : !up;
    return `<span class="kpi-delta ${good ? "is-good" : "is-bad"}">${up ? "▲" : "▼"} ${Math.abs(pct).toFixed(0)}% vs ${esc(prev.lbl)}</span>`;
  };

  // Agrupa por categoria (despesas e receitas separadas).
  const groupBy = (type) => {
    const map = {};
    entries.filter((f) => f.type === type).forEach((f) => {
      const cat = findCategory(f.category);
      if (!map[f.category]) map[f.category] = { id: f.category, label: finCatName(f.category), color: cat.color || "#8a9bb0", total: 0, count: 0 };
      map[f.category].total += Number(f.amount || 0);
      map[f.category].count += 1;
    });
    return map;
  };
  const byCat = groupBy("despesa");
  const catList = Object.values(byCat).sort((a, b) => b.total - a.total);
  const inList = Object.values(groupBy("receita")).sort((a, b) => b.total - a.total);

  // Destaques (leitura rápida do mês)
  const now = new Date();
  const daysInMonth = new Date(ay, am, 0).getDate();
  const isCurrent = ay === now.getFullYear() && am === now.getMonth() + 1;
  const daysElapsed = isCurrent ? Math.max(1, now.getDate()) : daysInMonth;
  const dailyAvg = despesas / daysElapsed;
  const byDay = {};
  entries.filter((f) => f.type === "despesa").forEach((f) => { byDay[f.date] = (byDay[f.date] || 0) + Number(f.amount || 0); });
  const peakDay = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
  const biggest = entries.filter((f) => f.type === "despesa").sort((a, b) => b.amount - a.amount)[0];
  const insights = [];
  if (catList[0] && despesas > 0) insights.push({ t: "Maior categoria", v: catList[0].label, s: `${money(catList[0].total)} · ${((catList[0].total / despesas) * 100).toFixed(0)}% das despesas` });
  if (despesas > 0) insights.push({ t: "Gasto médio por dia", v: money(dailyAvg), s: isCurrent ? `em ${daysElapsed} ${daysElapsed === 1 ? "dia" : "dias"} até hoje` : `em ${daysInMonth} dias` });
  if (biggest) insights.push({ t: "Maior despesa", v: money(biggest.amount), s: `${biggest.description || "Sem descrição"} · ${formatDate(biggest.date)}` });
  else if (peakDay) insights.push({ t: "Dia de maior gasto", v: formatDate(peakDay[0]), s: money(peakDay[1]) });
  if (hasPrev && prev.d > 0) {
    const diff = despesas - prev.d;
    insights.push({ t: "Despesas vs mês anterior", v: `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${money(Math.abs(diff))}`, s: diff > 0 ? "gastou mais que no mês anterior" : diff < 0 ? "gastou menos que no mês anterior" : "mesmo valor do mês anterior", tone: diff > 0 ? "bad" : "good" });
  } else {
    insights.push({ t: "Lançamentos", v: String(entries.length), s: `${countIn} ${countIn === 1 ? "receita" : "receitas"} · ${countOut} ${countOut === 1 ? "despesa" : "despesas"}` });
  }

  // Frase de leitura do mês (topo do resumo).
  const verdict = receitas <= 0 && despesas > 0
    ? `Sem receitas lançadas neste mês; as despesas somaram ${money(despesas)}.`
    : saldo >= 0
      ? `Você ${isCurrent ? "está guardando" : "guardou"} ${savingsPct.toFixed(0)}% do que recebeu${isCurrent ? " até agora" : ""}.`
      : `As despesas ${isCurrent ? "estão" : "ficaram"} ${money(Math.abs(saldo))} acima das receitas.`;

  // Gráfico de 6 meses: barras agrupadas com linhas de grade.
  const maxVal = Math.max(...months6.flatMap((m) => [m.r, m.d]), 1);
  const niceMax = (() => {
    const raw = maxVal / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].find((m) => m * p >= raw) * p * 4;
  })();
  const cW = 560; const cH = 176; const left = 54; const top = 10; const bottom = 24;
  const plotH = cH - top - bottom; const plotW = cW - left - 8;
  const slot = plotW / months6.length; const bw = Math.min(24, slot * 0.26);
  const y = (v) => top + plotH - (v / niceMax) * plotH;
  const short = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : Math.round(v).toLocaleString("pt-BR"));
  const grid = [0, 0.25, 0.5, 0.75, 1].map((k) => {
    const gy = y(niceMax * k);
    return `<line x1="${left}" x2="${cW - 8}" y1="${gy}" y2="${gy}" stroke="#e7e9f2" stroke-width="1"${k ? ' stroke-dasharray="3 4"' : ""}/>
      <text x="${left - 8}" y="${gy + 3}" text-anchor="end" font-size="9" fill="#8b90a7">${short(niceMax * k)}</text>`;
  }).join("");
  const bars = months6.map((m, i) => {
    const cx = left + slot * i + slot / 2;
    const act = m.mk === monthKey;
    const rH = Math.max(m.r ? 2 : 0, y(0) - y(m.r));
    const dH = Math.max(m.d ? 2 : 0, y(0) - y(m.d));
    return `${act ? `<rect x="${cx - slot / 2 + 4}" y="${top}" width="${slot - 8}" height="${plotH}" rx="8" fill="#f3f1ff"/>` : ""}
      <rect x="${cx - bw - 1}" y="${y(0) - rH}" width="${bw}" height="${rH}" rx="4" fill="${act ? "#10b981" : "#a7e8cf"}"/>
      <rect x="${cx + 1}" y="${y(0) - dH}" width="${bw}" height="${dH}" rx="4" fill="${act ? "#f43f5e" : "#fbc2cd"}"/>
      <text x="${cx}" y="${cH - 7}" text-anchor="middle" font-size="10" font-weight="${act ? 700 : 500}" fill="${act ? "#4338ca" : "#8b90a7"}">${esc(m.lbl)}</text>`;
  }).join("");
  const svgNs = ["http:", "", "www.w3.org", "2000", "svg"].join("/");
  const chartSvg = `<svg viewBox="0 0 ${cW} ${cH}" xmlns="${svgNs}" role="img" aria-label="Receitas e despesas dos últimos 6 meses">${grid}${bars}</svg>`;

  // Rosca de categorias (com respiro entre fatias).
  let donutSvg = "";
  if (catList.length && despesas > 0) {
    const R = 62; const C = 2 * Math.PI * R;
    let acc = 0;
    const segs = catList.slice(0, 7).map((c) => {
      const len = (c.total / despesas) * C;
      const seg = `<circle r="${R}" cx="80" cy="80" fill="none" stroke="${esc(c.color)}" stroke-width="20" stroke-dasharray="${Math.max(0, len - 2)} ${C}" stroke-dashoffset="${-acc}" transform="rotate(-90 80 80)"/>`;
      acc += len;
      return seg;
    }).join("");
    const rest = catList.slice(7).reduce((s, c) => s + c.total, 0);
    const restSeg = rest > 0 ? `<circle r="${R}" cx="80" cy="80" fill="none" stroke="#cbd0e0" stroke-width="20" stroke-dasharray="${Math.max(0, (rest / despesas) * C - 2)} ${C}" stroke-dashoffset="${-acc}" transform="rotate(-90 80 80)"/>` : "";
    donutSvg = `<svg viewBox="0 0 160 160" xmlns="${svgNs}" role="img" aria-label="Despesas por categoria">
      <circle r="${R}" cx="80" cy="80" fill="none" stroke="#f1f2f8" stroke-width="20"/>${segs}${restSeg}
      <text x="80" y="74" text-anchor="middle" font-size="9.5" fill="#8b90a7" letter-spacing=".06em">DESPESAS</text>
      <text x="80" y="92" text-anchor="middle" font-size="14" font-weight="800" fill="#141729">${esc(money(despesas))}</text></svg>`;
  }

  // Orçamentos (limites por categoria) com situação por extenso.
  const goals = (state.finGoals || []).filter(inWs).map((g) => {
    const spent = byCat[g.categoryId]?.total || 0;
    const pct = g.limit > 0 ? Math.round((spent / g.limit) * 100) : 0;
    const status = pct > 100 ? { k: "over", t: "Estourou" } : pct >= 80 ? { k: "warn", t: "Atenção" } : { k: "ok", t: "No limite" };
    return { ...g, name: finCatName(g.categoryId), color: findCategory(g.categoryId).color || "#6c5ce7", spent, pct, status, left: Number(g.limit || 0) - spent };
  }).sort((a, b) => b.pct - a.pct);

  // Compromissos: contas fixas cadastradas e, no mês atual, o que vence nos
  // próximos 30 dias (a mesma lista da aba "Em controle").
  const recurrents = (state.finRecurrents || []).filter(inWs).sort((a, b) => Number(a.day || 0) - Number(b.day || 0));
  const recurOut = recurrents.filter((r) => r.type !== "receita").reduce((s, r) => s + Number(r.amount || 0), 0);
  const recurIn = recurrents.filter((r) => r.type === "receita").reduce((s, r) => s + Number(r.amount || 0), 0);
  let upcoming = [];
  if (isCurrent) {
    try { upcoming = finUpcomingItems().slice(0, 8); } catch { upcoming = []; }
  }

  // Extrato agrupado por dia, com o saldo depois de cada dia.
  const days = [];
  let running = carry;
  entries.forEach((f) => {
    let day = days[days.length - 1];
    if (!day || day.date !== f.date) { day = { date: f.date, items: [], net: 0 }; days.push(day); }
    const v = Number(f.amount || 0) * (f.type === "receita" ? 1 : -1);
    day.items.push(f);
    day.net += v;
  });
  days.forEach((day) => { running += day.net; day.balance = running; });
  const dayTitle = (iso) => {
    const t = safeFormatDate(new Date(`${iso}T12:00:00`), { weekday: "long", day: "numeric", month: "long" }, formatDate(iso));
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const signed = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""} ${money(Math.abs(v))}`;
  const txRow = (f) => {
    const isRec = f.type === "receita";
    const cat = findCategory(f.category);
    return `<tr>
      <td class="c-desc">${esc(f.description || "Sem descrição")}${f.source === "whatsapp" ? `<small>via WhatsApp</small>` : ""}</td>
      <td class="c-cat"><span class="dot" style="background:${esc(cat.color || "#8a9bb0")}"></span>${esc(finCatName(f.category))}</td>
      <td class="c-val ${isRec ? "is-in" : "is-out"}">${isRec ? "+" : "−"} ${esc(money(f.amount))}</td>
    </tr>`;
  };

  // Logo oficial: o Pulsinho (o mesmo do ícone do app instalado).
  const logo = `<svg viewBox="0 0 64 64" width="40" height="40" xmlns="${svgNs}" aria-hidden="true">
    <defs><linearGradient id="pnBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#262650"/><stop offset="1" stop-color="#15152e"/></linearGradient>
    <radialGradient id="pnBall" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="#a99bff"/><stop offset=".55" stop-color="#7f6df6"/><stop offset="1" stop-color="#6450e0"/></radialGradient></defs>
    <rect width="64" height="64" rx="15" fill="url(#pnBg)"/>
    <path d="M33 11c12.5.4 21 9.6 20.6 22.2C53.2 45.6 44 54 31.6 53.6 19.4 53.2 10.6 44.4 11 32 11.4 19.6 20.6 10.6 33 11z" fill="url(#pnBall)"/>
    <ellipse cx="25" cy="20" rx="7" ry="4.2" fill="#fff" opacity=".28" transform="rotate(-24 25 20)"/>
    <circle cx="27" cy="29.5" r="2.4" fill="#0c0d1c"/><circle cx="38" cy="29.5" r="2.4" fill="#0c0d1c"/>
    <ellipse cx="21.5" cy="36" rx="2.6" ry="1.5" fill="#ff7aa8" opacity=".55"/><ellipse cx="43.5" cy="36" rx="2.6" ry="1.5" fill="#ff7aa8" opacity=".55"/>
    <path d="M20 38.5h6.2l2.2-4 3.4 7.2 2.6-5.2 1.4 2h8.2" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

  const secHead = (n, title, note = "") => `<div class="sec-head"><h2><span class="sec-n">${n}</span>${title}</h2>${note ? `<span>${note}</span>` : ""}</div>`;
  let secN = 0;
  const nextSec = () => String(++secN).padStart(2, "0");

  const htmlContent = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>PulseNote · Relatório financeiro · ${esc(label)}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  :root{--ink:#141729;--ink-2:#4a5068;--ink-3:#8b90a7;--line:#e7e9f2;--soft:#f6f7fb;--brand:#6c5ce7;--brand-2:#c07dff;--in:#059669;--out:#e11d48;--warn:#d97706}
  html{background:#eceef5}
  body{font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI Variable','Segoe UI',Roboto,sans-serif;color:var(--ink);font-size:12.5px;line-height:1.5;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
  .sheet{max-width:860px;margin:24px auto 48px;background:#fff;border-radius:18px;box-shadow:0 24px 60px -30px rgba(20,23,41,.35);overflow:hidden}
  /* Barra de ações (só na tela) */
  .actions{position:sticky;top:0;z-index:5;display:flex;justify-content:center;gap:8px;padding:12px;background:rgba(236,238,245,.86);backdrop-filter:blur(10px)}
  .actions button{font:inherit;font-weight:600;font-size:13px;border:0;border-radius:999px;padding:9px 18px;cursor:pointer}
  .btn-primary{background:var(--brand);color:#fff;box-shadow:0 8px 18px -10px rgba(108,92,231,.9)}
  .btn-ghost{background:#fff;color:var(--ink-2);box-shadow:inset 0 0 0 1px var(--line)}
  /* Cabeçalho (papel timbrado) */
  .head{padding:30px 40px 0}
  .head-row{display:flex;justify-content:space-between;align-items:flex-start;gap:20px}
  .brand{display:flex;align-items:center;gap:12px}
  .brand svg{display:block;flex:none;border-radius:11px;box-shadow:0 8px 18px -10px rgba(38,38,80,.8)}
  .brand b{display:block;font-size:17px;font-weight:800;letter-spacing:-.02em}
  .brand small{display:block;font-size:11px;color:var(--ink-3)}
  .doc{text-align:right}
  .doc small{display:block;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--brand)}
  .doc h1{margin-top:2px;font-size:26px;line-height:1.1;font-weight:800;letter-spacing:-.03em}
  .doc h1::first-letter{text-transform:uppercase}
  .doc p{margin-top:6px;display:flex;justify-content:flex-end;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--ink-3)}
  .status{font-size:10.5px;font-weight:700;padding:3px 10px;border-radius:999px;background:#eef0ff;color:#4338ca}
  .status.is-closed{background:#dcfce7;color:#047857}
  .rule{margin-top:20px;height:4px;border-radius:999px;background:linear-gradient(90deg,#7c6cff,#c07dff 55%,#22d3ee)}
  /* Resumo */
  .summary{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:14px}
  .hero{border-radius:16px;padding:18px 20px;color:#fff;background:radial-gradient(120% 140% at 100% 0%,rgba(34,211,238,.22) 0%,transparent 45%),linear-gradient(135deg,#1b1840 0%,#2b2470 55%,#4c35c9 100%)}
  .hero small{display:block;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.66)}
  .hero strong{display:block;margin-top:4px;font-size:30px;line-height:1.1;font-weight:800;letter-spacing:-.03em}
  .hero strong.is-neg{color:#fda4af}
  .hero p{margin-top:6px;font-size:12px;color:rgba(255,255,255,.82)}
  .meter-row{margin-top:16px;display:flex;justify-content:space-between;gap:10px;font-size:11px;color:rgba(255,255,255,.75)}
  .meter-row b{color:#fff}
  .meter{margin-top:6px;height:8px;border-radius:999px;background:rgba(255,255,255,.14);overflow:hidden}
  .meter i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#34d399,#22d3ee)}
  .meter.is-warn i{background:linear-gradient(90deg,#fbbf24,#fb7185)}
  .flow{border:1px solid var(--line);border-radius:16px;padding:8px 16px}
  .flow-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:8px 0;border-bottom:1px dashed var(--line)}
  .flow-row:last-child{border-bottom:0}
  .flow-row span{display:flex;align-items:center;gap:8px;color:var(--ink-2)}
  .flow-row span i{width:18px;height:18px;border-radius:6px;display:grid;place-items:center;font-style:normal;font-size:12px;font-weight:800;background:var(--soft);color:var(--ink-3)}
  .flow-row b{font-weight:750;white-space:nowrap}
  .flow-row small{display:block;font-size:10.5px;color:var(--ink-3);text-align:right}
  .flow-row.is-total{padding-top:10px;border-top:1.5px solid var(--ink);border-bottom:0;margin-top:2px}
  .flow-row.is-total span{color:var(--ink);font-weight:700}
  .flow-row.is-total b{font-size:15px}
  .kpi-delta{display:block;font-size:10.5px;font-weight:600;color:var(--ink-3);text-align:right}
  .kpi-delta.is-good{color:var(--in)}.kpi-delta.is-bad{color:var(--out)}
  .is-in{color:var(--in)}.is-out{color:var(--out)}.is-brand{color:var(--brand)}
  /* Seções */
  section{padding:24px 40px 2px;break-inside:auto}
  .card,.summary,.insights,.hero,.flow,.goal,.cat-row,.crow,.day,.hist tr{break-inside:avoid}
  .card.ext{break-inside:auto}
  .sec-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px;break-after:avoid}
  h2{display:flex;align-items:center;gap:9px;font-size:14.5px;font-weight:750;letter-spacing:-.01em}
  .sec-n{display:inline-grid;place-items:center;min-width:26px;height:20px;padding:0 6px;border-radius:7px;font-size:10px;font-weight:800;letter-spacing:.04em;color:var(--brand);background:#f1efff}
  .sec-head > span{font-size:11px;color:var(--ink-3)}
  .card{border:1px solid var(--line);border-radius:16px;padding:16px 18px;background:#fff}
  .sub{margin:16px 0 8px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--ink-3)}
  /* Destaques */
  .insights{margin-top:14px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
  .insight{border-radius:14px;padding:12px 14px;background:var(--soft);min-width:0}
  .insight small{display:block;font-size:10px;font-weight:700;color:var(--ink-3);text-transform:uppercase;letter-spacing:.06em}
  .insight strong{display:block;margin-top:5px;font-size:14px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .insight span{display:block;margin-top:2px;font-size:11px;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .insight.is-bad strong{color:var(--out)}.insight.is-good strong{color:var(--in)}
  /* Gráfico */
  .chart svg{display:block;width:100%;height:auto}
  .legend{display:flex;flex-wrap:wrap;gap:16px;margin-top:6px;font-size:11px;color:var(--ink-2)}
  .legend span{display:inline-flex;align-items:center;gap:6px}
  .legend i{width:10px;height:10px;border-radius:3px}
  .hist-card{margin-top:10px;padding:6px 8px}
  .hist td,.hist th{padding:6px 10px}
  .hist tr.is-active td{background:#f6f4ff;font-weight:700}
  /* Categorias */
  .cats{display:grid;grid-template-columns:170px minmax(0,1fr);gap:22px;align-items:center}
  .cats svg{width:170px;height:170px;display:block}
  .cat-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(60px,1fr) 44px 96px;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid var(--soft)}
  .cat-row:last-child{border-bottom:0}
  .cat-name{display:flex;align-items:center;gap:8px;font-weight:600;min-width:0}
  .cat-name b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cat-name small{font-weight:500;color:var(--ink-3);font-size:10.5px;white-space:nowrap}
  .dot{display:inline-block;width:9px;height:9px;border-radius:3px;flex:none;margin-right:7px;vertical-align:middle}
  .cat-name .dot{margin:0}
  .bar{display:block;height:6px;border-radius:999px;background:var(--soft);overflow:hidden}
  .bar i{display:block;height:100%;border-radius:inherit}
  .cat-pct{text-align:right;color:var(--ink-3);font-size:11.5px}
  .cat-val{text-align:right;font-weight:700}
  /* Orçamentos */
  .goal{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 14px;padding:10px 0;align-items:center}
  .goal + .goal{border-top:1px solid var(--soft)}
  .goal-name{display:flex;align-items:center;gap:8px;font-weight:650;min-width:0}
  .goal-name b{font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .chip{font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap}
  .chip.ok{background:#dcfce7;color:#047857}.chip.warn{background:#fef3c7;color:#b45309}.chip.over{background:#ffe4e6;color:#be123c}
  .goal-vals{text-align:right;font-size:11.5px;color:var(--ink-2);white-space:nowrap}
  .goal-vals b{color:var(--ink)}
  .goal .bar{grid-column:1/-1}
  .goal-note{grid-column:1/-1;font-size:10.5px;color:var(--ink-3)}
  .goal-note.over{color:var(--out);font-weight:600}
  /* Compromissos */
  .commit{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
  .crow{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--soft)}
  .crow:last-child{border-bottom:0}
  .crow div{min-width:0}
  .crow strong{display:block;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .crow span{display:block;font-size:10.5px;color:var(--ink-3)}
  .crow em{font-style:normal;font-weight:750;white-space:nowrap}
  .crow.is-late span{color:var(--out);font-weight:600}
  .totline{display:flex;justify-content:space-between;gap:10px;margin-top:8px;padding-top:8px;border-top:1.5px solid var(--line);font-size:11.5px;color:var(--ink-2)}
  .totline b{color:var(--ink)}
  /* Tabelas */
  table{width:100%;border-collapse:separate;border-spacing:0;font-size:12px}
  thead{display:table-header-group}
  th{padding:9px 12px;text-align:left;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--ink-3);background:var(--soft)}
  th:first-child{border-radius:10px 0 0 10px}th:last-child{border-radius:0 10px 10px 0;text-align:right}
  th.r,td.r{text-align:right}
  td{padding:8px 12px;border-bottom:1px solid var(--soft);vertical-align:middle}
  tr{break-inside:avoid}
  tbody tr:last-child td{border-bottom:0}
  .c-desc{font-weight:600;max-width:330px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .c-desc small{margin-left:8px;font-size:9.5px;font-weight:600;color:var(--ink-3)}
  .c-cat{white-space:nowrap;color:var(--ink-2);width:180px}
  .c-val{text-align:right;font-weight:700;white-space:nowrap;width:120px}
  /* Extrato por dia */
  .day{break-inside:avoid;margin-top:12px}
  .day:first-of-type{margin-top:0}
  .day-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:7px 12px;border-radius:10px;background:var(--soft)}
  .day-head b{font-size:11.5px;font-weight:700}
  .day-head span{font-size:10.5px;color:var(--ink-3);white-space:nowrap}
  .day-head span em{font-style:normal;font-weight:700}
  .day table{table-layout:fixed}
  .day table td{padding:7px 12px}
  .day .c-desc{max-width:none}
  .ext-start,.ext-end{display:flex;justify-content:space-between;gap:12px;padding:10px 12px;font-size:12px;color:var(--ink-2)}
  .ext-start{border-bottom:1px dashed var(--line);margin-bottom:12px}
  .ext-end{margin-top:12px;border-top:1.5px solid var(--ink);font-weight:700;color:var(--ink)}
  /* Rodapé */
  .foot{margin-top:26px;padding:16px 40px 26px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:10.5px;color:var(--ink-3);border-top:1px solid var(--line)}
  .foot b{color:var(--ink-2)}
  @media (max-width:720px){
    .sheet{margin:0;border-radius:0}
    .head,section,.foot{padding-left:18px;padding-right:18px}
    .head-row{flex-direction:column;gap:14px}
    .doc{text-align:left}.doc p{justify-content:flex-start}
    .summary,.commit{grid-template-columns:1fr}
    .insights{grid-template-columns:repeat(2,minmax(0,1fr))}
    .cats{grid-template-columns:1fr;justify-items:center}
    .cats > div{width:100%}
    .cats > div:first-child{display:grid;place-items:center}
    .cat-row{grid-template-columns:minmax(0,1fr) 40px 86px}
    .cat-row .bar{display:none}
    .c-cat{display:none}
    .c-desc{max-width:190px}
    .hist .h-saldo{display:none}
  }
  @page{size:A4;margin:12mm 11mm 14mm}
  @media print{
    html{background:#fff}
    body{-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:11.5px}
    .actions{display:none}
    .sheet{margin:0;max-width:none;border-radius:0;box-shadow:none;overflow:visible}
    .head,section,.foot{padding-left:2px;padding-right:2px}
    .head{padding-top:0}
    .foot{display:none}
    .head-row{flex-direction:row}.doc{text-align:right}.doc p{justify-content:flex-end}
    .summary{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr)}
    .commit{grid-template-columns:repeat(2,minmax(0,1fr))}
    .insights{grid-template-columns:repeat(4,minmax(0,1fr))}
    .cats{grid-template-columns:170px minmax(0,1fr);justify-items:stretch}
    .cat-row{grid-template-columns:minmax(0,1.3fr) minmax(60px,1fr) 44px 96px}
    .cat-row .bar{display:block}
    .c-cat{display:table-cell}
    .c-desc{max-width:330px}
    .hist .h-saldo{display:table-cell}
  }
</style>
</head>
<body>
<div class="actions">
  <button class="btn-primary" type="button" onclick="window.print()">Salvar como PDF</button>
  <button class="btn-ghost" type="button" onclick="window.close()">Fechar</button>
</div>
<main class="sheet">
  <header class="head">
    <div class="head-row">
      <div class="brand">${logo}<div><b>PulseNote</b><small>${esc(ownerName)} · ${esc(spaceName)}</small></div></div>
      <div class="doc">
        <small>Relatório financeiro</small>
        <h1>${esc(label)}</h1>
        <p><span class="status${isClosed ? " is-closed" : ""}">${isClosed ? "Mês fechado" : "Mês em aberto"}</span><span>${entries.length} ${entries.length === 1 ? "lançamento" : "lançamentos"} · gerado em ${esc(geradoEm)}</span></p>
      </div>
    </div>
    <div class="rule"></div>
  </header>

  <section>
    ${secHead(nextSec(), "Resumo do mês")}
    <div class="summary">
      <div class="hero">
        <small>Saldo do mês</small>
        <strong class="${saldo < 0 ? "is-neg" : ""}">${esc(money(saldo))}</strong>
        <p>${esc(verdict)}</p>
        <div class="meter-row"><span>Da renda, ${isCurrent ? "já " : ""}foi usado <b>${usedRaw}%</b></span><span>${esc(money(despesas))} de ${esc(money(receitas))}</span></div>
        <div class="meter${usedRaw >= 90 ? " is-warn" : ""}"><i style="width:${usedPct}%"></i></div>
      </div>
      <div class="flow">
        <div class="flow-row"><span><i>=</i>Saldo vindo de ${esc(prev.lbl)}</span><b class="${carry < 0 ? "is-out" : ""}">${esc(money(carry))}</b></div>
        <div class="flow-row"><span><i>+</i>Receitas <small>(${countIn})</small></span><div><b class="is-in">${esc(money(receitas))}</b>${delta(receitas, prev.r, true)}</div></div>
        <div class="flow-row"><span><i>−</i>Despesas <small>(${countOut})</small></span><div><b class="is-out">${esc(money(despesas))}</b>${delta(despesas, prev.d, false)}</div></div>
        <div class="flow-row is-total"><span>${isClosed || !isCurrent ? "Saldo final" : "Saldo até agora"}</span><b class="${saldoFinal < 0 ? "is-out" : ""}">${esc(money(saldoFinal))}</b></div>
      </div>
    </div>
    <div class="sub">Destaques do mês</div>
    <div class="insights">
      ${insights.slice(0, 4).map((it) => `<div class="insight${it.tone ? ` is-${it.tone}` : ""}"><small>${esc(it.t)}</small><strong>${esc(it.v)}</strong><span>${esc(it.s)}</span></div>`).join("")}
    </div>
  </section>

  <section>
    ${secHead(nextSec(), "Evolução", "últimos 6 meses")}
    <div class="card chart">${chartSvg}
      <div class="legend"><span><i style="background:#10b981"></i>Receitas</span><span><i style="background:#f43f5e"></i>Despesas</span><span><i style="background:#f3f1ff;box-shadow:inset 0 0 0 1px #d9d4ff"></i>Mês do relatório</span></div>
    </div>
    <div class="card hist-card">
      <table class="hist">
        <thead><tr><th>Mês</th><th class="r">Receitas</th><th class="r">Despesas</th><th class="r h-saldo">Resultado</th></tr></thead>
        <tbody>${months6.map((m) => `<tr${m.mk === monthKey ? ' class="is-active"' : ""}><td>${esc(m.lbl)}</td><td class="r is-in">${esc(money(m.r))}</td><td class="r is-out">${esc(money(m.d))}</td><td class="r h-saldo ${m.r - m.d < 0 ? "is-out" : ""}">${esc(signed(m.r - m.d))}</td></tr>`).join("")}</tbody>
      </table>
    </div>
  </section>

  ${catList.length || inList.length ? `
  <section>
    ${secHead(nextSec(), "Para onde foi o dinheiro", `${catList.length} ${catList.length === 1 ? "categoria" : "categorias"} de despesa`)}
    ${catList.length ? `<div class="card cats">
      <div>${donutSvg}</div>
      <div>
        ${catList.slice(0, 10).map((c) => {
          const pct = despesas > 0 ? (c.total / despesas) * 100 : 0;
          return `<div class="cat-row">
            <span class="cat-name"><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.label)}</b><small>${c.count}×</small></span>
            <span class="bar"><i style="width:${Math.max(2, Math.round(pct))}%;background:${esc(c.color)}"></i></span>
            <span class="cat-pct">${pct.toFixed(0)}%</span>
            <span class="cat-val">${esc(money(c.total))}</span>
          </div>`;
        }).join("")}
        ${catList.length > 10 ? `<div class="cat-row"><span class="cat-name"><span class="dot" style="background:#cbd0e0"></span><b>Outras ${catList.length - 10}</b></span><span class="bar"></span><span class="cat-pct"></span><span class="cat-val">${esc(money(catList.slice(10).reduce((s, c) => s + c.total, 0)))}</span></div>` : ""}
      </div>
    </div>` : ""}
    ${inList.length ? `<div class="sub">De onde veio · receitas</div>
    <div class="card">
      ${inList.map((c) => {
        const pct = receitas > 0 ? (c.total / receitas) * 100 : 0;
        return `<div class="cat-row">
          <span class="cat-name"><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.label)}</b><small>${c.count}×</small></span>
          <span class="bar"><i style="width:${Math.max(2, Math.round(pct))}%;background:#10b981"></i></span>
          <span class="cat-pct">${pct.toFixed(0)}%</span>
          <span class="cat-val is-in">${esc(money(c.total))}</span>
        </div>`;
      }).join("")}
    </div>` : ""}
  </section>` : ""}

  ${goals.length ? `
  <section>
    ${secHead(nextSec(), "Orçamentos", `${goals.filter((g) => g.pct > 100).length} acima do limite · ${goals.filter((g) => g.pct >= 80 && g.pct <= 100).length} em atenção`)}
    <div class="card">
      ${goals.map((g) => {
        const color = g.pct > 100 ? "#e11d48" : g.pct >= 80 ? "#f59e0b" : "#10b981";
        const note = g.left >= 0 ? `Restam ${money(g.left)}` : `Passou ${money(Math.abs(g.left))} do limite`;
        return `<div class="goal">
          <span class="goal-name"><span class="dot" style="background:${esc(g.color)}"></span><b>${esc(g.name)}</b><span class="chip ${g.status.k}">${g.status.t}</span></span>
          <span class="goal-vals"><b>${esc(money(g.spent))}</b> de ${esc(money(g.limit))} · ${g.pct}%</span>
          <div class="bar"><i style="width:${Math.min(100, g.pct)}%;background:${color}"></i></div>
          <span class="goal-note${g.left < 0 ? " over" : ""}">${esc(note)}</span>
        </div>`;
      }).join("")}
    </div>
  </section>` : ""}

  ${recurrents.length || upcoming.length ? `
  <section>
    ${secHead(nextSec(), "Compromissos", recurrents.length ? `${esc(money(recurOut))} em contas fixas por mês` : "")}
    <div class="commit">
      ${recurrents.length ? `<div class="card">
        <div class="sub" style="margin-top:0">Contas fixas e recorrências</div>
        ${recurrents.slice(0, 12).map((r) => `<div class="crow"><div><strong>${esc(r.description || "Recorrente")}</strong><span>${esc(finCatName(r.categoryId))} · todo dia ${esc(String(r.day || "-"))}</span></div><em class="${r.type === "receita" ? "is-in" : "is-out"}">${r.type === "receita" ? "+" : "−"} ${esc(money(r.amount))}</em></div>`).join("")}
        <div class="totline"><span>Entradas fixas <b class="is-in">${esc(money(recurIn))}</b></span><span>Saídas fixas <b class="is-out">${esc(money(recurOut))}</b></span></div>
      </div>` : ""}
      ${upcoming.length ? `<div class="card">
        <div class="sub" style="margin-top:0">Próximos 30 dias</div>
        ${upcoming.map((it) => `<div class="crow${it.late ? " is-late" : ""}"><div><strong>${esc(it.description || "Conta")}</strong><span>${it.late ? `Venceu em ${esc(formatDate(it.date))}` : esc(formatDate(it.date))}</span></div><em class="${it.type === "receita" ? "is-in" : "is-out"}">${it.type === "receita" ? "+" : "−"} ${esc(money(it.amount))}</em></div>`).join("")}
      </div>` : ""}
    </div>
  </section>` : ""}

  <section class="flowing">
    ${secHead(nextSec(), "Extrato do mês", `${entries.length} ${entries.length === 1 ? "lançamento" : "lançamentos"} em ${days.length} ${days.length === 1 ? "dia" : "dias"}`)}
    <div class="card ext">
      <div class="ext-start"><span>Saldo inicial (vindo de ${esc(prev.lbl)})</span><b>${esc(money(carry))}</b></div>
      ${days.map((day) => `<div class="day">
        <div class="day-head"><b>${esc(dayTitle(day.date))}</b><span>no dia <em class="${day.net < 0 ? "is-out" : "is-in"}">${esc(signed(day.net))}</em> · saldo ${esc(money(day.balance))}</span></div>
        <table><tbody>${day.items.map(txRow).join("")}</tbody></table>
      </div>`).join("")}
      <div class="ext-end"><span>${isClosed || !isCurrent ? "Saldo final" : "Saldo até agora"}</span><span class="${saldoFinal < 0 ? "is-out" : ""}">${esc(money(saldoFinal))}</span></div>
    </div>
  </section>

  <footer class="foot">
    <span><b>PulseNote</b> · Relatório gerado em ${esc(geradoEm)}</span>
    <span>${esc(spaceName)} · ${esc(label)} · valores em reais (R$)</span>
  </footer>
</main>
<script>
  // Abre a janela de impressão já com a página pronta. O botão
  // "Salvar como PDF" repete a ação.
  window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 300); });
</script>
</body>
</html>`;

  const blob = new Blob([htmlContent], { type: "text/html" });
  const url  = URL.createObjectURL(blob);
  const win = window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  if (!win) {
    // Pop-up bloqueado (comum no app instalado e no iPhone): baixa o arquivo.
    const link = document.createElement("a");
    link.href = url;
    link.download = `PulseNote-relatorio-${monthKey}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast("Relatório baixado. Abra o arquivo e toque em Salvar como PDF.");
    return;
  }
  showToast("Relatório aberto. Escolha “Salvar como PDF” na janela de impressão.");
}

export {
  downloadXlsxReport, exportMonthReport,
};
