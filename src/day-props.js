// Objeto na mão esquerda do Pulsinho, conforme a próxima tarefa do dia:
// "ir ao mercado" vira sacola, "tomar remédio" vira copo d'água...
// O título só escolhe o desenho; nada dele entra no SVG.

// ── Escolha pelo título ────────────────────────────────────────────
// Sempre palavra inteira, sem acento e em minúsculas. Vence o maior peso;
// no empate, o que aparece primeiro ("ligar para o médico" é telefone).
// 3 = expressão que decide sozinha, 2 = palavra clara, 1 = só na falta de outra.
const RULES = {
  mercado: {
    2: "(?:super|hiper)?mercados?|mercadinho|compras|padaria|acougue|hortifruti|sacolao|quitanda|cesta basica",
    1: "comprar|feira|pao|paes|leite|ovos?|frutas?|verduras?|legumes|arroz|feijao|carnes?|queijo|shopping|loja",
  },
  remedio: {
    3: "(?:tomar|beber) (?:mais )?(?:\\d+ (?:litros?|copos?) de )?agua",
    2: "remedios?|remedinho|medicamentos?|medicacao|comprimidos?|antibioticos?|anti ?inflamatorio|anticoncepcional|pilulas?|vitaminas?|suplementos?|insulina|xarope|colirio|pomada|farmacia|drogaria|dipirona|paracetamol|ibuprofeno|losartana",
  },
  exercicio: {
    3: "atividades? fisicas?|educacao fisica|jogar bola|tenis de mesa",
    2: "academia|treinos?|correr|corrida|caminhada|caminhar|musculacao|malhar|ginastica|pilates|yoga|ioga|natacao|nadar|futebol|futsal|volei|basquete|beach tennis|pedalar|pedal|bike|bicicleta|crossfit|funcional|alongamento|alongar|zumba|spinning|muay thai|jiu jitsu|judo|karate|boxe|ballet|bale|danca|trilha|personal",
    1: "exercicios?|treinar|tenis",
  },
  estudo: {
    3: "listas? de exercicios|exame (?:da oab|de ingles|de proficiencia|final)|feira de ciencias|jardim de infancia|dever(?:es)? de casa|fazer (?:o )?dever|tarefa de casa|trabalho d[ae] (?:escola|historia|geografia|biologia|quimica|fisica|filosofia|sociologia)",
    2: "estudar|estudos?|ler|leitura|livros?|apostila|provas?|escola|escolar|colegio|faculdade|universidade|vestibular|enem|tcc|monografia|redacao|licao|licoes|seminario|simulado|matricula|biblioteca|concurso|matematica|portugues|ingles|espanhol|palestra",
    1: "aulas?|cursos?",
  },
  telefone: {
    3: "ligar (?:de volta )?(?:para|pra|pro|pros|pras|ao|aos)|telefonar|retornar (?:a )?(?:ligacao|chamada)",
    2: "ligar|ligue|ligacao|ligacoes|telefonema|video ?chamada|chamada de video|mensagem|mensagens|whatsapp|whats|zap|sms",
    1: "telefones?|celular|chamada|responder|avisar|falar com",
  },
  dinheiro: {
    3: "pagar|pague|pagamentos?|boletos?|faturas?|pix|chave pix|receita federal|imposto de renda|caixa economica|nota fiscal|mercado financeiro",
    2: "contas?|bancos?|bancari[oa]|dinheiro|aluguel|impostos?|iptu|ipva|fgts|inss|salario|sacar|saque|depositar|deposito|cobrar|cobranca|parcelas?|emprestimo|financiamento|orcamento|investir|investimentos?|poupanca|dividas?|mensalidade|reembolso|saldo|cheque|cartao de credito|extrato|contador|contadora",
    1: "cartao|transferencia|condominio",
  },
  limpeza: {
    3: "(?:arrumar|organizar) (?:o |a |os |as )?(?:meu |minha )?(?:casa|quarto|cama|cozinha|sala|banheiro|armarios?|gavetas?|guarda roupa|closet|garagem|bagunca)",
    2: "limpar|limpeza|faxina|faxinar|diarista|varrer|aspirar|aspirador|passar (?:um )?pano|lavar (?:a |as |o )?(?:loucas?|roupas?|banheiro|quintal)|(?:passar|estender|recolher|dobrar|guardar) (?:a |as )?roupas?|lavanderia|lixo|reciclagem|desinfetar",
    1: "lavar|loucas",
  },
  cozinha: {
    3: "cachorro quente|livro de receitas|vitamina de (?:banana|abacate|morango|mamao|frutas?)",
    2: "cozinhar|almocar|almoco|jantar|jantinha|ceia|churrasco|marmitas?|assar|fritar|descongelar|culinaria|gastronomia|restaurante|cafe da manha|fazer (?:o |a |um |uma )?(?:comida|arroz|feijao|bolo|pao|sopa|macarrao|lasanha|sobremesa|doce|molho|torta|carne|lanche)",
    1: "cozinha|receitas?|bolo|comida|pizza|lanche",
  },
  viagem: {
    3: "cartao de embarque|visto (?:americano|de turista|de viagem|do passaporte)|pacote de viagem",
    2: "viagem|viagens|viajar|malas?|aeroporto|voo|passagem|passagens|passaporte|embarque|embarcar|rodoviaria|hotel|pousada|hospedagem|airbnb|ferias|turismo",
    1: "praia|check in|mochila",
  },
  trabalho: {
    3: "banco de (?:dados|horas)|carta de apresentacao|cartao de visitas?|(?:pesquisa|analise|estudo) de mercado|mercado de trabalho|(?:ler|limpar) (?:os |a )?(?:e ?mails?|caixa de entrada)|passagem de turno|mala direta",
    2: "reuniao|reunioes|relatorios?|apresentacao|apresentacoes|planilhas?|e ?mails?|entrevista|escritorio|trabalhar|expediente|plantao|clientes?|fornecedor(?:es)?|proposta|contratos?|curriculo|slides|chefe|equipe|briefing|sprint|deploy|treinamento|consultoria|advogad[oa]|cartorio|meeting|daily|call",
    "1.5": "trabalho|projetos?",
  },
  presente: {
    3: "aniversarios?|niver|presentes?|presentear|amigo (?:secreto|oculto)|cha (?:de|da) (?:bebe|panela|fraldas?|casa nova|revelacao)|salao de festas?",
    2: "casamento|formatura|buque|lembrancinhas?|parabenizar|dar (?:os )?parabens",
    1: "festas?|natal|embrulhar",
  },
  pet: {
    3: "banho e tosa|clinica veterinaria|dar banho n[oa] (?:cachorr[oa]|gat[oa]|cao|pet|dog)",
    2: "cachorr(?:o|a|os|as|inho|inha)|cao|caes|cadela|dog|doguinho|gat(?:o|a|os|as|inho|inha)|pets?|pet ?shop|racao|veterinari[oa]|vet|tosa|coleira|aquario|hamster",
  },
  planta: {
    2: "plantas?|plantinhas?|plantar|regar|aguar|horta|jardinagem|podar|adubo|adubar|mudas|suculentas?|orquideas?|flores|samambaia|cortar (?:a )?grama",
    1: "jardim|vasos?",
  },
  carro: {
    3: "(?:lavar|limpar) (?:o |a )?(?:carro|moto)|carta de motorista|carteira de (?:motorista|habilitacao)|(?:aula|prova|exame) de direcao|trocar (?:o )?oleo|troca de oleo|lava (?:jato|rapido)",
    2: "carros?|moto|motocicleta|oficina mecanica|mecanico|gasolina|abastecer|etanol|pneus?|cnh|detran|auto ?escola|estacionamento|licenciamento",
    1: "oficina|chaves?|vistoria|dirigir",
  },
  beleza: {
    3: "limpeza de pele|salao de beleza|corte de cabelo",
    2: "cabelos?|cabeleireir[oa]|barbeiro|barbearia|barba|unhas?|manicure|pedicure|sobrancelhas?|depilacao|depilar|maquiagem|estetica|esteticista|massagem|skincare",
    1: "salao",
  },
  consulta: {
    3: "posto de saude|cartao de vacina(?:cao)?|receita medica|banco de sangue|doar sangue|pronto socorro|limpeza (?:dental|dentaria|dos dentes|nos dentes)|plano de saude",
    2: "medic[oa]s?|dentista|ortodontista|exames?|hospital|vacinas?|vacinar|vacinacao|psicolog[oa]|psiquiatra|terapia|terapeuta|fisioterapia|fisioterapeuta|fisio|nutricionista|pediatra|ginecologista|obstetra|cardiologista|dermatologista|dermato|oftalmologista|oftalmo|oculista|ortopedista|urologista|neurologista|otorrino|cirurgia|ultrassom|raio x|ressonancia|check up|pre natal",
    1: "consultas?|clinica|laboratorio|dra?",
  },
  entrega: {
    3: "mercado livre|(?:dia d[ae]|fazer (?:a )?|caixas? (?:de|da|para) |caminhao (?:de|da) )mudanca|mudanca de (?:casa|apartamento|ape)",
    2: "correios?|encomendas?|sedex|cartas?|motoboy|shopee|amazon|rastrear",
    1: "entregas?|entregar|pacotes?|devolver|devolucao",
  },
};

