// Mercado Pago: criar cobranca (assinatura no cartao ou pagamento avulso) e receber os avisos.
// Segredos: MP_ACCESS_TOKEN (credencial da aplicacao) e MP_WEBHOOK_SECRET (assinatura secreta dos webhooks).
import { agora, evento, cfgGet, TERMOS_VERSAO } from './db.js';
import { lerPrecos, calcular, condicoes } from './precos.js';
import { CODIGOS } from './passe.js';
import { gaEvento, itensDoPedido, lerGA, lerAnalytics } from './analytics.js';
import { hex } from './chave.js';
import { enviar, MSG } from './email.js';

const AREA = 'https://p2trader.com.br/conta';

const API = 'https://api.mercadopago.com';
const BASE = 'https://api.p2trader.com.br';
const DIA = 86400;

export async function mp(env, metodo, caminho, corpo) {
  if (!env.MP_ACCESS_TOKEN) throw new Error('MP_ACCESS_TOKEN nao configurado');
  const r = await fetch((env.MP_API || API) + caminho, {
    method: metodo,
    headers: {
      Authorization: 'Bearer ' + env.MP_ACCESS_TOKEN,
      'Content-Type': 'application/json',
      ...(metodo === 'POST' ? { 'X-Idempotency-Key': crypto.randomUUID() } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${j.message || j.error || 'erro'}`);
  return j;
}

// ---------- cliente e conta --------------------------------------------------
const limpa = (s, n) => String(s ?? '').trim().slice(0, n);
export function validarDados(f) {
  const email = limpa(f.get('email'), 120).toLowerCase();
  const nome = limpa(f.get('nome'), 80);
  const cpf = limpa(f.get('cpf'), 20).replace(/\D/g, '');
  const login = limpa(f.get('login'), 20);
  const srv = limpa(f.get('srv'), 64);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('e-mail inválido');
  if (nome.length < 3) throw new Error('informe o nome');
  if (cpf && cpf.length !== 11 && cpf.length !== 14) throw new Error('CPF/CNPJ inválido');
  if (!/^\d{3,20}$/.test(login)) throw new Error('número da conta MT5 inválido');
  if (!/^[\w.\- ]{3,64}$/.test(srv)) throw new Error('servidor da corretora inválido');
  return { email, nome, cpf, login, srv };
}

// nome, sobrenome e CPF/CNPJ: o Pix exige a identificacao do pagador
function dadosPagador(d) {
  const partes = d.nome.split(/\s+/);
  const p = { email: d.email, first_name: partes[0], last_name: partes.slice(1).join(' ') || partes[0] };
  if (d.cpf) p.identification = { type: d.cpf.length === 14 ? 'CNPJ' : 'CPF', number: d.cpf };
  return p;
}

async function clienteDe(db, d) {
  await db.prepare(`INSERT INTO clientes(email,nome,cpf,criado) VALUES(?,?,?,?)
    ON CONFLICT(email) DO UPDATE SET nome=excluded.nome, cpf=CASE WHEN excluded.cpf<>'' THEN excluded.cpf ELSE clientes.cpf END`)
    .bind(d.email, d.nome, d.cpf, agora()).run();
  return db.prepare('SELECT * FROM clientes WHERE email=?').bind(d.email).first();
}

// cadastra a conta MT5 no cliente; devolve mensagem de erro ou ''
export async function ligarConta(db, cid, login, srv) {
  const ja = await db.prepare('SELECT cliente_id FROM contas WHERE login=? AND lower(trim(srv))=lower(trim(?))').bind(login, srv).first();
  if (ja && ja.cliente_id !== cid) return 'essa conta MT5 já está cadastrada em outro cliente';
  if (!ja) {
    await db.prepare('INSERT INTO contas(cliente_id,login,srv,criado) VALUES(?,?,?,?)').bind(cid, login, srv, agora()).run();
    await evento(db, 'conta_cadastrada', cid, `${login} @ ${srv}`);
  }
  return '';
}

// ---------- aceite dos termos ---------------------------------------------------------------
export async function registrarAceite(db, req, cid, pid, tipo, resumo) {
  await db.prepare('INSERT INTO aceites(quando,cliente_id,pedido_id,tipo,termos,ip,navegador,resumo) VALUES(?,?,?,?,?,?,?,?)')
    .bind(agora(), cid, pid, tipo, (await lerAnalytics(db)).modo === 'ligado' ? TERMOS_VERSAO + ' / privacidade 1.1' : TERMOS_VERSAO, req.headers.get('CF-Connecting-IP') || '', String(req.headers.get('User-Agent') || '').slice(0, 200), String(resumo).slice(0, 4000)).run();
}
const exigirAceite = (f) => { if (f.get('aceite') !== '1') throw new Error('para continuar, marque que leu e aceita os termos de uso e a política de privacidade'); };

// ---------- teste gratis -------------------------------------------------------
export async function criarTeste(env, f, req, ga = null) {
  const db = env.DB;
  const d = validarDados(f);
  exigirAceite(f);
  const p = await lerPrecos(db);
  const c0 = await db.prepare('SELECT teste_usado FROM clientes WHERE email=?').bind(d.email).first();
  const conta0 = await db.prepare('SELECT 1 FROM contas WHERE login=? AND lower(trim(srv))=lower(trim(?))').bind(d.login, d.srv).first();
  if ((c0 && c0.teste_usado) || conta0) throw new Error('o teste grátis já foi usado por esse e-mail ou conta');
  const c = await clienteDe(db, d);
  const erro = await ligarConta(db, c.id, d.login, d.srv);
  if (erro) throw new Error(erro);
  const t = agora();
  await db.prepare('INSERT INTO licencas(cliente_id,produtos,expira,so_demo,origem,obs,criado,atualizado) VALUES(?,?,?,?,?,?,?,?)')
    .bind(c.id, CODIGOS.join(','), t + p.teste_dias * DIA, 1, 'teste', 'teste gratis', t, t).run();
  await registrarAceite(db, req, c.id, null, 'teste', `Teste grátis de ${p.teste_dias} dias, todas as ferramentas, só em conta demo, sem cobrança. Conta ${d.login} @ ${d.srv}.`);
  await db.prepare('UPDATE clientes SET teste_usado=1 WHERE id=?').bind(c.id).run();
  await evento(db, 'teste_gratis', c.id, `${p.teste_dias} dias, conta ${d.login}`);
  await enviar(env, d.email, ...MSG.teste(d.nome, p.teste_dias, AREA), c.id);
  // teste grátis não é faturamento: evento sem valor
  await gaEvento(env, ga, 'trial_start', { trial_days: p.teste_dias, items: [{ item_id: 'TESTE', item_name: 'Teste grátis', item_category: 'teste', quantity: 1 }] });
  return { dias: p.teste_dias };
}

// ---------- checkout ---------------------------------------------------------------
// lê a escolha do formulário (página de preços ou revisão)
export function escolhaDe(f) {
  const sel = f.getAll('p');
  const plano = String(f.get('plano') || (sel.length ? 'AVULSOS' : ''));
  const periodo = f.get('periodo') === 'anual' ? 'anual' : 'mensal';
  return { plano, sel, periodo };
}

// vagas de Cliente Fundador ocupadas: pagos (menos reembolsados/estornados) + reservas de até 1 hora aguardando pagamento
export const SQL_VAGAS = `SELECT COUNT(*) FROM pedidos WHERE fundador=1 AND (
  (pago_em IS NOT NULL AND status NOT IN ('refunded','charged_back')) OR (status='aguardando' AND criado > ?))`;
export async function vagasFundador(db, p) {
  const n = (await db.prepare(SQL_VAGAS.replace('COUNT(*)', 'COUNT(*) n')).bind(agora() - 3600).first()).n;
  return { usadas: n, livres: Math.max(0, p.fundador.vagas - n) };
}

// devolve a URL do Mercado Pago para onde o comprador deve ir
export async function criarCheckout(env, f, req, ga = null) {
  const db = env.DB;
  const d = validarDados(f);
  const { plano, sel, periodo } = escolhaDe(f);
  const lanc = JSON.parse((await cfgGet(db, 'lancamento')) || '{}');
  let renova = lanc.recorrente && f.get('renova') === 'auto' ? 'auto' : 'unico';
  if (!d.cpf) throw new Error('informe o CPF (o Mercado Pago exige para Pix e boleto)');
  const precos = await lerPrecos(db);
  const calc = calcular(precos, plano, sel, periodo);
  if (calc.fundador && !lanc.recorrente) throw new Error('a oferta Clientes Fundadores não está disponível');
  if (calc.fundador) renova = 'auto';
  exigirAceite(f);
  const modo = renova === 'auto' ? 'assinatura' : 'avulso';
  const c = await clienteDe(db, d);
  const conta = await db.prepare('SELECT cliente_id FROM contas WHERE login=? AND lower(trim(srv))=lower(trim(?))').bind(d.login, d.srv).first();
  if (conta && conta.cliente_id !== c.id) throw new Error('essa conta MT5 já está cadastrada em outro cliente');
  const t = agora();
  const campos = [c.id, calc.produtos.join(','), modo, calc.meses, calc.valor, d.login, d.srv, t, t, calc.plano, calc.fundador ? 1 : 0];
  const ins = 'INSERT INTO pedidos(cliente_id,produtos,modo,meses,valor,login,srv,criado,atualizado,plano,fundador)';
  let r;
  if (calc.fundador) {
    // reserva atômica da vaga: o INSERT só acontece se ainda houver vaga (o D1 executa um comando por vez)
    r = await db.prepare(`${ins} SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (${SQL_VAGAS}) < ? RETURNING id`).bind(...campos, t - 3600, precos.fundador.vagas).first();
    if (!r) throw new Error('as vagas de Cliente Fundador estão esgotadas no momento');
  } else {
    r = await db.prepare(`${ins} VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id`).bind(...campos).first();
  }
  const cond = condicoes(precos, calc, renova);
  await registrarAceite(db, req, c.id, r.id, 'compra', cond.join('\n'));
  const ref = 'P' + r.id;
  const titulo = calc.nome + (calc.meses === 12 ? ' (anual)' : ' (mensal)');
  // volta do Mercado Pago: link de uso único que leva o comprador para a área do cliente depois da confirmação
  const tokRet = hex(crypto.getRandomValues(new Uint8Array(24)));
  await db.prepare('INSERT INTO retornos(token,pedido_id,cliente_id,expira) VALUES(?,?,?,?)')
    .bind(hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tokRet)))), r.id, c.id, t + 3 * 86400).run();
  const retorno = AREA + '/retorno?t=' + tokRet;
  let url, mpId;
  try {
    if (modo === 'assinatura') {
      const j = await mp(env, 'POST', '/preapproval', {
        reason: titulo,
        external_reference: ref,
        payer_email: d.email,
        back_url: retorno,
        auto_recurring: { frequency: calc.meses, frequency_type: 'months', transaction_amount: calc.valor, currency_id: 'BRL' },
        status: 'pending',
      });
      url = j.init_point; mpId = j.id;
    } else {
      // Checkout Pro pela API de Orders (Pix, boleto ou cartao)
      const v = calc.valor.toFixed(2);
      const pedidoMP = {
        type: 'online',
        processing_mode: 'manual',
        total_amount: v,
        external_reference: ref,
        payer: dadosPagador(d),
        items: [{ title: titulo, unit_price: v, quantity: 1 }],
        config: { online: { success_url: retorno, pending_url: retorno, failure_url: 'https://p2trader.com.br/precos', auto_return: 'approved' } },
      };
      let j;
      try { j = await mp(env, 'POST', '/v1/orders', pedidoMP); }
      catch (e) {
        // se o Mercado Pago recusar as URLs de retorno, a venda não pode parar: cria sem elas (volta pela página de obrigado)
        await evento(db, 'mp_sem_retorno', c.id, String(e.message).slice(0, 300));
        delete pedidoMP.config;
        j = await mp(env, 'POST', '/v1/orders', pedidoMP);
      }
      url = j.checkout_url; mpId = j.id;
    }
  } catch (e) {
    // libera a vaga/reserva se o Mercado Pago recusar a criação
    await db.prepare("UPDATE pedidos SET status='erro', atualizado=? WHERE id=?").bind(agora(), r.id).run();
    throw e;
  }
  await db.prepare('UPDATE pedidos SET mp_id=?, ga=? WHERE id=?').bind(String(mpId), ga ? JSON.stringify(ga) : '', r.id).run();
  await evento(db, 'pedido_criado', c.id, `#${r.id} ${titulo} R$ ${calc.valor} (${modo}${calc.fundador ? ', fundador' : ''})`);
  await enviar(env, d.email, ...MSG.pedido(r.id, cond), c.id);
  return url;
}

// ---------- ativar / estender / reembolsar -----------------------------------------
async function ativar(env, pedido, dias, pagId, valor) {
  const db = env.DB;
  const t = agora();
  const p = await lerPrecos(db);
  const ref = 'pedido:' + pedido.id;
  const lic = await db.prepare('SELECT * FROM licencas WHERE ref=?').bind(ref).first();
  if (lic) {
    // extensao: soma o periodo a partir da validade sem a folga
    const base = Math.max(lic.expira - p.folga_dias * DIA, t);
    const ate = base + dias * DIA + p.folga_dias * DIA;
    await db.prepare("UPDATE licencas SET expira=?, status='ativa', avisos='', atualizado=? WHERE id=?").bind(ate, t, lic.id).run();
    const c = await db.prepare('SELECT email FROM clientes WHERE id=?').bind(pedido.cliente_id).first();
    if (c) await enviar(env, c.email, ...MSG.renovado(pedido.produtos, ate - p.folga_dias * DIA), pedido.cliente_id);
  } else {
    await db.prepare('INSERT INTO licencas(cliente_id,produtos,expira,origem,ref,obs,criado,atualizado) VALUES(?,?,?,?,?,?,?,?)')
      .bind(pedido.cliente_id, pedido.produtos, t + (dias + p.folga_dias) * DIA, 'mercadopago', ref, pedido.modo, t, t).run();
    const erro = await ligarConta(db, pedido.cliente_id, pedido.login, pedido.srv);
    if (erro) await evento(db, 'conta_conflito', pedido.cliente_id, `pedido #${pedido.id}: ${erro}`);
    const c = await db.prepare('SELECT email, nome FROM clientes WHERE id=?').bind(pedido.cliente_id).first();
    if (c) await enviar(env, c.email, ...MSG.boasVindas(c.nome, pedido.produtos, t + dias * DIA, AREA), pedido.cliente_id);
  }
  await db.prepare("UPDATE pedidos SET status='pago', pago_em=COALESCE(pago_em, ?), atualizado=? WHERE id=?").bind(t, t, pedido.id).run();
  await gaVenda(env, pedido, !!lic, pagId, valor);
  await evento(db, 'pagamento_aprovado', pedido.cliente_id, `pedido #${pedido.id}, pagamento ${pagId}, R$ ${valor}, +${dias} dias`);
}

// venda confirmada pelo servidor -> GA4 (uma vez por pagamento; a 1ª cobrança é a compra, as seguintes são renovações)
async function gaVenda(env, pedido, renovacao, pagId, valor) {
  const ga = lerGA(pedido);
  if (!ga) return;
  const db = env.DB;
  const marca = renovacao ? 'ga_r' + pagId : 'ga_p';
  const atual = await db.prepare('SELECT avisos FROM pedidos WHERE id=?').bind(pedido.id).first();
  if ((atual.avisos || '').split(',').includes(marca)) return;
  await db.prepare("UPDATE pedidos SET avisos=avisos || ? WHERE id=?").bind(marca + ',', pedido.id).run();
  const v = Number(valor) || Number(pedido.valor);
  const itens = await itensDoPedido(env, { ...pedido, valor: v });
  const tid = renovacao ? `P${pedido.id}-${pagId}` : `P${pedido.id}`;
  await gaEvento(env, ga, 'purchase', { transaction_id: tid, value: v, currency: 'BRL', payment_type: pedido.modo === 'assinatura' ? 'cartao_recorrente' : 'pagamento_unico', items: itens });
  if (renovacao) await gaEvento(env, ga, 'subscription_renewal', { transaction_id: tid, currency: 'BRL', subscription_value: v, items: itens });
}

export async function reembolsar(env, pedido, pagId, st) {
  const db = env.DB;
  const t = agora();
  const atual = await db.prepare('SELECT status FROM pedidos WHERE id=?').bind(pedido.id).first();
  if (atual && atual.status === st) return;   // ja tratado (ex.: reembolso pedido pela area do cliente e depois o aviso do Mercado Pago)
  await db.prepare("UPDATE licencas SET status=?, atualizado=? WHERE ref=?").bind(st === 'charged_back' ? 'estornada' : 'reembolsada', t, 'pedido:' + pedido.id).run();
  await db.prepare('UPDATE pedidos SET status=?, atualizado=? WHERE id=?').bind(st, t, pedido.id).run();
  await evento(db, st === 'charged_back' ? 'estorno' : 'reembolso', pedido.cliente_id, `pedido #${pedido.id}, pagamento ${pagId}`);
  const full = await db.prepare('SELECT * FROM pedidos WHERE id=?').bind(pedido.id).first();
  if (full && full.pago_em) await gaEvento(env, lerGA(full), 'refund', { transaction_id: `P${full.id}`, value: Number(full.valor), currency: 'BRL', items: await itensDoPedido(env, full) });
  const c = await db.prepare('SELECT email FROM clientes WHERE id=?').bind(pedido.cliente_id).first();
  if (c) await enviar(env, c.email, ...MSG.reembolso(pedido.produtos), pedido.cliente_id);
}

// processa um pagamento do Mercado Pago (avulso ou cobranca de assinatura)
// Aceita apenas valores positivos representáveis em centavos, sem arredondar frações.
function valorEmCentavos(v) {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const partes = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(v));
  if (!partes) return null;
  const n = Number(partes[1] + (partes[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function valorConfere(db, pedido, recebido, id) {
  const centavos = valorEmCentavos(recebido);
  if (centavos !== null && centavos === valorEmCentavos(pedido.valor)) return true;
  await evento(db, 'valor_diferente', pedido.cliente_id,
    `pedido #${pedido.id}, transação ${id}: esperado ${pedido.valor}, pago ${recebido ?? 'ausente'}; ativação bloqueada`);
  return false;
}

async function processarPagamento(env, pagId, pedidoHint) {
  const db = env.DB;
  const pg = await mp(env, 'GET', '/v1/payments/' + encodeURIComponent(pagId));
  let pedido = null;
  const ref = String(pg.external_reference || '');
  if (/^P\d+$/.test(ref)) pedido = await db.prepare('SELECT * FROM pedidos WHERE id=?').bind(Number(ref.slice(1))).first();
  if (!pedido && pedidoHint) pedido = pedidoHint;
  if (!pedido) {
    const m = await db.prepare('SELECT pedido_id FROM mp_pag WHERE pag_id=?').bind(String(pagId)).first();
    if (m) pedido = await db.prepare('SELECT * FROM pedidos WHERE id=?').bind(m.pedido_id).first();
  }
  if (!pedido) { await evento(db, 'mp_sem_pedido', null, `pagamento ${pagId} ref=${ref}`); return; }

  // Não gravar aprovação divergente. Uma confirmação corrigida ainda pode ser processada.
  if (pg.status === 'approved' && pedido.modo === 'assinatura' &&
      !(await valorConfere(db, pedido, pg.transaction_amount, pagId))) return;
  const antes = await db.prepare('SELECT status FROM mp_pag WHERE pag_id=?').bind(String(pagId)).first();
  await db.prepare('INSERT INTO mp_pag(pag_id,pedido_id,status,valor,quando) VALUES(?,?,?,?,?) ON CONFLICT(pag_id) DO UPDATE SET status=excluded.status, valor=COALESCE(excluded.valor,mp_pag.valor), quando=excluded.quando')
    .bind(String(pagId), pedido.id, pg.status, pg.transaction_amount ?? null, agora()).run();

  // pedidos avulsos sao aprovados pela order (aqui so reembolso/estorno), para nao somar o periodo duas vezes
  if (pg.status === 'approved' && pedido.modo === 'assinatura' && (!antes || antes.status !== 'approved')) {
    const dias = pedido.meses === 12 ? 365 : pedido.meses * 30;
    await ativar(env, pedido, dias, pagId, pg.transaction_amount);
  } else if (['refunded', 'charged_back'].includes(pg.status) && (!antes || antes.status !== pg.status)) {
    await reembolsar(env, pedido, pagId, pg.status);
  } else if (pg.status === 'rejected' && pedido.modo === 'assinatura') {
    if (!antes || antes.status !== 'rejected') {
      await evento(db, 'cobranca_recusada', pedido.cliente_id, `pedido #${pedido.id}, pagamento ${pagId}`);
      const c = await db.prepare('SELECT email FROM clientes WHERE id=?').bind(pedido.cliente_id).first();
      if (c) await enviar(env, c.email, ...MSG.recusado(AREA), pedido.cliente_id);
    }
  }
}

// processa uma order (pagamento avulso pela API de Orders)
async function processarOrder(env, orderId) {
  const db = env.DB;
  const o = await mp(env, 'GET', '/v1/orders/' + encodeURIComponent(orderId));
  const ref = String(o.external_reference || '');
  let pedido = /^P\d+$/.test(ref) ? await db.prepare('SELECT * FROM pedidos WHERE id=?').bind(Number(ref.slice(1))).first() : null;
  if (!pedido) pedido = await db.prepare('SELECT * FROM pedidos WHERE mp_id=?').bind(String(o.id)).first();
  if (!pedido) { await evento(db, 'mp_sem_pedido', null, `order ${orderId} ref=${ref}`); return; }
  const st = o.status === 'refunded' || o.status_detail === 'refunded' ? 'refunded'
    : o.status_detail === 'charged_back' ? 'charged_back'
    : o.status === 'processed' && o.status_detail === 'accredited' ? 'approved' : o.status;
  const chave = 'O' + o.id;
  const antes = await db.prepare('SELECT status FROM mp_pag WHERE pag_id=?').bind(chave).first();
  // total_amount é o valor solicitado e não comprova pagamento.
  if (st === 'approved' && !(await valorConfere(db, pedido, o.total_paid_amount, chave))) return;
  const pago = valorEmCentavos(o.total_paid_amount) === null ? null : Number(o.total_paid_amount);
  await db.prepare('INSERT INTO mp_pag(pag_id,pedido_id,status,valor,quando) VALUES(?,?,?,?,?) ON CONFLICT(pag_id) DO UPDATE SET status=excluded.status, valor=COALESCE(excluded.valor,mp_pag.valor), quando=excluded.quando')
    .bind(chave, pedido.id, st, pago, agora()).run();
  if (st === 'approved' && (!antes || antes.status !== 'approved')) {
    const dias = pedido.meses === 12 ? 365 : pedido.meses * 30;
    await ativar(env, pedido, dias, o.id, pago);
  } else if ((st === 'refunded' || st === 'charged_back') && (!antes || antes.status !== st)) {
    await reembolsar(env, pedido, o.id, st);
  }
}

// ---------- webhook -------------------------------------------------------------------------
async function assinaturaOk(req, env, dataId) {
  if (!env.MP_WEBHOOK_SECRET) return false;
  const xs = req.headers.get('x-signature') || '', rid = req.headers.get('x-request-id') || '';
  let ts = '', v1 = '';
  for (const parte of xs.split(',')) {
    const [k, v] = parte.split('=').map((x) => x && x.trim());
    if (k === 'ts') ts = v; else if (k === 'v1') v1 = v;
  }
  if (!ts || !v1) return false;
  let manifest = '';
  if (dataId) manifest += `id:${String(dataId).toLowerCase()};`;
  if (rid) manifest += `request-id:${rid};`;
  manifest += `ts:${ts};`;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MP_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const h = hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(manifest)));
  return h === v1;
}

export async function webhook(req, env, url, ctx) {
  const db = env.DB;
  let corpo = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  const dataId = url.searchParams.get('data.id') || url.searchParams.get('id') || corpo?.data?.id;
  const tipo = url.searchParams.get('type') || url.searchParams.get('topic') || corpo?.type || corpo?.topic || '';
  if (!(await assinaturaOk(req, env, url.searchParams.get('data.id') || (corpo?.data?.id ?? '')))) {
    await evento(db, 'webhook_recusado', null, `${tipo} ${dataId}`);
    return new Response('assinatura invalida', { status: 401 });
  }
  // responde logo; o processamento continua em segundo plano
  ctx.waitUntil((async () => {
    try {
      if (tipo === 'order') await processarOrder(env, dataId);
      else if (tipo === 'payment') await processarPagamento(env, dataId);
      else if (tipo.includes('chargeback')) {
        const cb = await mp(env, 'GET', '/v1/chargebacks/' + encodeURIComponent(dataId));
        for (const pg of cb.payments || []) await processarPagamento(env, typeof pg === 'object' ? pg.id : pg);
      }
      else if (tipo === 'subscription_authorized_payment') {
        const ap = await mp(env, 'GET', '/authorized_payments/' + encodeURIComponent(dataId));
        const ped = ap.preapproval_id ? await db.prepare('SELECT * FROM pedidos WHERE mp_id=?').bind(String(ap.preapproval_id)).first() : null;
        if (ap.payment && ap.payment.id) await processarPagamento(env, ap.payment.id, ped);
      } else if (tipo === 'subscription_preapproval') {
        const pa = await mp(env, 'GET', '/preapproval/' + encodeURIComponent(dataId));
        const ped = await db.prepare('SELECT * FROM pedidos WHERE mp_id=?').bind(String(pa.id)).first();
        if (ped) {
          const st = pa.status === 'authorized' ? 'assinatura_ativa' : pa.status === 'cancelled' ? 'assinatura_cancelada' : pa.status === 'paused' ? 'assinatura_pausada' : ped.status;
          if (st !== ped.status) {
            await db.prepare('UPDATE pedidos SET status=?, atualizado=? WHERE id=?').bind(st, agora(), ped.id).run();
            await evento(db, st, ped.cliente_id, `pedido #${ped.id}`);
            if (st === 'assinatura_cancelada') await gaEvento(env, lerGA(ped), 'subscription_cancel', { transaction_id: `P${ped.id}`, items: await itensDoPedido(env, ped) });
          }
        }
      }
    } catch (e) {
      await evento(db, 'webhook_erro', null, `${tipo} ${dataId}: ${e.message}`);
    }
  })());
  return new Response('ok');
}
