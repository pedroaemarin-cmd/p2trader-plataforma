// Servidor P2 TRADER (Cloudflare Worker): licencas, pagamento, area do cliente e site.
import { garantirBanco } from './db.js';
import { montarPasse } from './passe.js';
import { admin } from './admin.js';
import { chaveExiste } from './chave.js';
import { webhook, criarCheckout, criarTeste } from './mp.js';
import { paginaInicio, paginaComprar, paginaObrigado, paginaTexto } from './loja.js';
import { areaCliente } from './cliente.js';
import { rotinaDiaria } from './rotina.js';

const texto = (t, status = 200) => new Response(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      await garantirBanco(env.DB);
      // www -> dominio principal
      if (url.hostname === 'www.p2trader.com.br') return Response.redirect('https://p2trader.com.br' + p + url.search, 301);

      // MT5 (servico P2 Licenca)
      if (p === '/v1/passe') {
        if (req.method !== 'POST') return texto('use POST', 405);
        if (!(await chaveExiste(env.DB))) return texto('SERVIDOR SEM CHAVE', 503);
        const passe = await montarPasse(env, await req.formData());
        return passe ? texto(passe) : texto('DADOS INVALIDOS', 400);
      }
      if (p === '/v1/saude') return texto('ok');

      // Mercado Pago e compra
      if (p === '/v1/mp/webhook' && req.method === 'POST') return await webhook(req, env, url, ctx);
      if (p === '/v1/checkout' && req.method === 'POST') {
        const f = await req.formData();
        try { return Response.redirect(await criarCheckout(env, f), 303); }
        catch (e) { return await paginaComprar(env, e.message, f, req); }
      }
      if (p === '/v1/teste' && req.method === 'POST') {
        const f = await req.formData();
        try { const r = await criarTeste(env, f); return paginaObrigado(`Teste grátis liberado por ${r.dias} dias, só em conta demo. Enviamos o passo a passo para o seu e-mail.`, req); }
        catch (e) { return await paginaComprar(env, e.message, f, req); }
      }

      // painel do dono
      if (p === '/admin' || p.startsWith('/admin/')) return await admin(req, env, url);

      // area do cliente
      if (p === '/conta' || p.startsWith('/conta/')) return await areaCliente(req, env, url);

      // site
      if (p === '/robots.txt') return texto(url.hostname.startsWith('api.') ? 'User-agent: *\nDisallow: /\n' : 'User-agent: *\nDisallow: /admin\nDisallow: /conta\nDisallow: /v1\n');
      if (p === '/' ) return url.hostname.startsWith('api.') ? Response.redirect('https://p2trader.com.br/', 302) : paginaInicio(req);
      if (p === '/precos' || p === '/comprar') return await paginaComprar(env, '', null, req);
      if (p === '/obrigado') return paginaObrigado('', req);
      if (p === '/termos') return paginaTexto('Termos de uso', req);
      if (p === '/privacidade') return paginaTexto('Política de privacidade', req);
      if (p === '/manuais') return paginaTexto('Manuais', req);
      return texto('Página não encontrada', 404);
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