// Expressões que enganam: saem do título antes da busca.
const TRAPS = [
  "(?:segunda|terca|quarta|quinta|sexta)s? feiras?",
  "(?:tomar|tomando|dar|levar em|se dar|fazer de) conta", "por conta",
  "(?:estar|estarei|esta|estou|ficar|ser|me fazer|se fazer) presentes?",
  "correr atras", "garrafas? pet", "vasos? sanitarios?", "ligacao eletrica",
  "ligar (?:o|a|os|as)", "planta (?:baixa|da casa|do apartamento|eletrica)",
  "prova (?:de|do|da) (?:roupas?|vestido|terno|bolo|fantasia)",
  "jogar cartas", "passagem de som", "cartas de baralho", "trilha sonora",
];

// Sem "lookbehind": iPhone antigo não entende e o arquivo nem carregaria.
const words = (source) => new RegExp(` (?:${source})(?= )`);
const MATCHERS = Object.entries(RULES).flatMap(([id, levels]) => Object.entries(levels).map(([weight, source]) => ({ id, weight: Number(weight), find: words(source) })));
const TRAP = new RegExp(` (?:${TRAPS.join("|")})(?= )`, "g");

const normalize = (title) => ` ${typeof title === "string" ? title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : ""} `;

// kind: "event" | "task" | "overdue" | "bill".
export function propFor({ title, kind } = {}) {
  if (kind === "bill") return "dinheiro";
  const text = normalize(title).replace(TRAP, " -");
  let best = null;
  for (const { id, weight, find } of MATCHERS) {
    const at = text.search(find);
    if (at < 0) continue;
    if (!best || weight > best.weight || (weight === best.weight && at < best.at)) best = { id, weight, at };
  }
  return best ? best.id : kind === "event" ? "evento" : "tarefa";
}

