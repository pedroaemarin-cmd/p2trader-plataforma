// Servidor P2 TRADER (Cloudflare Worker): licenças, pagamento, área do cliente e site.
import { garantirBanco } from './db.js';
import { montarPasse } from './passe.js';
import { admin } from './admin.js';
import { chaveExiste } from './chave.js';
import { webhook, criarCheckout, criarTeste } from './mp.js';
import { paginaObrigado } from './loja.js';
import { areaCliente } from './cliente.js';
import { rotinaDiaria } from './rotina.js';
import { lerAnalytics, gaAtivo, contextoGA, paginaRastreavel, revogarGA } from './analytics.js';
import { lancamento, emPrevia, moldura, emBreve, paginaPrecos, paginaRevisar, servirEstatico } from './site.js';

const texto = (t, status = 200) => new Response(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

const SEGURANCA = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'none'; form-action 'self' https://*.mercadopago.com.br https://*.mercadopago.com; frame-ancestors 'none'; base-uri 'self'",
};

// páginas da área do cliente e do obrigado vêm só com o conteúdo; aqui entram na moldura do site
// CSP para páginas com GA4, conforme o guia oficial do Google (GA4 sem recursos de anúncios + service worker do gtag)
const CSP_GA = "default-src 'self'; img-src 'self' data: https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self' https://*.googletagmanager.com; connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.google.com; frame-src https://www.googletagmanager.com; form-action 'self' https://*.mercadopago.com.br https://*.mercadopago.com; frame-ancestors 'none'; base-uri 'self'";


const origem = 'https://p2trader.com.br';
const nomes = {
  "/": "Início",
  "/precos": "Planos e preços",
  "/boleta-gradiente-mt5": "Boleta Gradiente",
  "/super-dom-mt5": "Super DOM",
  "/guardiao-mt5": "Guardião",
  "/footprint-mt5": "P2 Fluxo (com Saldo de Agressão)",
  "/mapa-de-liquidez-mt5": "Mapa de Liquidez",
  "/absorcao-iceberg-mt5": "Absorção e Iceberg",
  "/mapa-de-regioes-mt5": "Mapa de Regiões",
  "/raio-x-do-dia-mt5": "Raio-X do Dia",
  "/termometro-ibovespa-mt5": "Termômetro Ibovespa",
  "/analista-comportamental-mt5": "Analista Comportamental",
  "/calendario-trader-2027": "Calendário Trader 2027",
  "/termos": "Termos de uso",
  "/privacidade": "Política de privacidade"
};
const rotas = Object.keys(nomes);

function otimizarPublica(html, p) {
  const url = origem + p;
  if (!Object.hasOwn(nomes, p) || !html.includes('<link rel="canonical" href="' + url + '"') || /<meta[^>]+noindex/i.test(html)) return html;
  const org = origem + '/#empresa', site = origem + '/#site';
  const graph = [
    { '@type': 'Organization', '@id': org, name: 'P2 Trader Center', alternateName: 'P2 Trader', url: origem + '/', logo: origem + '/assets/marca.webp' },
    { '@type': 'WebSite', '@id': site, name: 'P2 Trader Center', url: origem + '/', publisher: { '@id': org }, inLanguage: 'pt-BR' }
  ];
  const page = { '@type': 'WebPage', '@id': url + '#pagina', url, name: p === '/' ? 'P2 Trader Center' : nomes[p], isPartOf: { '@id': site }, inLanguage: 'pt-BR' };
  if (p !== '/') page.breadcrumb = { '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Início', item: origem + '/' },
    { '@type': 'ListItem', position: 2, name: nomes[p], item: url }
  ] };
  if (p.endsWith('-mt5')) page.mainEntity = { '@type': 'SoftwareApplication', name: nomes[p],
    applicationCategory: 'FinanceApplication', softwareRequirements: 'MetaTrader 5', publisher: { '@id': org }, url };
  graph.push(page);
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
  const estilo = '<style>p a[href]:not(.btn){text-decoration:underline;text-underline-offset:.18em}</style>';
  html = html.replace('</head>', estilo + '<script type="application/ld+json">' + json + '</script></head>');
  if (p !== '/') return html;
  const medidas = { 'marca.webp': [637,320], 'boleta-grade.webp': [1500,482], 'boleta-painel.webp': [452,900],
    'boleta-graficos.webp': [1500,470], 'dom-grafico.webp': [1200,440] };
  return html.replace(/<img\b[^>]*>/gi, tag => {
    const nome = tag.match(/src="\/assets\/([^"]+)"/)?.[1];
    if (!Object.hasOwn(medidas, nome) || /\s(width|height)=/i.test(tag)) return tag;
    const [w,h] = medidas[nome];
    const extra = nome === 'boleta-grade.webp' ? ' fetchpriority="high"' :
      ['boleta-graficos.webp','dom-grafico.webp'].includes(nome) ? ' loading="lazy" style="height:auto"' : '';
    return tag.replace('<img', '<img width="' + w + '" height="' + h + '"' + extra);
  });
}

