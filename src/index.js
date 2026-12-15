// Servidor de licencas P2 TRADER (Cloudflare Worker)
import { garantirBanco } from './db.js';
import { montarPasse } from './passe.js';
import { admin } from './admin.js';
import { chaveExiste } from './chave.js';
import { webhook, criarCheckout, criarTeste } from './mp.js';
import { paginaComprar, paginaObrigado } from './loja.js';

const texto = (t, status = 200) => new Response(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      await garantirBanco(env.DB);

      // consulta do servico P2 Licenca (MT5)
      if (url.pathname === '/v1/passe') {
        if (req.method !== 'POST') return texto('use POST', 405);
        if (!(await chaveExiste(env.DB))) return texto('SERVIDOR SEM CHAVE', 503);
        const p = await montarPasse(env, await req.formData());
        return p ? texto(p) : texto('DADOS INVALIDOS', 400);
      }

      // Mercado Pago
      if (url.pathname === '/v1/mp/webhook' && req.method === 'POST') return await webhook(req, env, url, ctx);
      if (url.pathname === '/v1/checkout' && req.method === 'POST') {
        try {
          const destino = await criarCheckout(env, await req.formData());
          return Response.redirect(destino, 303);
        } catch (e) { return await paginaComprar(env, e.message); }
      }
      if (url.pathname === '/v1/teste' && req.method === 'POST') {
        try { const r = await criarTeste(env, await req.formData()); return paginaObrigado(`Teste gratis liberado por ${r.dias} dias, so em conta demo.`); }
        catch (e) { return await paginaComprar(env, e.message); }
      }
      if (url.pathname === '/comprar') return await paginaComprar(env, '');
      if (url.pathname === '/obrigado') return paginaObrigado('');

      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return await admin(req, env, url);

      if (url.pathname === '/v1/saude') return texto('ok');
      if (url.pathname === '/robots.txt') return texto('User-agent: *\nDisallow: /\n');
      return texto('P2 TRADER', 404);
    } catch (e) {
      console.error(e);
      return texto('ERRO INTERNO', 500);
    }
  },
};
