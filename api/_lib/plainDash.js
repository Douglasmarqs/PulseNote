"use strict";

// Texto que a pessoa lê não leva travessão: soa artificial e é a marca mais
// comum de texto gerado por IA. Os textos fixos já foram escritos sem; isto
// cobre o que a IA gera na hora (respostas do Pulsinho, pesquisas) e qualquer
// mensagem que sai pelo WhatsApp.
function withoutDashes(text) {
  return String(text ?? "")
    .replace(/^([ \t]*)[—–][ \t]+/gm, "$1• ")
    .replace(/[ \t]+—[ \t]*(?=[,.;:!?)]|$)/gm, "")
    .replace(/[ \t]+—[ \t]+/g, ", ")
    .replace(/(\S)—[ \t]+/g, "$1, ")
    .replace(/(\S)[ \t]+–[ \t]+(?=\S)/g, "$1, ");
}

module.exports = { withoutDashes };
