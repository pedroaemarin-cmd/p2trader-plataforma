// Tabela de preços (editada pelo Pedro no painel) e cálculo do valor de um pedido.
// Valores guardados em reais com 2 casas; o cálculo é feito em centavos inteiros.
import { cfgGet, cfgSet } from './db.js';
import { CODIGOS } from './passe.js';
import { nomesProdutos } from './email.js';

// Proposta comercial do Atlas (Especificação v1.0, 15/12/2026). Só vale depois que o Pedro carregar e salvar no painel.
export const TABELA_ATLAS = {
  produtos: {
    BOLETA: { m: 39.9, a: 399 }, SUPERDOM: { m: 29.9, a: 299 }, FLUXO: { m: 29.9, a: 299 }, ABSORCAO: { m: 29.9, a: 299 },
    GUARDIAO: { m: 24.9, a: 249 }, LIQUIDEZ: { m: 24.9, a: 249 }, REGIOES: { m: 19.9, a: 199 }, ANALISTA: { m: 19.9, a: 199 },
    RAIOX: { m: 14.9, a: 149 }, TERMOMETRO: { m: 14.9, a: 149 },
  },
  pacotes: [
    { id: 'EXECUTION', nome: 'P2 Execution', desc: 'Execução e gestão de ordens', produtos: ['BOLETA', 'SUPERDOM'], m: 59.9, a: 599 },
    { id: 'ORDERFLOW', nome: 'P2 Order Flow', desc: 'Leitura de fluxo e microestrutura', produtos: ['FLUXO', 'LIQUIDEZ', 'ABSORCAO'], m: 59.9, a: 599 },
    { id: 'ANALYSIS', nome: 'P2 Market Analysis', desc: 'Planejamento e contexto', produtos: ['REGIOES', 'RAIOX', 'TERMOMETRO'], m: 39.9, a: 399 },
    { id: 'RISK', nome: 'P2 Risk & Performance', desc: 'Controle de risco e avaliação de desempenho', produtos: ['GUARDIAO', 'ANALISTA'], m: 34.9, a: 349 },
  ],
  full: { m: 99.9, a: 999 },
  fundador: { ativo: false, vagas: 30, preco: 69.9, meses: 12 },
  teste_dias: 15,
  folga_dias: 3,
};

export const PADRAO = {
  produtos: Object.fromEntries(CODIGOS.map((c) => [c, { m: 0, a: 0 }])),   // 0 = não vende
  pacotes: [],
  full: { m: 0, a: 0 },
  fundador: { ativo: false, vagas: 30, preco: 0, meses: 12 },
  teste_dias: 15,
  folga_dias: 3,
};

export async function lerPrecos(db) {
  const s = await cfgGet(db, 'precos');
  const p = s ? JSON.parse(s) : {};
  const out = { ...PADRAO, ...p, fundador: { ...PADRAO.fundador, ...(p.fundador || {}) } };
  // tabela antiga (só mensal, "suite" e "combos"): converte sem perder o que foi digitado
  out.produtos = {};
  for (const c of CODIGOS) {
    const v = (p.produtos || {})[c];
    out.produtos[c] = typeof v === 'number' ? { m: v, a: 0 } : { m: Number(v?.m) || 0, a: Number(v?.a) || 0 };
  }
  if (!p.full) out.full = { m: Number(p.suite) || 0, a: 0 };
  if (!p.pacotes) out.pacotes = (p.combos || []).map((c, i) => ({ id: 'C' + i, nome: c.nome, desc: '', produtos: c.produtos, m: c.preco, a: 0 }));
  return out;
}
export async function salvarPrecos(db, p) {
  const { produtos, pacotes, full, fundador, teste_dias, folga_dias } = p;
  await cfgSet(db, 'precos', JSON.stringify({ produtos, pacotes, full, fundador, teste_dias, folga_dias }));
}

export { NOME_FULL } from './email.js';
import { NOME_FULL } from './email.js';
const cent = (v) => Math.round(Number(v || 0) * 100);

// escolha: 'FULL' | 'FUNDADOR' | 'PAC:<id>' | 'AVULSOS'; sel: códigos (só para AVULSOS); periodo: 'mensal' | 'anual'
// devolve {plano, produtos[], meses, valor (reais), nome, fundador}
export function calcular(precos, escolha, sel, periodo) {
  const anual = periodo === 'anual';
  if (!['mensal', 'anual'].includes(periodo)) throw new Error('período inválido');
  const k = anual ? 'a' : 'm';
  let c, produtos, nome, fundador = false;
  if (escolha === 'FULL') {
    c = cent(precos.full[k]); produtos = [...CODIGOS]; nome = NOME_FULL;
    if (!(c > 0)) throw new Error('o plano Full não está disponível neste período');
  } else if (escolha === 'FUNDADOR') {
    const f = precos.fundador;
    if (!f.ativo || !(f.preco > 0)) throw new Error('a oferta Clientes Fundadores não está disponível');
    if (anual) throw new Error('a oferta Clientes Fundadores é só mensal');
    c = cent(f.preco); produtos = [...CODIGOS]; nome = NOME_FULL + ' - Cliente Fundador'; fundador = true;
  } else if (String(escolha).startsWith('PAC:')) {
    const pc = precos.pacotes.find((x) => x.id === escolha.slice(4));
    if (!pc) throw new Error('pacote não encontrado');
    c = cent(pc[k]); produtos = pc.produtos.filter((x) => CODIGOS.includes(x)); nome = pc.nome;
    if (!(c > 0) || !produtos.length) throw new Error('esse pacote não está disponível neste período');
  } else if (escolha === 'AVULSOS') {
    produtos = [...new Set(sel)].filter((x) => CODIGOS.includes(x));
    if (!produtos.length) throw new Error('marque pelo menos uma ferramenta');
    c = 0;
    for (const x of produtos) {
      const v = cent(precos.produtos[x][k]);
      if (!(v > 0)) throw new Error('ferramenta indisponível neste período: ' + x);
      c += v;
    }
    nome = produtos.length === 1 ? nomesProdutos(produtos[0]) : `${produtos.length} ferramentas P2`;
  } else throw new Error('escolha um plano');
  return {
    plano: escolha, produtos, meses: anual ? 12 : 1, valor: c / 100, nome, fundador,
  };
}

