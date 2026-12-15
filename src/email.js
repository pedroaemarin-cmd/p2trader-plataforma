// E-mails automaticos (Resend). Segredo: RESEND_API_KEY. Sem a chave, so registra no historico.
import { evento } from './db.js';

const SITE = 'https://p2trader.com.br';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function moldura(titulo, corpoHtml) {
  return `<!doctype html><html><body style="margin:0;background:#0e0f13;font-family:Segoe UI,Arial,sans-serif;color:#edeef2">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#17181f;border:1px solid #2c2e38;border-top:3px solid #f5b800;border-radius:10px">
<tr><td style="padding:24px 28px"><div style="color:#f5b800;font-weight:700;font-size:18px;letter-spacing:.5px">P2 TRADER</div>
<h1 style="font-size:20px;margin:18px 0 12px;color:#edeef2">${esc(titulo)}</h1>
<div style="font-size:15px;line-height:1.55;color:#c9cbd3">${corpoHtml}</div>
<p style="font-size:12px;color:#8a8d98;margin-top:28px">P2 TRADER - ${SITE.replace('https://', '')}<br>Este e-mail foi enviado automaticamente. Para falar com a gente, responda pela sua area do cliente.</p>
</td></tr></table></td></tr></table></body></html>`;
}
export const botao = (url, txt) => `<p style="margin:22px 0"><a href="${esc(url)}" style="background:#f5b800;color:#111;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px;display:inline-block">${esc(txt)}</a></p>`;

export async function enviar(env, para, assunto, titulo, corpoHtml, clienteId) {
  const db = env.DB;
  if (env.DEV) console.log('EMAIL', para, assunto, corpoHtml);
  if (!env.RESEND_API_KEY) { await evento(db, 'email_nao_enviado', clienteId, `${assunto} -> ${para} (sem RESEND_API_KEY)`); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_DE || 'P2 TRADER <nao-responda@p2trader.com.br>',
        to: [para], subject: assunto, html: moldura(titulo, corpoHtml),
        ...(env.EMAIL_RESPOSTA ? { reply_to: env.EMAIL_RESPOSTA } : {}),
      }),
    });
    if (!r.ok) { await evento(db, 'email_erro', clienteId, `${assunto} -> ${para}: ${r.status} ${(await r.text()).slice(0, 200)}`); return false; }
    await evento(db, 'email', clienteId, `${assunto} -> ${para}`);
    return true;
  } catch (e) {
    await evento(db, 'email_erro', clienteId, `${assunto}: ${e.message}`);
    return false;
  }
}

const NOMES = {
  FLUXO: 'P2 Fluxo + Saldo de Agressao', GUARDIAO: 'P2 Guardiao', SUPERDOM: 'P2 Super DOM', BOLETA: 'Boleta Gradiente',
  RAIOX: 'Raio-X do Dia', LIQUIDEZ: 'Mapa de Liquidez', ABSORCAO: 'Absorcao e Iceberg', TERMOMETRO: 'Termometro',
  ANALISTA: 'Analista Comportamental', AJUSTE: 'Painel de Ajuste e Vencimento', REGIOES: 'Mapa de Regioes', TUDO: 'Suite completa P2 TRADER',
};
export const nomesProdutos = (csv) => String(csv).split(',').map((c) => NOMES[c] || c).join(', ');
export const diaBR = (t) => new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

const PASSOS = `<ol style="padding-left:18px"><li>Entre na sua area do cliente e baixe os arquivos.</li>
<li>No MT5, abra <b>Arquivo &gt; Abrir pasta de dados</b> e extraia o zip dentro dessa pasta.</li>
<li>Em <b>Ferramentas &gt; Opcoes &gt; Expert Advisors</b>, marque "Permitir WebRequest" e adicione <b>https://api.p2trader.com.br</b>.</li>
<li>No Navegador, em <b>Servicos</b>, clique com o botao direito em <b>P2_Licenca</b> e escolha Iniciar.</li></ol>`;

// mensagens prontas
export const MSG = {
  login: (url) => ['Seu link de acesso - P2 TRADER', 'Acesse sua area do cliente',
    `Clique no botao abaixo para entrar. O link vale por 20 minutos e so funciona uma vez.${botao(url, 'Entrar na area do cliente')}Se nao foi voce que pediu, ignore este e-mail.`],
  boasVindas: (nome, prods, ate, url) => ['Pagamento aprovado - bem-vindo a P2 TRADER', `Tudo certo, ${nome.split(' ')[0]}!`,
    `Seu acesso a <b>${esc(nomesProdutos(prods))}</b> esta liberado ate <b>${diaBR(ate)}</b>.${PASSOS}${botao(url, 'Ir para a area do cliente')}`],
  renovado: (prods, ate) => ['Pagamento aprovado - P2 TRADER', 'Assinatura renovada',
    `Recebemos o pagamento. <b>${esc(nomesProdutos(prods))}</b> continua liberado ate <b>${diaBR(ate)}</b>.`],
  teste: (nome, dias, url) => ['Seu teste gratis da P2 TRADER', `Teste liberado, ${nome.split(' ')[0]}!`,
    `Voce tem <b>${dias} dias</b> com todos os produtos, em conta demo.${PASSOS}${botao(url, 'Baixar os produtos')}`],
  recusado: (url) => ['Nao conseguimos cobrar sua assinatura - P2 TRADER', 'Pagamento nao aprovado',
    `A cobranca da sua assinatura foi recusada. O Mercado Pago vai tentar de novo nos proximos dias. Se preferir, confira o cartao cadastrado ou pague o periodo por Pix na sua area do cliente.${botao(url, 'Abrir area do cliente')}`],
  reembolso: (prods) => ['Reembolso confirmado - P2 TRADER', 'Reembolso confirmado',
    `O reembolso de <b>${esc(nomesProdutos(prods))}</b> foi feito e o acesso foi encerrado. O valor volta pelo mesmo meio de pagamento, no prazo do Mercado Pago.`],
  vencendo: (prods, ate, url) => ['Seu acesso vence em breve - P2 TRADER', 'Seu acesso esta vencendo',
    `<b>${esc(nomesProdutos(prods))}</b> vence em <b>${diaBR(ate)}</b>. Para nao parar no meio do pregao, renove pela sua area do cliente.${botao(url, 'Renovar agora')}`],
  venceu: (prods, url) => ['Seu acesso venceu - P2 TRADER', 'Acesso encerrado',
    `O acesso a <b>${esc(nomesProdutos(prods))}</b> venceu e os produtos foram bloqueados. Quando quiser voltar, e so renovar.${botao(url, 'Renovar')}`],
  cancelada: (ate) => ['Assinatura cancelada - P2 TRADER', 'Assinatura cancelada',
    `Sua assinatura foi cancelada e nao havera novas cobrancas. O acesso continua ate <b>${diaBR(ate)}</b>.`],
};
