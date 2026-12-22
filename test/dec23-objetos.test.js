"use strict";
// Objeto na mão do Pulsinho, escolhido pelo título da próxima tarefa.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-objetos-")), "day-props.mjs");
  fs.writeFileSync(file, fs.readFileSync(path.join(__dirname, "..", "src/day-props.js"), "utf8"));
  return import(pathToFileURL(file).href);
};
const check = async (table, kind = "task") => {
  const { propFor } = await load();
  const wrong = [];
  for (const [id, titles] of Object.entries(table)) for (const title of titles) {
    const got = propFor({ title, kind });
    if (got !== id) wrong.push(`${title}: esperava ${id}, veio ${got}`);
  }
  assert.deepEqual(wrong, []);
};

test("títulos do dia a dia escolhem o objeto certo", () => check({
  mercado: ["Ir ao mercado", "Fazer compras do mês", "Comprar pão", "Passar na padaria", "Comprar leite e ovos", "supermercado com a Ana", "Feira de domingo", "Comprar carne", "Comprar roupa nova"],
  remedio: ["Tomar remédio", "Tomar vitamina D", "Comprar remédio", "Passar na farmácia", "Beber água", "Tomar 2 litros de água", "Antibiótico 8h", "Remédio do cachorro"],
  exercicio: ["Academia", "Treino de perna", "Correr 5 km", "Caminhada no parque", "Aula de pilates", "Jogar bola com os amigos", "Fazer exercícios", "Natação do Pedro", "Fazer atividade física"],
  estudo: ["Estudar para a prova", "Ler 20 páginas", "Aula de inglês", "Entregar TCC", "Trabalho da faculdade", "Lista de exercícios de física", "Buscar a Paula na escola", "Comprar livro de história", "Dever de casa com o Léo", "Exame da OAB", "Devolver livro na biblioteca"],
  telefone: ["Ligar para a mãe", "Ligar pro médico", "ligar pra dentista", "Responder a Ana no WhatsApp", "Mandar mensagem pro João", "Ligar Carlos", "Telefonar para o síndico", "Retornar ligação do banco", "Ligar para cliente"],
  dinheiro: ["Pagar conta de luz", "Boleto da internet", "Fatura do cartão", "Ir ao banco", "Pagar academia", "Pagar aluguel", "Pix para o Marcos", "Declarar imposto de renda", "IPTU", "Academia: pagar mensalidade", "Conta de água", "Pagar o dentista", "Receita Federal"],
  limpeza: ["Limpar a casa", "Faxina", "Lavar a louça", "Lavar roupa", "Tirar o lixo", "Arrumar o quarto", "Varrer o quintal", "Limpar a cozinha", "Passar roupa", "Organizar as gavetas"],
  cozinha: ["Fazer almoço", "Preparar o jantar", "Fazer bolo", "Cozinhar feijão", "Marmitas da semana", "Testar receita nova", "Almoço com a família", "Churrasco no domingo", "Fazer cachorro-quente", "Vitamina de banana", "Aula de culinária"],
  viagem: ["Fazer as malas", "Viagem para Natal", "Comprar passagem", "Renovar passaporte", "Voo 14h", "Reservar hotel", "Check-in online", "Arrumar a mala", "Comprar cartão de embarque"],
  trabalho: ["Reunião com a equipe", "Terminar relatório", "Treinar apresentação", "Enviar e-mail ao cliente", "Preparar slides", "Entrevista de emprego", "Entregar projeto", "Ler e-mails", "Entrega do relatório", "Plantão no hospital", "Consulta com advogado"],
  presente: ["Comprar presente da mãe", "Aniversário do Lucas", "Comprar bolo de aniversário", "Chá de bebê da Carla", "Festa da Júlia", "Casamento do Rafa", "Amigo secreto da firma"],
  pet: ["Passear com o cachorro", "Comprar ração", "Levar o gato ao veterinário", "Banho e tosa da Mel", "Dar banho no cachorro", "Consulta no veterinário", "Petshop"],
  planta: ["Regar as plantas", "Podar a roseira", "Cuidar da horta", "Plantar manjericão", "Cortar a grama"],
  carro: ["Lavar o carro", "Limpar o carro", "Trocar o óleo", "Abastecer", "Renovar CNH", "Levar moto na oficina", "Calibrar pneus", "Carta de motorista", "Aula de direção", "Fazer cópia da chave"],
  beleza: ["Cortar cabelo", "Fazer as unhas", "Barbearia 15h", "Manicure", "Lavar o cabelo", "Limpeza de pele", "Arrumar o cabelo"],
  consulta: ["Médico", "Consulta com dermatologista", "Dentista às 10h", "Exame de sangue", "Vacina da gripe", "Terapia", "Marcar consulta", "Levar a avó no posto de saúde", "Cartão de vacina", "Doar sangue", "Fisioterapia"],
  entrega: ["Ir aos Correios", "Buscar encomenda", "Enviar pacote", "Entrega da geladeira", "Devolver compra do Mercado Livre", "Mudança de apartamento", "Escrever carta"],
}));

