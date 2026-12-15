// Google Analytics 4: configuração, contexto de consentimento e eventos enviados pelo servidor (Measurement Protocol).
// Nunca envia dados pessoais: sem nome, e-mail, CPF/CNPJ, conta MT5, servidor da corretora, tokens ou valores de conta.
// Modos (painel, aba Lancamento): 'desligado' (padrão), 'teste' (só no navegador com a prévia, eventos em DebugView), 'ligado'.
// Segredo: GA_API_SECRET (Measurement Protocol), cadastrado pelo Pedro na Cloudflare.
import { agora, cfgGet, cfgSet, evento } from './db.js';
import { NOME_FULL, nomesProdutos } from './email.js';
import { lerPrecos } from './precos.js';

export const GA_ID_PADRAO = 'G-NNQ3CT4RWK';
const MP_URL = 'https://www.google-analytics.com/mp/collect';
const MP_DEBUG_URL = 'https://www.google-analytics.com/debug/mp/collect';
// o consentimento vale 180 dias (mesma validade do cookie p2consent); depois disso o servidor não usa mais o identificador
export const VALIDADE_CONSENT = 180 * 86400;

export async function lerAnalytics(db) {
  const s = await cfgGet(db, 'analytics');
  return { modo: 'desligado', id: GA_ID_PADRAO, ...(s ? JSON.parse(s) : {}) };
}
export async function salvarAnalytics(db, a) { await cfgSet(db, 'analytics', JSON.stringify({ modo: a.modo, id: a.id, desde: a.desde || '' })); }

// páginas onde o script de consentimento/GA pode entrar (nunca painel, conta, APIs, login)
export function paginaRastreavel(p) {
  return !(p.startsWith('/admin') || p.startsWith('/conta') || p.startsWith('/v1') || p.startsWith('/assets') || p.startsWith('/fonts') || p.startsWith('/downloads'));
}

// o GA está ativo para esta requisição? (ligado para todos; em teste só com a prévia)
export function gaAtivo(cfg, previa) {
  return /^G-[A-Z0-9]{4,20}$/.test(cfg.id) && (cfg.modo === 'ligado' || (cfg.modo === 'teste' && previa));
}

