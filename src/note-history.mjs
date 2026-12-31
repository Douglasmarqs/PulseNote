// Desfazer/refazer da nota aberta (como as setas do Notas do iPhone).
// Só a lógica da pilha, sem tela: cada passo guarda a nota inteira
// ({ title, html, text, checklist, caret }) e o app aplica o que voltar.
//
// Teclas seguidas viram um passo só: um toque em "Desfazer" devolve o trecho
// apagado inteiro, não letra por letra. Escrever e apagar nunca se misturam.

const GROUP_PAUSE = 900; // ms parado = começa outro passo
const GROUP_MAX = 6000; // escrita sem pausa: no máximo 6 s por passo
const COMMAND_GAP = 120; // um botão de formatação pode disparar vários eventos
const MAX_STEPS = 200;
const MAX_CHARS = 4_000_000;

const plain = (value) => String(value || "").replace(/\u200B/g, "");
const sizeOf = (step) => step.title.length + step.html.length + step.text.length + step.checklist.length;
const itemCount = (step) => JSON.parse(step.checklist).length;
const same = (a, b) => a.title === b.title && plain(a.html) === plain(b.html) && a.checklist === b.checklist;

function changeKind(before, after) {
  if (before.checklist !== after.checklist) {
    // Editar o texto de um item agrupa como o texto da nota; incluir, tirar,
    // marcar ou mudar a quantidade é sempre um passo próprio.
    const items = (step) => JSON.parse(step.checklist).map((item) => (typeof item === "string" ? { text: item } : item));
    const shape = (list) => JSON.stringify(list.map(({ text, ...rest }) => rest));
    const [a, b] = [items(before), items(after)];
    if (shape(a) !== shape(b)) return "item";
    return after.checklist.length < before.checklist.length ? "item:erase" : "item:write";
  }
  const field = before.title !== after.title ? "title" : "text";
  const delta = field === "title" ? after.title.length - before.title.length : plain(after.text).length - plain(before.text).length;
  return `${field}:${delta > 0 ? "write" : delta < 0 ? "erase" : "format"}`;
}

export function createNoteHistory(initial) {
  let steps = [initial];
  let index = 0;
  let group = null; // { kind, startedAt, at }

  return {
    get canUndo() { return index > 0; },
    get canRedo() { return index < steps.length - 1; },
    get current() { return steps[index]; },

    // Devolve true quando algo mudou de verdade.
    // own: a mudança é um passo só dela (colar, inserir link).
    record(next, now = Date.now(), { own = false } = {}) {
      const current = steps[index];
      if (same(current, next)) {
        steps[index] = { ...current, caret: next.caret ?? current.caret };
        return false;
      }
      const kind = changeKind(current, next);
      const pause = group ? now - group.at : Infinity;
      const last = !own && index > 0 && index === steps.length - 1;
      const joins = last && kind !== "item" && group?.kind === kind && (
        kind.endsWith(":erase") ? pause < GROUP_PAUSE
          : kind.endsWith(":format") ? pause < COMMAND_GAP
            : pause < GROUP_PAUSE && now - group.startedAt < GROUP_MAX);
      // Apagou o item letra por letra até o fim: a saída dele da lista é o
      // fim do mesmo gesto, não outro passo.
      const emptied = last && kind === "item" && group?.kind === "item:erase" && pause < GROUP_PAUSE && itemCount(next) === itemCount(current) - 1;
      if (joins || emptied) {
        steps[index] = next;
        if (emptied) group = null;
        else group.at = now;
        return true;
      }
      steps = [...steps.slice(0, index + 1), next];
      let total = steps.reduce((sum, step) => sum + sizeOf(step), 0);
      while (steps.length > 2 && (steps.length > MAX_STEPS || total > MAX_CHARS)) total -= sizeOf(steps.shift());
      index = steps.length - 1;
      group = own ? null : { kind, startedAt: now, at: now };
      return true;
    },

    // O mesmo conteúdo escrito de outro jeito (HTML limpo ao mostrar, título
    // automático): corrige o passo atual sem criar outro.
    rebase(patch) {
      steps[index] = { ...steps[index], ...patch };
    },
    // O checklist mudou por fora (outro aparelho): desfazer não pode apagar
    // isso, então ele passa a valer em todos os passos.
    adoptChecklist(checklist) {
      const now = { ...steps[index], checklist };
      const kept = [];
      let position = 0;
      steps.forEach((step, i) => {
        const next = i === index ? now : { ...step, checklist };
        if (kept.length && same(kept.at(-1), next)) kept[kept.length - 1] = next;
        else kept.push(next);
        if (i === index) position = kept.length - 1;
      });
      steps = kept;
      index = position;
      group = null;
    },

    undo() {
      if (index === 0) return null;
      index -= 1;
      group = null;
      return steps[index];
    },
    redo() {
      if (index >= steps.length - 1) return null;
      index += 1;
      group = null;
      return steps[index];
    },
  };
}