// ── Desenhos ───────────────────────────────────────────────────────
// Mesmas coordenadas do Pulsinho (0 a 48), à esquerda do corpo. Na tela
// cada objeto tem uns 28 px: silhueta cheia, poucas cores, nada fino.
const PROPS = {
  mercado: `<path d="M-19 21L-13 3" stroke="#ffd98a" stroke-width="7" stroke-linecap="round"/><circle cx="-6" cy="13" r="7" fill="#3fbf74"/><circle cx="0" cy="17" r="6" fill="#3fbf74"/><circle cx="-9" cy="18" r="6" fill="#f0564f"/><path d="M-24 21H5L4 46H-23z" fill="#d99a5b"/><path d="M-24 21l3.600 4 3.600-4 3.600 4 3.700-4 3.600 4 3.600-4 3.700 4 3.600-4v7H-24z" fill="#f3c48e"/>`,
  remedio: `<path d="M-15 10H7L4 44H-12z" fill="#fff"/><path d="M-11.300 20H3.300L1.200 40.500H-9.200z" fill="#2fb4ea"/><g transform="rotate(-38 -17 38)"><path d="M-17 32.500h-5.500a5.500 5.500 0 000 11h5.500z" fill="#f0564f"/><path d="M-17 32.500h5.500a5.500 5.500 0 010 11H-17z" fill="#ffc53d"/></g>`,
  exercicio: `<g transform="rotate(-24 -9 28)"><path d="M-22 28H4" stroke="#fff" stroke-width="5"/><rect x="-27" y="22" width="6" height="12" rx="2" fill="#ffc53d"/><rect x="-22" y="16" width="8" height="24" rx="3" fill="#f0564f"/><rect x="-4" y="16" width="8" height="24" rx="3" fill="#f0564f"/><rect x="3" y="22" width="6" height="12" rx="2" fill="#ffc53d"/></g>`,
  estudo: `<path d="M-27 15H7V42H-27z" fill="#f0564f"/><path d="M-10 17Q-16 11-24 12V37Q-16 36-10 40-4 36 4 37V12Q-4 11-10 17z" fill="#fff"/><path d="M-10 17V40" stroke="#1b2350" stroke-width="2"/><path d="M-20 20h5M-20 27h5M-5 20h5M-5 27h5" stroke="#8fa6d8" stroke-width="2.600" stroke-linecap="round"/>`,
  telefone: `<rect x="-21" y="5" width="25" height="41" rx="5" fill="#fff"/><rect x="-18" y="9" width="19" height="30" rx="2" fill="#3fbf74"/><path d="M-14 18q0 12 12 13l1-5-4.500-2-2 2q-3-1.500-4-4.500l2-2-2-4.500z" fill="#fff"/><circle cx="-8.500" cy="42.500" r="1.800" fill="#1b2350"/>`,
  dinheiro: `<g transform="rotate(-10 -9 24)"><rect x="-26" y="12" width="33" height="21" rx="3" fill="#3fbf74"/><rect x="-23" y="15" width="27" height="15" rx="2" fill="#bff0cf"/><circle cx="-9.500" cy="22.500" r="5.500" fill="#3fbf74"/></g><circle cx="-15" cy="37" r="9" fill="#ffc53d"/><circle cx="-15" cy="37" r="5" fill="#e09a12"/>`,
  limpeza: `<g transform="rotate(14 -7 32)"><path d="M-7 1V28" stroke="#d98a3d" stroke-width="4.500" stroke-linecap="round"/><path d="M-15 32H1L6 48H-20z" fill="#ffc53d"/><path d="M-11 40l-1.500 8M-3 40l1.500 8" stroke="#e09a12" stroke-width="2.600"/><rect x="-17" y="26" width="20" height="8" rx="2.500" fill="#f0564f"/></g>`,
  cozinha: `<path d="M-27 27h5M2 27h5" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M-23 18H3V37q0 8-8 8H-15q-8 0-8-8z" fill="#f0564f"/><path d="M-24 19Q-22 10-10 10T4 19z" fill="#ffc53d"/><circle cx="-10" cy="8" r="3.500" fill="#fff"/><path d="M-17 27v8" stroke="#ff9a8c" stroke-width="3.500" stroke-linecap="round"/>`,
  viagem: `<path d="M-16 18V9h12v9" fill="none" stroke="#fff" stroke-width="3.600" stroke-linejoin="round"/><rect x="-26" y="16" width="32" height="27" rx="5" fill="#ff8a5c"/><path d="M-19 16h5v27h-5zM-6 16h5v27h-5z" fill="#ffe08a"/><circle cx="-18" cy="45" r="3" fill="#fff"/><circle cx="-2" cy="45" r="3" fill="#fff"/>`,
  trabalho: `<rect x="-24" y="11" width="28" height="23" rx="3" fill="#fff"/><rect x="-21" y="14" width="22" height="17" rx="1" fill="#1b2350"/><path d="M-16 28v-5M-10 28V18M-4 28v-8" stroke="#ffc53d" stroke-width="4"/><path d="M-27 35H7l-3 6H-24z" fill="#c3cfec"/>`,
  presente: `<rect x="-24" y="23" width="28" height="22" rx="2.500" fill="#f0564f"/><rect x="-26" y="16" width="32" height="9" rx="2.500" fill="#ff7a6e"/><path d="M-13 16h6v29h-6z" fill="#ffc53d"/><path d="M-10 16Q-24 14-20 7-15 3-10 16-5 3 0 7 4 14-10 16z" fill="#ffc53d"/>`,
  pet: `<path d="M-19 14L-3 22" stroke="#9fb1dc" stroke-width="7"/><path d="M-19 12L-3 20" stroke="#fff" stroke-width="7"/><g fill="#9fb1dc"><circle cx="-23" cy="16.500" r="5"/><circle cx="1" cy="18" r="5"/></g><g fill="#fff"><circle cx="-20.500" cy="8" r="5"/><circle cx="-23" cy="14.500" r="5"/><circle cx="1" cy="16" r="5"/><circle cx="-1" cy="23" r="5"/></g><path d="M-22 26H4l4 18H-26z" fill="#f0564f"/><g fill="#fff"><ellipse cx="-9" cy="39" rx="4.500" ry="3.500"/><circle cx="-14.500" cy="34.500" r="2"/><circle cx="-9" cy="32" r="2"/><circle cx="-3.500" cy="34.500" r="2"/></g>`,
  planta: `<path d="M-12 39L-21 21" stroke="#ffc53d" stroke-width="5" stroke-linecap="round"/><path d="M-25.500 22l8.500-6" stroke="#ff8a5c" stroke-width="5.500" stroke-linecap="round"/><path d="M0 24q8-2 7 7t-8 9" fill="none" stroke="#ff8a5c" stroke-width="4"/><path d="M-14 21H2l2 24H-16z" fill="#ffc53d"/><path d="M-14.500 26H2.500l.5 5H-15z" fill="#ff8a5c"/>`,
  carro: `<path d="M-19 25Q-17 13-11 13H-3Q3 13 5 25z" fill="#f0564f"/><rect x="-27" y="23" width="35" height="14" rx="5" fill="#f0564f"/><path d="M-14 24q1-7 4-7h1v7zM-6 17h3q3 0 4 7h-7z" fill="#dff4ff"/><circle cx="-18" cy="37" r="5.500" fill="#1b2350" stroke="#fff" stroke-width="2.500"/><circle cx="0" cy="37" r="5.500" fill="#1b2350" stroke="#fff" stroke-width="2.500"/>`,
  beleza: `<path d="M-18 30L0 6" stroke="#9fb1dc" stroke-width="5.500" stroke-linecap="round"/><path d="M-2 30L-20 6" stroke="#fff" stroke-width="5.500" stroke-linecap="round"/><circle cx="-19" cy="37" r="6" fill="none" stroke="#f0564f" stroke-width="4.500"/><circle cx="-1" cy="37" r="6" fill="none" stroke="#f0564f" stroke-width="4.500"/><circle cx="-10" cy="19.500" r="2.200" fill="#1b2350"/>`,
  consulta: `<path d="M-16 17v-7h12v7" fill="none" stroke="#f0564f" stroke-width="4" stroke-linejoin="round"/><rect x="-26" y="16" width="32" height="28" rx="5" fill="#fff"/><path d="M-13 21h6v6h6v6h-6v6h-6v-6h-6v-6h6z" fill="#f0564f"/>`,
  entrega: `<path d="M-26 18L-10 11 6 18V38L-10 46-26 38z" fill="#d99a5b"/><path d="M-26 18L-10 25 6 18-10 11z" fill="#f3c48e"/><path d="M-10 25L6 18V38L-10 46z" fill="#b87840"/><path d="M-20 15.500L-4 22.500V29l4-2V20.500L-15.500 13.500z" fill="#fff"/>`,
  tarefa: `<rect x="-24" y="9" width="29" height="37" rx="4" fill="#ff8a5c"/><rect x="-20" y="14" width="21" height="28" rx="1.500" fill="#fff"/><rect x="-16" y="5" width="13" height="8" rx="2.500" fill="#ffc53d"/><path d="M-16 28l5 5 9-11" fill="none" stroke="#3fbf74" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"/>`,
  evento: `<rect x="-26" y="11" width="32" height="33" rx="5" fill="#fff"/><path d="M-26 22V16a5 5 0 015-5H1a5 5 0 015 5v6z" fill="#f0564f"/><path d="M-18 7v8M-2 7v8" stroke="#ffc53d" stroke-width="4" stroke-linecap="round"/><g fill="#9fb1dc"><rect x="-22" y="26" width="6" height="5"/><rect x="-22" y="34" width="6" height="5"/></g><rect x="-13" y="26" width="13" height="13" rx="2.500" fill="#3fbf74"/>`,
};

const HAND = '<circle cx="4" cy="31" r="3.600" fill="#8fd3ec"/>';

export const PROP_NAMES = Object.keys(PROPS);
export const propSvg = (id) => PROP_NAMES.includes(id) ? `<g class="sky-prop">${PROPS[id]}${HAND}</g>` : "";