async function finalizar(env, req, r, p) {
  const t = r.headers.get('X-P2-Moldura'), refresh = r.headers.get('Refresh');
  if (t) r = await moldura(env, decodeURIComponent(t), await r.text());
  let out = new Response(r.body, r);
  if (refresh) out.headers.set('Refresh', refresh);
  // api.p2trader.com.br também responde as páginas do site: fora das APIs, não indexar (conteúdo duplicado)
  if (new URL(req.url).hostname.startsWith('api.') && !p.startsWith('/v1')) out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  for (const [k, v] of Object.entries(SEGURANCA)) if (!out.headers.has(k)) out.headers.set(k, v);
  // confirmações (onsubmit) do painel e da área do cliente
  if (p.startsWith('/admin') || p.startsWith('/conta')) out.headers.set('Content-Security-Policy', SEGURANCA['Content-Security-Policy'].replace("script-src 'none'", "script-src 'unsafe-inline'"));
  // GA4 + consentimento: só em páginas públicas, e só se o modo permitir (o gtag só carrega depois do "Aceitar")
  else if (paginaRastreavel(p) && (out.headers.get('Content-Type') || '').includes('text/html')) {
    if (req.method === 'GET' && out.status === 200 && new URL(req.url).origin === origem && rotas.includes(p)) {
      const headers = new Headers(out.headers);
      for (const k of ['Content-Length', 'ETag', 'Last-Modified']) headers.delete(k);
      out = new Response(otimizarPublica(await out.text(), p), { headers });
    }
    const cfg = await lerAnalytics(env.DB);
    if (cfg.modo !== 'desligado' && gaAtivo(cfg, await emPrevia(req, env.DB))) {
      const h = (await out.text()).replace('</head>', `<script src="/assets/p2-consent.js?v=6" defer data-ga="${cfg.id}"${cfg.modo === 'teste' ? ' data-debug="1"' : ''}></script></head>`);
      const hd = new Headers(out.headers);
      hd.set('Content-Security-Policy', CSP_GA);
      hd.delete('Content-Length');
      out = new Response(h, { status: out.status, headers: hd });
    }
  }
  return out;
}

