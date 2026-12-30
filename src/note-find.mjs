// Buscar dentro de uma nota. Só leitura: nada aqui altera o conteúdo.

// Sem acento e em minúscula, mantendo o tamanho: a posição encontrada no
// texto simplificado vale também no original.
export function foldText(value) {
  let out = "";
  const text = String(value ?? "");
  for (let i = 0; i < text.length; i += 1) {
    const plain = text[i].normalize("NFD")[0].toLowerCase();
    out += plain.length === 1 ? plain : text[i];
  }
  return out;
}

// Trechos [início, fim] em que a busca aparece, sem sobreposição.
export function findSpans(text, query) {
  const q = foldText(String(query ?? "").normalize("NFC").trim());
  if (!q) return [];
  const base = foldText(text);
  const spans = [];
  for (let at = base.indexOf(q); at !== -1; at = base.indexOf(q, at + q.length)) spans.push([at, at + q.length]);
  return spans;
}

const BREAKS = /^(BR|DIV|P|LI|UL|OL)$/;
// Trechos do editor como Range. Uma palavra com metade em negrito conta como
// uma só; linhas diferentes nunca se juntam.
export function findRanges(root, query) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 5); // elementos + textos
  const parts = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3) { parts.push({ node, start: text.length }); text += node.data; }
    else if (BREAKS.test(node.tagName)) text += "\n";
  }
  const partAt = (offset) => parts.findLast((part) => part.start <= offset);
  return findSpans(text, query).map(([start, end]) => {
    const range = doc.createRange();
    const from = partAt(start);
    const to = partAt(end - 1);
    range.setStart(from.node, start - from.start);
    range.setEnd(to.node, end - to.start);
    return range;
  });
}
