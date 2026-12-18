// Notas trancadas (cofre do app — src/note-vault.js): o conteúdo fica
// cifrado no aparelho e o servidor só recebe título/pasta. Este módulo é o
// ponto único para a IA, o WhatsApp e as sugestões tratarem essas notas:
// podem citar o título ("está trancada"), mas nunca buscar no conteúdo,
// editar, apagar, nem acrescentar itens.

function isLockedNote(note) {
  return Boolean(note && typeof note === "object" && note.locked);
}

// Notas que a IA pode ler/alterar.
function readableNotes(notes) {
  return (Array.isArray(notes) ? notes : []).filter((note) => note && !isLockedNote(note));
}

// Títulos das trancadas, só para a IA saber que existem.
function lockedNoteTitles(notes, limit = 15) {
  return (Array.isArray(notes) ? notes : [])
    .filter(isLockedNote)
    .slice(0, limit)
    .map((note) => String(note.title || "Nota sem título").slice(0, 80));
}

const LOCKED_NOTE_REPLY = "Essa nota está trancada com a senha das notas 🔒 — por segurança eu não consigo ver nem mudar o conteúdo dela. Abra no app e destranque para ver.";

module.exports = { isLockedNote, readableNotes, lockedNoteTitles, LOCKED_NOTE_REPLY };