test("armadilhas: pedaço de palavra ou outra expressão não engana", () => check({
  tarefa: [
    "Ver a Paula", "Encontrar o corretor", "Tomar banho", "Contar os votos", "Contato do Zé",
    "Apagar fotos", "Entre em contato", "Desligar o alarme", "Ligar a máquina", "Ligar o ar-condicionado", "Correr atrás dos documentos",
    "Tomar conta do sobrinho", "Dar conta de tudo", "Pregar o quadro", "Carregar a bateria", "Resolver na segunda-feira", "Organizar na sexta-feira",
    "Estar presente na votação", "Prova do vestido", "Planta baixa do apartamento", "Caminhão", "Trocar vaso sanitário", "Mudança de horário",
    "Garrafa PET", "Aprovar a arte", "Livre", "Descartar pilhas", "Catálogo", "Educação", "Barbante", "Jogar cartas", "Passagem de som",
  ],
  trabalho: ["Modelar banco de dados", "Conferir banco de horas", "Pesquisa de mercado", "Reunião na segunda-feira", "Limpar caixa de entrada", "Cartão de visita"],
  estudo: ["Aula da Paula", "Feira de ciências", "Feira do livro", "Trabalho de história"],
  telefone: ["Ligar para o corretor na terça-feira"],
  dinheiro: ["Contas da casa", "Depositar em conta"],
}));

test("maiúsculas, acentos, pontuação e espaços não mudam a escolha", () => check({
  remedio: ["TOMAR REMÉDIO!!!", "tomar remedio", "  Tomar   remédio  ", "tomar reme\u0301dio", "(remédio)"],
  trabalho: ["REUNIÃO", "reuniao", "E-mail", "email"],
  limpeza: ["lavar louça", "LAVAR LOUCA"],
}));

test("conta a pagar é sempre dinheiro; sem palavra conhecida vale o tipo", async () => {
  const { propFor } = await load();
  for (const title of ["Academia", "Escola da Bia", "Mercado", "", undefined]) assert.equal(propFor({ title, kind: "bill" }), "dinheiro");
  for (const title of ["", "   ", undefined, null, 42, {}, "Resolver aquilo", "🎉", "constructor", "__proto__"]) {
    assert.equal(propFor({ title, kind: "task" }), "tarefa");
    assert.equal(propFor({ title, kind: "overdue" }), "tarefa");
    assert.equal(propFor({ title, kind: "event" }), "evento");
  }
  assert.equal(propFor(), "tarefa");
  assert.equal(propFor({}), "tarefa");
  assert.equal(propFor({ title: "Dentista", kind: "event" }), "consulta");
  assert.equal(propFor({ title: "Dentista", kind: "overdue" }), "consulta");
});

test("nada de lookbehind: iPhone antigo não carregaria o arquivo", () => {
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", "src/day-props.js"), "utf8"), /\(\?<[=!]/);
});

test("todo objeto desenha, com a mão por cima e sem id nem texto", async () => {
  const { PROP_NAMES, propSvg } = await load();
  assert.equal(PROP_NAMES.length, 19);
  assert.equal(new Set(PROP_NAMES.map(propSvg)).size, PROP_NAMES.length);
  for (const id of PROP_NAMES) {
    const svg = propSvg(id);
    assert.match(svg, /^<g class="sky-prop">.*<circle cx="4" cy="31" r="3\.600" fill="#8fd3ec"\/><\/g>$/, id);
    assert.doesNotMatch(svg, /undefined|NaN|\bid=|url\(|href|<text|<image|\n/, id);
    assert.equal(svg.match(/<g\b/g).length, svg.match(/<\/g>/g).length, id);
  }
  for (const bad of ["", "nada", undefined, null, "constructor", "toString"]) assert.equal(propSvg(bad), "");
});
