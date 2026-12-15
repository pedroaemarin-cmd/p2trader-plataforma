// Monta e assina o passe de uma conta MT5.
// Formato (uma linha, depois a assinatura em hex):
//   v=1;conta=..;srv=..;tipo=D|R;prod=A,B;exp=unix;emit=unix;rev=0|1;ult=A:1.05,..;min=A:1.00,..;msg=texto
import { agora, evento } from './db.js';
import { assinar } from './chave.js';

export const PRODUTOS = [
  ['FLUXO', 'P2 Fluxo + Saldo de Agressao'],
  ['GUARDIAO', 'P2 Guardiao'],
  ['SUPERDOM', 'P2 Super DOM'],
  ['BOLETA', 'Boleta Gradiente'],
  ['RAIOX', 'Raio-X do Dia'],
  ['LIQUIDEZ', 'Mapa de Liquidez'],
  ['ABSORCAO', 'Absorcao e Iceberg'],
  ['TERMOMETRO', 'Termometro'],
  ['ANALISTA', 'Analista Comportamental'],
  ['AJUSTE', 'Painel de Ajuste e Vencimento'],
  ['REGIOES', 'Mapa de Regioes'],
];
export const CODIGOS = PRODUTOS.map((p) => p[0]);

const limpa = (s, n = 64) => String(s ?? '').replace(/[;\r\n=]/g, ' ').trim().slice(0, n);

export async function montarPasse(env, form) {
  const db = env.DB;
  const login = limpa(form.get('conta'), 20);
  const srv = limpa(form.get('srv'), 64);
  const tipo = form.get('tipo') === 'R' ? 'R' : 'D';
  const build = limpa(form.get('build'), 10);
  const t = agora();
  if (!/^\d{1,20}$/.test(login) || !srv) return null;

  let prods = new Set(), exp = 0, rev = 0, msg = '';
  const conta = await db.prepare('SELECT * FROM contas WHERE login=? AND srv=?').bind(login, srv).first();

  if (!conta || !conta.ativa) {
    rev = 1; msg = 'CONTA SEM LICENCA';
  } else {
    await db.prepare('UPDATE contas SET ultimo_acesso=?, ultimo_build=?, tipo=? WHERE id=?').bind(t, build, tipo, conta.id).run();
    const { results } = await db.prepare('SELECT * FROM licencas WHERE cliente_id=?').bind(conta.cliente_id).all();
    let teveReembolso = false, soDemo = false;
    const vencidas = new Set();
    for (const l of results) {
      if (l.status === 'reembolsada' || l.status === 'estornada') { teveReembolso = true; continue; }
      if (l.status !== 'ativa') continue;
      if (l.so_demo && tipo === 'R') { soDemo = true; continue; }
      if (l.expira < t) { for (const p of l.produtos.split(',')) if (p) vencidas.add(p); continue; }
      exp = Math.max(exp, l.expira);
      for (const p of l.produtos.split(',')) if (p) prods.add(p);
    }
    if (prods.size === 0) {
      if (vencidas.size) {
        // passe normal com a validade no passado: o produto mostra "ASSINATURA VENCIDA"
        prods = vencidas;
        exp = Math.max(...results.filter((l) => l.status === 'ativa').map((l) => l.expira));
      } else if (soDemo) { rev = 1; msg = 'TESTE GRATIS SO EM CONTA DEMO';
      } else if (teveReembolso) { rev = 1; msg = 'LICENCA CANCELADA (REEMBOLSO)'; }
      else { rev = 1; msg = 'CONTA SEM LICENCA'; }
    }
  }
  if (rev) exp = t;

  const vers = (await db.prepare('SELECT produto, ultima, minima FROM versoes').all()).results;
  const ult = vers.filter((v) => v.ultima).map((v) => `${v.produto}:${v.ultima}`).join(',');
  const min = vers.filter((v) => v.minima).map((v) => `${v.produto}:${v.minima}`).join(',');
  // prod=TUDO quando a licenca cobre todos os produtos (inclui os futuros)
  let prodTxt = [...prods].join(',');
  if (prods.has('TUDO')) prodTxt = 'TUDO';

  const linha = `v=1;conta=${login};srv=${srv};tipo=${tipo};prod=${prodTxt};exp=${exp};emit=${t};rev=${rev};ult=${ult};min=${min};msg=${limpa(msg, 60)}`;
  const sig = await assinar(db, linha);
  return linha + '\r\n' + sig + '\r\n';
}
