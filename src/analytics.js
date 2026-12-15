// Google Analytics 4: configuração, contexto de consentimento e eventos enviados pelo servidor (Measurement Protocol).
// Nunca envia dados pessoais: sem nome, e-mail, CPF/CNPJ, conta MT5, servidor da corretora, tokens ou valores de conta.
// Modos (painel, aba Lancamento): 'desligado' (padrão), 'teste' (só no navegador com a prévia, eventos em DebugView), 'ligado'.
// Segredo: GA_API_SECRET (Measurement Protocol), cadastrado pelo Pedro na Cloudflare.
import { cfgGet, cfgSet, evento } from './db.js';
import { NOME_FULL, nomesProdutos } from './email.js';
import { lerPrecos } from './precos.js';

export const GA_ID_PADRAO = 'G-NNQ3CT4RWK';
const MP_URL = 'https://www.google-analytics.com/mp/collect';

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
  return { cid: ga[1], sid, dbg: cfg.modo === 'teste' ? 1 : 0 };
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

// envia um evento pelo Measurement Protocol, respeitando o consentimento guardado no pedido/teste
export async function gaEvento(env, ga, nome, params = {}) {
  try {
    if (!ga || !ga.cid) return false;
    const cfg = await lerAnalytics(env.DB);
    if (cfg.modo === 'desligado') return false;
    if (!env.GA_API_SECRET) { await evento(env.DB, 'ga_sem_segredo', null, nome); return false; }
    const p = { ...params, engagement_time_msec: 1 };
    if (ga.sid) p.session_id = ga.sid;
    if (ga.dbg) p.debug_mode = 1;
    const corpo = { client_id: ga.cid, non_personalized_ads: true, consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' }, events: [{ name: nome, params: p }] };
    const url = `${env.GA_MP_URL || MP_URL}?measurement_id=${encodeURIComponent(cfg.id)}&api_secret=${encodeURIComponent(env.GA_API_SECRET)}`;
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    if (!r.ok && r.status !== 204) await evento(env.DB, 'ga_erro', null, `${nome}: HTTP ${r.status}`);
    return true;
  } catch (e) {
    await evento(env.DB, 'ga_erro', null, `${nome}: ${e.message}`);
    return false;
  }
}

export const lerGA = (pedido) => { try { return pedido && pedido.ga ? JSON.parse(pedido.ga) : null; } catch { return null; } };

// itens com o nome comercial do pacote (lido da tabela de preços)
export async function itensDoPedido(env, pedido) {
  const it = itensGA(pedido);
  if (String(pedido.plano || '').startsWith('PAC:')) {
    const pc = (await lerPrecos(env.DB)).pacotes.find((x) => x.id === pedido.plano.slice(4));
    if (pc) it[0].item_name = pc.nome;
  }
  return it;
}
