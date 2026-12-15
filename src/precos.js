// Tabela de precos (editada pelo Pedro no painel) e calculo do valor de um pedido.
import { cfgGet, cfgSet } from './db.js';
import { CODIGOS } from './passe.js';

export const PADRAO = {
  produtos: Object.fromEntries(CODIGOS.map((c) => [c, 0])),   // preco mensal de cada produto (0 = nao vende avulso)
  suite: 0,            // preco mensal da suite completa (0 = nao vende)
  combos: [],          // [{nome, produtos:[..], preco}]
  desc3: 10,           // % de desconto no "monte seu plano" com 3 ou mais produtos
  desc5: 20,           // % com 5 ou mais
  tri: 5,              // % de desconto no pagamento trimestral (avulso)
  anual: 15,           // % no anual (avulso)
  teste_dias: 7,
  folga_dias: 3,
};

export async function lerPrecos(db) {
  const s = await cfgGet(db, 'precos');
  const p = s ? JSON.parse(s) : {};
  return { ...PADRAO, ...p, produtos: { ...PADRAO.produtos, ...(p.produtos || {}) } };
}
export async function salvarPrecos(db, p) { await cfgSet(db, 'precos', JSON.stringify(p)); }

const r2 = (x) => Math.round(x * 100) / 100;

// produtos: lista de codigos, 'TUDO' ou 'COMBO:n'. meses: 1, 3 ou 12. modo: 'assinatura' (cartao, mensal) ou 'avulso'
export function calcular(precos, sel, meses, modo) {
  if (modo === 'assinatura') meses = 1;
  if (![1, 3, 12].includes(meses)) throw new Error('periodo invalido');
  let mensal, produtos, nome;
  if (sel.some((x) => String(x).startsWith('COMBO:')) && sel.length > 1) throw new Error('o combo ja tem os produtos dele; marque so o combo');
  if (sel.includes('TUDO')) {
    if (!(precos.suite > 0)) throw new Error('suite indisponivel');
    mensal = precos.suite; produtos = ['TUDO']; nome = 'Suite completa P2 TRADER';
  } else if (sel.length === 1 && sel[0].startsWith('COMBO:')) {
    const c = precos.combos[Number(sel[0].slice(6))];
    if (!c || !(c.preco > 0)) throw new Error('combo indisponivel');
    mensal = c.preco; produtos = c.produtos; nome = 'Combo ' + c.nome;
  } else {
    produtos = [...new Set(sel)].filter((x) => CODIGOS.includes(x));
    if (!produtos.length) throw new Error('escolha pelo menos um produto');
    let soma = 0;
    for (const x of produtos) {
      const v = precos.produtos[x];
      if (!(v > 0)) throw new Error('produto indisponivel: ' + x);
      soma += v;
    }
    const d = produtos.length >= 5 ? precos.desc5 : produtos.length >= 3 ? precos.desc3 : 0;
    mensal = soma * (1 - d / 100);
    nome = produtos.length === 1 ? 'P2 TRADER ' + produtos[0] : `P2 TRADER - ${produtos.length} produtos`;
  }
  const dp = meses === 12 ? precos.anual : meses === 3 ? precos.tri : 0;
  const valor = r2(mensal * meses * (1 - dp / 100));
  const suiteMaisBarata = !sel.includes('TUDO') && precos.suite > 0 && precos.suite < mensal;
  return { produtos, meses, valor, mensal: r2(mensal), nome: nome + (meses > 1 ? ` (${meses} meses)` : ''), suiteMaisBarata };
}
