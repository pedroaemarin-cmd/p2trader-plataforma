// E-mails automaticos (Resend). Segredo: RESEND_API_KEY. Sem a chave, so registra no historico.
import { evento } from './db.js';
import { CODIGOS } from './passe.js';

const SITE = 'https://p2trader.com.br';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function moldura(titulo, corpoHtml) {
  return `<!doctype html><html><body style="margin:0;background:#0e0f13;font-family:Segoe UI,Arial,sans-serif;color:#edeef2">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table width="560" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto;max-width:560px;background:#17181f;border:1px solid #2c2e38;border-top:3px solid #f5b800;border-radius:10px">
<tr><td style="padding:24px 28px"><div style="color:#f5b800;font-weight:700;font-size:18px;letter-spacing:.5px">P2 TRADER</div>
<h1 style="font-size:20px;margin:18px 0 12px;color:#edeef2">${esc(titulo)}</h1>
<div style="font-size:15px;line-height:1.55;color:#c9cbd3">${corpoHtml}</div>
<p style="font-size:12px;color:#8a8d98;margin-top:28px">P2 TRADER - ${SITE.replace('https://', '')}<br>Dúvidas? É só responder este e-mail ou escrever para atendimento@p2trader.com.br.</p>
</td></tr></table></td></tr></table></body></html>`;
}
export const botao = (url, txt) => `<p style="margin:22px 0"><a href="${esc(url)}" style="background:#f5b800;color:#111;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px;display:inline-block">${esc(txt)}</a></p>`;