const cookie = (req, nome) => {
  const m = (req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + nome.replace(/[.$]/g, '\\$&') + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : '';
};

// contexto do visitante no momento da ação (teste grátis ou checkout): só existe com consentimento analítico aceito.
// Guarda apenas o client_id e o session_id do GA (identificadores pseudônimos do próprio Google), para ligar a venda à visita.
export function contextoGA(req, cfg, previa) {
  if (!gaAtivo(cfg, previa)) return null;
  if (!cookie(req, 'p2consent').startsWith('v1:a')) return null;
  const ga = cookie(req, '_ga').match(/^GA\d\.\d\.(\d+\.\d+)$/);
  if (!ga) return null;
  const suf = cfg.id.slice(2);
  const s = cookie(req, '_ga_' + suf);
  const sid = (s.match(/^GS\d\.\d\.s?(\d+)/) || [])[1] || '';
  return { cid: ga[1], sid, dbg: cfg.modo === 'teste' ? 1 : 0, t: agora() };
}

// itens no formato de e-commerce do GA4 (sem dados pessoais)
export function itensGA(pedido) {
  const prods = String(pedido.produtos).split(',');
  const variante = pedido.meses === 12 ? 'anual' : 'mensal';
  const plano = pedido.plano || 'AVULSOS';
  const nome = plano === 'FULL' ? NOME_FULL : pedido.fundador ? NOME_FULL + ' - Fundador' : plano.startsWith('PAC:') ? plano.slice(4) : nomesProdutos(pedido.produtos);
  return [{ item_id: pedido.fundador ? 'FUNDADOR' : plano === 'AVULSOS' ? prods.join('+') : plano.replace('PAC:', ''), item_name: nome,
    item_category: plano === 'AVULSOS' ? 'ferramentas' : plano === 'FULL' || pedido.fundador ? 'full' : 'pacote', item_variant: variante,
    price: Number(pedido.valor), quantity: 1 }];
}

function montarCorpo(ga, nome, params) {
  const p = { ...params, engagement_time_msec: 1 };
  if (ga.sid) p.session_id = ga.sid;
  if (ga.dbg) p.debug_mode = 1;
  return { client_id: ga.cid, non_personalized_ads: true, consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' }, events: [{ name: nome, params: p }] };
}

// valida no endpoint oficial de validação do Google (não registra dados no GA). Devolve a lista de mensagens.
export async function gaValidar(env, cfg, corpo) {
  const url = `${env.GA_MP_DEBUG_URL || MP_DEBUG_URL}?measurement_id=${encodeURIComponent(cfg.id)}&api_secret=${encodeURIComponent(env.GA_API_SECRET || '')}`;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  return { http: r.status, mensagens: (j.validationMessages || []).map((m) => `${m.fieldPath || ''} ${m.validationCode || ''}: ${m.description || ''}`.trim()) };
}

// envia um evento pelo Measurement Protocol, respeitando o consentimento guardado no pedido/teste.
// Atenção: o /mp/collect responde 2xx mesmo para eventos inválidos; HTTP ok NÃO prova que o evento foi processado.
// Por isso o modo teste passa antes pelo endpoint de validação, e a conferência final é no DebugView/relatórios.
export async function gaEvento(env, ga, nome, params = {}) {
  try {
    if (!ga || !ga.cid) return false;
    const db = env.DB;
    const cfg = await lerAnalytics(db);
    if (cfg.modo === 'desligado') return false;
    // consentimento vencido ou revogado depois da compra/teste: não envia
    if (!ga.t || agora() - ga.t > VALIDADE_CONSENT) { await evento(db, 'ga_bloqueado', null, `${nome}: consentimento vencido`); return false; }
    if (await db.prepare('SELECT 1 FROM ga_revogados WHERE cid=?').bind(ga.cid).first()) { await evento(db, 'ga_bloqueado', null, `${nome}: consentimento revogado`); return false; }
    if (!env.GA_API_SECRET) { await evento(db, 'ga_sem_segredo', null, nome); return false; }
    const corpo = montarCorpo(ga, nome, params);
    if (cfg.modo === 'teste') {
      const v = await gaValidar(env, cfg, corpo);
      if (v.mensagens.length) { await evento(db, 'ga_invalido', null, `${nome}: ${v.mensagens.join(' | ')}`.slice(0, 500)); return false; }
      await evento(db, 'ga_validado', null, nome);
    }
    const url = `${env.GA_MP_URL || MP_URL}?measurement_id=${encodeURIComponent(cfg.id)}&api_secret=${encodeURIComponent(env.GA_API_SECRET)}`;
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    if (r.status < 200 || r.status > 299) await evento(db, 'ga_erro', null, `${nome}: HTTP ${r.status}`);
    else await evento(db, 'ga_enviado', null, `${nome} (enviado; confirmar no DebugView/relatórios)`);
    return true;
  } catch (e) {
    await evento(env.DB, 'ga_erro', null, `${nome}: ${e.message}`);
    return false;
  }
}

// exemplos de cada evento do servidor, para o botão "Validar eventos no Google" do painel
export function exemplosServidor() {
  const ga = { cid: '1234567890.1797340000', sid: '1797340000', dbg: 1 };
  const item = [{ item_id: 'FULL', item_name: 'P2 Trader Center Full', item_category: 'full', item_variant: 'mensal', price: 99.9, quantity: 1 }];
  return [
    ['trial_start', montarCorpo(ga, 'trial_start', { trial_days: 15, items: [{ item_id: 'TESTE', item_name: 'Teste grátis', item_category: 'teste', quantity: 1 }] })],
    ['purchase', montarCorpo(ga, 'purchase', { transaction_id: 'P0-VALIDACAO', value: 99.9, currency: 'BRL', payment_type: 'pagamento_unico', items: item })],
    ['refund', montarCorpo(ga, 'refund', { transaction_id: 'P0-VALIDACAO', value: 99.9, currency: 'BRL', items: item })],
    ['subscription_renewal', montarCorpo(ga, 'subscription_renewal', { transaction_id: 'P0-1', currency: 'BRL', subscription_value: 99.9, items: item })],
    ['subscription_cancel', montarCorpo(ga, 'subscription_cancel', { transaction_id: 'P0-VALIDACAO', items: item })],
  ];
}

// revogação vinda do navegador: guarda o client_id revogado e apaga o vínculo dos pedidos.
// O identificador vem do cookie _ga, do cookie p2rev (revogação pendente) ou do corpo {cid} (nova tentativa).
// Revogar um identificador qualquer só impede envios ao GA; não dá acesso a nada.
export async function revogarGA(db, req) {
  let cid = ((req.headers.get('Cookie') || '').match(/(?:^|;\s*)_ga=GA\d\.\d\.(\d+\.\d+)/) || [])[1]
    || ((req.headers.get('Cookie') || '').match(/(?:^|;\s*)p2rev=(\d+\.\d+)/) || [])[1] || '';
  if (!cid) { try { const j = await req.json(); if (/^\d{1,20}\.\d{1,20}$/.test(String(j.cid || ''))) cid = String(j.cid); } catch {} }
  if (!cid) return false;
  await db.prepare('INSERT INTO ga_revogados(cid,quando) VALUES(?,?) ON CONFLICT(cid) DO UPDATE SET quando=excluded.quando').bind(cid, agora()).run();
  const r = await db.prepare("UPDATE pedidos SET ga='' WHERE ga LIKE ?").bind(`%"cid":"${cid}"%`).run();
  await evento(db, 'ga_revogado', null, `${r.meta.changes} pedido(s) desvinculado(s)`);
  return true;
}
// itens com o nome comercial do pacote (lido da tabela de preços)
export async function itensDoPedido(env, pedido) {
  const it = itensGA(pedido);
  if (String(pedido.plano || '').startsWith('PAC:')) {
    const pc = (await lerPrecos(env.DB)).pacotes.find((x) => x.id === pedido.plano.slice(4));
    if (pc) it[0].item_name = pc.nome;
  }
  return it;
}

export const lerGA = (pedido) => { try { return pedido && pedido.ga ? JSON.parse(pedido.ga) : null; } catch { return null; } };
