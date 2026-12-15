// Rotina diaria (Cron Trigger): limpa pedidos nao pagos e avisa vencimentos.
import { agora, evento } from './db.js';
import { lerPrecos } from './precos.js';
import { enviar, MSG } from './email.js';
import { mp } from './mp.js';

const AREA = 'https://p2trader.com.br/conta';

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
  // assinaturas anuais no cartão: aviso 30 dias antes da renovação automática
  const anuais = (await db.prepare(`SELECT p.*, c.email, l.expira, l.id lid, l.avisos lavisos FROM pedidos p JOIN clientes c ON c.id=p.cliente_id
      JOIN licencas l ON l.ref='pedido:' || p.id WHERE p.modo='assinatura' AND p.meses=12 AND p.status IN ('pago','assinatura_ativa') AND l.status='ativa'`).all()).results;
  for (const a of anuais) {
    const fimPago = a.expira - p.folga_dias * DIA, marca = 'r30@' + fimPago;
    if (fimPago - t <= 30 * DIA && fimPago > t && !(a.lavisos || '').includes(marca)) {
      await enviar(env, a.email, ...MSG.renovaAnual(a.produtos, fimPago, a.valor, AREA), a.cliente_id);
      await db.prepare('UPDATE licencas SET avisos=? WHERE id=?').bind((a.lavisos || '') + marca + ',', a.lid).run();
    }
  }

  // Clientes Fundadores: aviso 30 dias antes do fim dos 12 meses e troca para o preço regular do Full
  const funds = (await db.prepare(`SELECT p.*, c.email FROM pedidos p JOIN clientes c ON c.id=p.cliente_id
      WHERE p.fundador=1 AND p.modo='assinatura' AND p.status IN ('pago','assinatura_ativa') AND p.pago_em IS NOT NULL`).all()).results;
  for (const f of funds) {
    const troca = f.pago_em + (p.fundador.meses * 365 / 12) * DIA;   // data aproximada da 1ª cobrança depois dos 12 meses
    const regular = p.full.m;
    if (!(regular > 0)) continue;
    const av = /f30@(\d+)/.exec(f.avisos);
    if (t >= troca - 31 * DIA && !av) {
      await enviar(env, f.email, ...MSG.fundadorFim(troca, regular, AREA), f.cliente_id);
      await db.prepare('UPDATE pedidos SET avisos=? WHERE id=?').bind(f.avisos + 'f30@' + t + ',', f.id).run();
      await evento(db, 'fundador_aviso', f.cliente_id, `pedido #${f.id}: preço regular a partir de ${new Date(troca * 1000).toISOString().slice(0, 10)}`);
    } else if (av && t >= troca - 5 * DIA && t - Number(av[1]) >= 30 * DIA && !f.avisos.includes('fput')) {
      // só troca o valor depois de 30 dias do aviso (se o aviso atrasou, o cliente fica mais tempo no preço de fundador)
      try {
        await mp(env, 'PUT', '/preapproval/' + encodeURIComponent(f.mp_id), { auto_recurring: { transaction_amount: regular, currency_id: 'BRL' } });
        await db.prepare('UPDATE pedidos SET avisos=?, valor=?, atualizado=? WHERE id=?').bind(f.avisos + 'fput,', regular, t, f.id).run();
        await evento(db, 'fundador_fim', f.cliente_id, `pedido #${f.id}: assinatura passou para R$ ${regular}`);
      } catch (e) {
        await evento(db, 'fundador_erro', f.cliente_id, `pedido #${f.id}: ${e.message} (tenta de novo amanhã)`);
      }
    }
  }

  // identificadores do GA: apagados depois da validade do consentimento (180 dias)
  const g = await db.prepare("UPDATE pedidos SET ga='' WHERE ga<>'' AND COALESCE(json_extract(ga,'$.t'), criado) < ?").bind(t - 180 * DIA).run();
  if (g.meta.changes) await evento(db, 'ga_limpeza', null, `${g.meta.changes} pedido(s)`);
  await db.prepare('DELETE FROM ga_revogados WHERE quando < ?').bind(t - 200 * DIA).run();

  await db.prepare('DELETE FROM logins WHERE expira<?').bind(t - DIA).run();
}
