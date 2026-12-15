// Rotina diaria (Cron Trigger): limpa pedidos nao pagos e avisa vencimentos.
import { agora, evento } from './db.js';
import { lerPrecos } from './precos.js';
import { enviar, MSG } from './email.js';

const DIA = 86400;
const RENOVAR = 'https://p2trader.com.br/precos';

export async function rotinaDiaria(env) {
  const db = env.DB, t = agora();
  const p = await lerPrecos(db);

  // pedidos que ficaram sem pagamento por mais de 24 horas
  const r = await db.prepare("UPDATE pedidos SET status='expirado', atualizado=? WHERE status='aguardando' AND criado<?").bind(t, t - DIA).run();
  if (r.meta.changes) await evento(db, 'pedidos_expirados', null, `${r.meta.changes} pedido(s)`);

  // licencas ativas: aviso 5 dias antes do fim do periodo pago e aviso no vencimento
  const { results } = await db.prepare(`SELECT l.*, c.email, p.modo FROM licencas l JOIN clientes c ON c.id=l.cliente_id
      LEFT JOIN pedidos p ON l.ref = 'pedido:' || p.id WHERE l.status='ativa' AND l.expira > ?`).bind(t - 2 * DIA).all();
  for (const l of results) {
    const avisos = l.avisos || '';
    const fimPago = l.origem === 'mercadopago' ? l.expira - p.folga_dias * DIA : l.expira;
    // assinatura no cartao renova sozinha: so avisa se a licenca vencer de fato
    if (l.modo !== 'assinatura' && !avisos.includes('v5') && fimPago - t <= 5 * DIA && fimPago > t) {
      await enviar(env, l.email, ...MSG.vencendo(l.produtos, fimPago, RENOVAR), l.cliente_id);
      await db.prepare('UPDATE licencas SET avisos=? WHERE id=?').bind(avisos + 'v5,', l.id).run();
    } else if (!avisos.includes('fim') && l.expira <= t) {
      await enviar(env, l.email, ...MSG.venceu(l.produtos, RENOVAR), l.cliente_id);
      await db.prepare('UPDATE licencas SET avisos=? WHERE id=?').bind(avisos + 'fim,', l.id).run();
    }
  }
  await db.prepare('DELETE FROM logins WHERE expira<?').bind(t - DIA).run();
}
