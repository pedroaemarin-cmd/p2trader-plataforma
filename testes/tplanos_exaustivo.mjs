// Confere melhorPlano() nas 1.023 seleções não vazias (mensal e anual) com a tabela do Atlas
import { melhorPlano, TABELA_ATLAS, PADRAO } from '../src/precos.js';
import { CODIGOS } from '../src/passe.js';
const p = { ...PADRAO, ...structuredClone(TABELA_ATLAS) };
for (const per of ['mensal', 'anual']) {
  const k = per === 'anual' ? 'a' : 'm', cont = { FULL: 0, pacote: 0, nenhum: 0 }, pac = {};
  let erros = 0;
  for (let mask = 1; mask < 1 << CODIGOS.length; mask++) {
    const sel = CODIGOS.filter((_, i) => mask & (1 << i));
    const soma = sel.reduce((s, c) => s + Math.round(p.produtos[c][k] * 100), 0);
    const m = melhorPlano(p, sel, per);
    // checagem independente: menor plano que cobre tudo, estritamente mais barato
    const cands = [{ plano: 'FULL', c: Math.round(p.full[k] * 100), inc: CODIGOS }, ...p.pacotes.map((x) => ({ plano: 'PAC:' + x.id, c: Math.round(x[k] * 100), inc: x.produtos }))]
      .filter((x) => sel.every((s) => x.inc.includes(s)) && x.c < soma).sort((a, b) => a.c - b.c);
    const esperado = cands[0] ? cands[0].plano : null;
    if ((m ? m.plano : null) !== esperado || (m && Math.round(m.economia * 100) !== soma - cands[0].c)) erros++;
    if (!m) cont.nenhum++; else if (m.plano === 'FULL') cont.FULL++; else { cont.pacote++; pac[m.plano + ' <- ' + sel.join('+')] = `soma ${soma / 100} -> ${m.valor} (economia ${m.economia})`; }
  }
  console.log(per, JSON.stringify(cont), 'erros', erros); console.log(pac);
}