// Plano único mais barato que cobre TODAS as ferramentas escolhidas como avulsas, no mesmo período.
// Candidatos: Full e pacotes ativos (Fundador fica de fora: tem regras próprias). Só sugere se for estritamente mais barato.
// Devolve {plano, nome, valor, economia, extras[]} ou null. Tudo em centavos inteiros para não errar arredondamento.
export function melhorPlano(precos, produtos, periodo) {
  const k = periodo === 'anual' ? 'a' : 'm';
  const sel = [...new Set(produtos)];
  let somaC = 0;
  for (const c of sel) somaC += cent(precos.produtos[c] && precos.produtos[c][k]);
  const cands = [];
  if (cent(precos.full[k]) > 0) cands.push({ plano: 'FULL', nome: NOME_FULL, c: cent(precos.full[k]), inclui: [...CODIGOS] });
  for (const pc of precos.pacotes) {
    const pcC = cent(pc[k]);
    if (pcC > 0 && sel.every((x) => pc.produtos.includes(x))) cands.push({ plano: 'PAC:' + pc.id, nome: pc.nome, c: pcC, inclui: pc.produtos });
  }
  cands.sort((a, b) => a.c - b.c || a.inclui.length - b.inclui.length);
  const m = cands[0];
  if (!m || !(m.c < somaC)) return null;
  return { plano: m.plano, nome: m.nome, valor: m.c / 100, economia: (somaC - m.c) / 100, extras: m.inclui.filter((x) => !sel.includes(x)) };
}

const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

// condições mostradas antes do aceite, copiadas no registro do aceite e no e-mail do pedido
export function condicoes(precos, calc, renova) {
  const per = calc.meses === 12 ? 'ano' : 'mês';
  const l = [];
  l.push(`Plano: ${calc.nome}${calc.plano === 'FULL' || calc.fundador ? ' (as 10 ferramentas, com o Saldo de Agressão no P2 Fluxo)' : calc.produtos.length > 1 ? ' (' + nomesProdutos(calc.produtos.join(',')) + ')' : ''}.`);
  l.push(`Valor: ${brl(calc.valor)} por ${per}.`);
  if (renova === 'auto') l.push(`Pagamento no cartão de crédito com renovação automática a cada ${per}, no mesmo valor, até você cancelar.${calc.meses === 12 ? ' Você recebe um aviso por e-mail 30 dias antes de cada renovação anual.' : ''}`);
  else l.push(`Pagamento único do período (Pix, boleto ou cartão), sem renovação automática. Você recebe um aviso por e-mail 5 dias antes do vencimento.`);
  if (calc.fundador) l.push(`Condição de Cliente Fundador: este preço vale pelas ${precos.fundador.meses} primeiras mensalidades seguidas. Depois, passa a valer o preço regular do plano Full (hoje ${brl(precos.full.m)} por mês), com aviso por e-mail 30 dias antes. Se a assinatura for cancelada, a condição não vale para uma nova contratação.`);
  l.push(`Licença: até 2 contas MetaTrader 5 ao mesmo tempo, com troca pela área do cliente (até 3 trocas a cada 30 dias). A licença é conferida pela internet e as ferramentas funcionam até 72 horas sem conexão. Depois do vencimento há ${precos.folga_dias} ${precos.folga_dias === 1 ? 'dia' : 'dias'} de tolerância antes do bloqueio.`);
  l.push('Cancelamento: a qualquer momento pela área do cliente, sem multa. O acesso continua até o fim do período pago.');
  l.push('Arrependimento: até 7 dias depois do pagamento, com reembolso integral pela área do cliente. O acesso é encerrado no reembolso.');
  l.push('Compatibilidade: requer MetaTrader 5 com WebRequest liberado para https://api.p2trader.com.br. Algumas funções dependem de dados que a corretora envia ao MetaTrader 5 (como livro de ofertas e lado do agressor). Recomendamos o teste grátis em conta demo antes de contratar.');
  l.push('As ferramentas são software de apoio à negociação: não são recomendação de investimento e não garantem lucro.');
  return l;
}