async function rotear(req, env, ctx) {
  const url = new URL(req.url);
  const p = url.pathname;
  const db = env.DB;
  if (url.hostname === 'www.p2trader.com.br') return Response.redirect('https://p2trader.com.br' + p + url.search, 301);

  // imagens e fontes sempre podem ser servidas
  if (p.startsWith('/assets/') || p.startsWith('/fonts/') || p.startsWith('/downloads/')) return env.ASSETS.fetch(req);
  await garantirBanco(db);

  // MT5 (serviço P2 Licença) - sempre disponível
  if (p === '/v1/passe') {
    if (req.method !== 'POST') return texto('use POST', 405);
    if (!(await chaveExiste(db))) return texto('SERVIDOR SEM CHAVE', 503);
    const passe = await montarPasse(env, await req.formData());
    return passe ? texto(passe) : texto('DADOS INVALIDOS', 400);
  }
  if (p === '/v1/saude') return texto('ok');
  // revogação do consentimento analítico (chamada pelo banner antes de apagar os cookies _ga)
  if (p === '/v1/consentimento' && req.method === 'POST') { await revogarGA(db, req); return new Response(null, { status: 204 }); }
  if (p === '/v1/mp/webhook' && req.method === 'POST') return webhook(req, env, url, ctx);

  // painel do dono e área do cliente - sempre disponíveis
  if (p === '/admin' || p.startsWith('/admin/')) return admin(req, env, url);
  if (p === '/conta' || p.startsWith('/conta/')) return areaCliente(req, env, url);
  if (p === '/obrigado') return paginaObrigado('');

  // lançamento controlado
  const l = await lancamento(db);
  const previa = await emPrevia(req, db);
  const vende = l.vendas || previa;
  const ga = contextoGA(req, await lerAnalytics(db), previa);
  const aberto = l.site || previa;

  if (p === '/v1/checkout' && req.method === 'POST') {
    const f = await req.formData();
    if (!vende) return paginaPrecos(env, { erro: 'a contratação pelo site ainda não foi aberta.', vende: false });
    try { return Response.redirect(await criarCheckout(env, f, req, ga), 303); }
    catch (e) { return paginaRevisar(env, f, e.message); }
  }
  if (p === '/v1/teste' && req.method === 'POST') {
    const f = await req.formData();
    if (!vende) return paginaPrecos(env, { erro: 'o teste grátis ainda não foi aberto.', vende: false });
    try { const r = await criarTeste(env, f, req, ga); return paginaObrigado(`Teste grátis liberado por ${r.dias} ${r.dias === 1 ? 'dia' : 'dias'}, só em conta demo. Enviamos o passo a passo para o seu e-mail. Se não chegar em alguns minutos, confira a caixa de spam e marque como "não é spam".`); }
    catch (e) { return paginaPrecos(env, { erro: e.message, form: f, vende }); }
  }

  if (p === '/robots.txt') {
    if (url.hostname.startsWith('api.') || !l.site) return texto('User-agent: *\nDisallow: /\n');
    return texto('User-agent: *\nDisallow: /admin\nDisallow: /conta\nDisallow: /v1\nSitemap: https://p2trader.com.br/sitemap.xml\n');
  }
  if (p === '/sitemap.xml' && l.site) {
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rotas.map((r) => `<url><loc>https://p2trader.com.br${r}</loc></url>`).join('')}</urlset>`,
      { headers: { 'Content-Type': 'application/xml' } });
  }
  if (url.hostname.startsWith('api.') && p === '/') return Response.redirect('https://p2trader.com.br/', 302);


  if (!aberto) return emBreve(env);
  if (p === '/precos' || p === '/comprar') return paginaPrecos(env, { vende, indexar: l.site && p === '/precos' });
  if (p === '/precos/revisar') {
    if (!vende) return new Response(null, { status: 303, headers: { Location: '/precos' } });
    const f = new FormData();
    for (const [k, v] of url.searchParams) f.append(k, v);
    return paginaRevisar(env, f);
  }
  const r = await servirEstatico(env, req, l.site);
  if (r.status === 404) return moldura(env, 'Página não encontrada', '<section class="section"><div class="wrap p2app"><h1>Página não encontrada<span class="gold">.</span></h1><p><a class="gold" href="/">Voltar ao início</a></p></div></section>', '', 404);
  return r;
}

export default {
  async fetch(req, env, ctx) {
    try {
      return await finalizar(env, req, await rotear(req, env, ctx), new URL(req.url).pathname);
    } catch (e) {
      console.error(e);
      return texto('ERRO INTERNO', 500);
    }
  },
  async scheduled(evt, env, ctx) {
    await garantirBanco(env.DB);
    ctx.waitUntil(rotinaDiaria(env));
  },
};