// versão em texto puro do e-mail (e-mails só com HTML caem mais no spam)
function textoSimples(titulo, html) {
  const t = html.replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2: $1')
    .replace(/<li[^>]*>/g, '- ').replace(/<br\s*\/?>|<\/(p|li|ol|ul|div)>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  return `P2 TRADER\n\n${titulo}\n\n${t}\n\n--\nP2 TRADER - p2trader.com.br\nDúvidas? É só responder este e-mail ou escrever para atendimento@p2trader.com.br.`;
}

export async function enviar(env, para, assunto, titulo, corpoHtml, clienteId) {
  const db = env.DB;
  // links para a área do cliente levam o e-mail do destinatário (ver cliente.js, parâmetro "para")
  corpoHtml = corpoHtml.replace(/href="https:\/\/p2trader\.com\.br\/conta"/g, `href="https://p2trader.com.br/conta?para=${encodeURIComponent(para)}"`);
  if (env.DEV) console.log('EMAIL', para, assunto, corpoHtml);
  if (!env.RESEND_API_KEY) { await evento(db, 'email_nao_enviado', clienteId, `${assunto} -> ${para} (sem RESEND_API_KEY)`); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_DE || 'P2 TRADER <atendimento@p2trader.com.br>',
        to: [para], subject: assunto, html: moldura(titulo, corpoHtml), text: textoSimples(titulo, corpoHtml),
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
  FLUXO: 'P2 Fluxo + Saldo de Agressão', GUARDIAO: 'P2 Guardião', SUPERDOM: 'P2 Super DOM', BOLETA: 'P2 Boleta Gradiente',
  RAIOX: 'P2 Raio-X do Dia', LIQUIDEZ: 'P2 Mapa de Liquidez', ABSORCAO: 'P2 Absorção e Iceberg', TERMOMETRO: 'P2 Termômetro',
  ANALISTA: 'P2 Analista Comportamental', REGIOES: 'P2 Mapa de Regiões', TUDO: 'Todas as ferramentas P2',
};
export const NOME_FULL = 'P2 Trader Center Full';
export function nomesProdutos(csv) {
  const l = String(csv).split(',');
  if (CODIGOS.every((c) => l.includes(c))) return NOME_FULL;
  return l.map((c) => NOMES[c] || c).join(', ');
}
export const diaBR = (t) => new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

const PASSOS = `<ol style="padding-left:18px"><li>Entre na sua área do cliente e baixe os arquivos. O guia de instalação em PDF vem dentro do zip.</li>
<li>No MT5, abra <b>Arquivo &gt; Abrir pasta de dados</b> e extraia o zip dentro dessa pasta.</li>
<li>Em <b>Ferramentas &gt; Opções &gt; Expert Advisors</b>, marque "Permitir WebRequest" e adicione <b>https://api.p2trader.com.br</b>.</li>
<li>No Navegador, em <b>Serviços</b>, clique com o botão direito em <b>P2_Licenca</b> e escolha Iniciar.</li></ol>`;

// mensagens prontas
export const MSG = {
  login: (url) => ['Seu link de acesso - P2 TRADER', 'Acesse sua área do cliente',
    `Clique no botão abaixo para entrar. O link vale por 20 minutos e só funciona uma vez.${botao(url, 'Entrar na área do cliente')}Se não foi você que pediu, ignore este e-mail.`],
  boasVindas: (nome, prods, ate, url) => ['Pagamento aprovado - bem-vindo à P2 TRADER', `Tudo certo, ${nome.split(' ')[0]}!`,
    `Seu acesso a <b>${esc(nomesProdutos(prods))}</b> está liberado até <b>${diaBR(ate)}</b>.${PASSOS}${botao(url, 'Ir para a área do cliente')}`],
  renovado: (prods, ate) => ['Pagamento aprovado - P2 TRADER', 'Assinatura renovada',
    `Recebemos o pagamento. <b>${esc(nomesProdutos(prods))}</b> continua liberado até <b>${diaBR(ate)}</b>.`],
  teste: (nome, dias, url) => ['Seu teste grátis da P2 TRADER', `Teste liberado, ${nome.split(' ')[0]}!`,
    `Você tem <b>${dias} ${dias === 1 ? 'dia' : 'dias'}</b> com todos os produtos, em conta demo.${PASSOS}${botao(url, 'Baixar os produtos')}`],
  recusado: (url) => ['Não conseguimos cobrar sua assinatura - P2 TRADER', 'Pagamento não aprovado',
    `A cobrança da sua assinatura foi recusada. O Mercado Pago vai tentar de novo nos próximos dias. Se preferir, confira o cartão cadastrado ou pague o período por Pix.${botao(url, 'Abrir área do cliente')}`],
  reembolso: (prods) => ['Reembolso confirmado - P2 TRADER', 'Reembolso confirmado',
    `O reembolso de <b>${esc(nomesProdutos(prods))}</b> foi feito e o acesso foi encerrado. O valor volta pelo mesmo meio de pagamento, no prazo do Mercado Pago.`],
  vencendo: (prods, ate, url) => ['Seu acesso vence em breve - P2 TRADER', 'Seu acesso está vencendo',
    `<b>${esc(nomesProdutos(prods))}</b> vence em <b>${diaBR(ate)}</b>. Para não parar no meio do pregão, renove pelo site.${botao(url, 'Renovar agora')}`],
  venceu: (prods, url) => ['Seu acesso venceu - P2 TRADER', 'Acesso encerrado',
    `O acesso a <b>${esc(nomesProdutos(prods))}</b> venceu e os produtos foram bloqueados. Quando quiser voltar, é só renovar.${botao(url, 'Renovar')}`],
  pedido: (id, cond) => [`Pedido #${id} recebido - P2 TRADER`, `Recebemos seu pedido #${id}`,
    `Consulte os documentos do pedido.<br><a style="color:#f5b800" href="${SITE}/termos">Termos de Uso</a><br><a style="color:#f5b800" href="${SITE}/privacidade">Política de Privacidade</a><br><br>Estas são as condições que você aceitou ao fazer o pedido.
<ul style="padding-left:18px">${cond.map((x) => `<li style="margin:6px 0">${esc(x)}</li>`).join('')}</ul>
O acesso é liberado assim que o Mercado Pago confirmar o pagamento. Se você não concluiu o pagamento, nada é cobrado e o pedido expira em 24 horas.`],
  renovaAnual: (prods, quando, valor, url) => ['Sua assinatura anual renova em 30 dias - P2 TRADER', 'Aviso de renovação anual',
    `Sua assinatura anual de <b>${esc(nomesProdutos(prods))}</b> será renovada automaticamente por volta de <b>${diaBR(quando)}</b>, no valor de <b>R$ ${Number(valor).toFixed(2).replace('.', ',')}</b> no cartão cadastrado. Se não quiser renovar, cancele na área do cliente antes dessa data.${botao(url, 'Abrir área do cliente')}`],
  fundadorFim: (quando, valor, url) => ['Sua condição de Cliente Fundador termina em breve - P2 TRADER', 'Fim da condição de Cliente Fundador',
    `Seus 12 meses com o preço de Cliente Fundador terminam em breve. A partir da cobrança de <b>${diaBR(quando)}</b> (aproximadamente), a mensalidade passa para o preço regular do plano Full: <b>R$ ${Number(valor).toFixed(2).replace('.', ',')}</b>. Se não quiser continuar, cancele na área do cliente antes dessa data, sem multa.${botao(url, 'Abrir área do cliente')}`],
  cancelada: (ate) => ['Assinatura cancelada - P2 TRADER', 'Assinatura cancelada',
    `Sua assinatura foi cancelada e não haverá novas cobranças. O acesso continua até <b>${diaBR(ate)}</b>.`],
};
