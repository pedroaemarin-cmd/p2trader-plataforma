// Site comercial: arquivos estáticos (pasta public) + páginas dinâmicas na mesma identidade visual.
// Lançamento controlado: site e vendas fechados até o Pedro abrir no painel; a "prévia" libera tudo só no navegador dele.
import { agora, cfgGet, cfgSet } from './db.js';
import { hex } from './chave.js';
import { lerPrecos } from './precos.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

// ---------- lançamento e prévia -----------------------------------------------
export async function lancamento(db) {
  const s = await cfgGet(db, 'lancamento');
  return { site: false, vendas: false, ...(s ? JSON.parse(s) : {}) };
}
export async function salvarLancamento(db, l) { await cfgSet(db, 'lancamento', JSON.stringify(l)); }

async function chavePrevia(db) {
  let k = await cfgGet(db, 'previa_key');
  if (!k) { k = hex(crypto.getRandomValues(new Uint8Array(32))); await cfgSet(db, 'previa_key', k); }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
export async function cookiePrevia(db, host = '') {
  const exp = agora() + 14 * 86400;
  const sig = hex(await crypto.subtle.sign('HMAC', await chavePrevia(db), new TextEncoder().encode('prev' + exp)));
  const dom = host.endsWith('p2trader.com.br') ? '; Domain=p2trader.com.br' : '';
  return `p2prev=${exp}.${sig}; Path=/${dom}; HttpOnly; Secure; SameSite=Lax; Max-Age=${14 * 86400}`;
}
export async function emPrevia(req, db) {
  const m = (req.headers.get('Cookie') || '').match(/p2prev=(\d+)\.([0-9a-f]{64})/);
  if (!m || Number(m[1]) < agora()) return false;
  return hex(await crypto.subtle.sign('HMAC', await chavePrevia(db), new TextEncoder().encode('prev' + m[1]))) === m[2];
}

// ---------- moldura (cabeçalho, rodapé e CSS das páginas aprovadas) -------------------
let modelo = null;
async function lerModelo(env) {
  if (modelo) return modelo;
  const r = await env.ASSETS.fetch(new Request('https://p2trader.com.br/precos'));
  modelo = await r.text();
  return modelo;
}

export const CSS_APP = `
.p2app{padding:52px 0 84px}.p2app h1{font-family:Montserrat,Inter,Arial,sans-serif;font-size:clamp(30px,4vw,44px);letter-spacing:-.04em;line-height:1.1;margin:10px 0 8px}
.p2app .bx{background:linear-gradient(145deg,#191c24,#14171e);border:1px solid var(--line);border-radius:13px;padding:22px 24px;margin:18px 0}
.p2app h2{font-size:12px;color:var(--gold);letter-spacing:.18em;text-transform:uppercase;margin:0 0 14px;font-weight:800}
.p2app table{width:100%;border-collapse:collapse}.p2app td,.p2app th{padding:11px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle;font-size:14px}
.p2app th{color:var(--dim);font-size:11px;letter-spacing:.08em;text-transform:uppercase;font-weight:700}.p2app td a{color:var(--gold)}
.p2app label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}
.p2app input[type=text],.p2app input[type=email],.p2app input:not([type]),.p2app select{background:#0f1117;border:1px solid #333744;color:var(--ink);border-radius:8px;padding:11px 12px;font:inherit;width:100%}
.p2app input:focus,.p2app select:focus{outline:2px solid var(--gold);outline-offset:1px;border-color:transparent}
.p2app input[type=checkbox],.p2app input[type=radio]{width:18px;height:18px;accent-color:#F5B800;vertical-align:-3px;margin:0 8px 0 0}
.p2app .row{display:flex;flex-wrap:wrap;gap:12px;align-items:end;margin:10px 0}.p2app .row>label{flex:1;min-width:190px}
.p2app button,.p2app .bt{display:inline-flex;align-items:center;justify-content:center;border:1px solid transparent;border-radius:9px;padding:12px 18px;font-weight:750;font-size:14px;cursor:pointer;min-height:44px;background:var(--gold);color:#14120b;text-decoration:none;font-family:inherit}
.p2app button:hover,.p2app .bt:hover{background:#ffe06a}.p2app button.sec,.p2app .bt.sec{background:transparent;border-color:#3b404d;color:var(--ink)}.p2app button.sec:hover,.p2app .bt.sec:hover{border-color:var(--gold);color:var(--gold)}
.p2app button.red{background:#c83a3a;color:#fff}.p2app button.full{width:100%;margin-top:14px}
.p2app .ok{color:var(--green)}.p2app .bad{color:#ef6b6b}.p2app .dim{color:var(--muted)}.p2app .small{font-size:13px}
.p2app .msg{padding:13px 16px;border-radius:10px;background:#16231d;border:1px solid #2f6b52;margin:16px 0}.p2app .msg.e{background:#2a1a1a;border-color:#7a3434}
.p2app .preco{white-space:nowrap;text-align:right}.p2app .tot{font-size:13px;color:var(--muted);margin-top:8px}
.p2app ol li{margin:6px 0}.p2app td label input{flex:none}
@media(max-width:620px){.p2app .cat{display:none}.p2app .bx{padding:16px 14px}.p2app td,.p2app th{padding:10px 5px}}`;

// devolve a página completa: titulo, conteúdo do <main>, sem indexação
export async function moldura(env, titulo, mainHtml, descricao, status = 200) {
  let h = await lerModelo(env);
  h = h.replace(/<title>[^<]*<\/title>/, `<title>${esc(titulo)} | P2 Trader Center</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(descricao || 'P2 Trader Center')}">`)
    .replace(/<link rel="canonical"[^>]*>/, '')
    .replace('</head>', `<style>${CSS_APP}</style></head>`);
  const i = h.indexOf('<main>'), j = h.indexOf('</main>');
  h = h.slice(0, i) + '<main>' + mainHtml + h.slice(j);
  return new Response(h, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

export function emBreve(env) {
  return moldura(env, 'Em breve', `<section class="pricing-intro"><div class="wrap p2app"><span class="eyebrow">P2 Trader Center</span>
<h1>Estamos quase <span class="gold">lá.</span></h1><p class="lead">As ferramentas P2 para MetaTrader 5 chegam em breve.</p>
<p class="dim">Já é cliente? Acesse a <a class="gold" href="/conta">área do cliente</a>.</p></div></section>`);
}

// ---------- página de preços (dinâmica) -------------------------------------------
export const CATALOGO = [
  ['BOLETA', 'P2 Boleta Gradiente', '/boleta-gradiente-mt5', 'Execução'],
  ['SUPERDOM', 'P2 Super DOM', '/super-dom-mt5', 'Execução'],
  ['GUARDIAO', 'P2 Guardião', '/guardiao-mt5', 'Risco e desempenho'],
  ['FLUXO', 'P2 Fluxo (com Saldo de Agressão)', '/footprint-mt5', 'Fluxo de ordens'],
  ['LIQUIDEZ', 'P2 Mapa de Liquidez', '/mapa-de-liquidez-mt5', 'Fluxo de ordens'],
  ['ABSORCAO', 'P2 Absorção e Iceberg', '/absorcao-iceberg-mt5', 'Fluxo de ordens'],
  ['REGIOES', 'P2 Mapa de Regiões', '/mapa-de-regioes-mt5', 'Análise de mercado'],
  ['RAIOX', 'P2 Raio-X do Dia', '/raio-x-do-dia-mt5', 'Análise de mercado'],
  ['TERMOMETRO', 'P2 Termômetro', '/termometro-ibovespa-mt5', 'Análise de mercado'],
  ['ANALISTA', 'P2 Analista Comportamental', '/analista-comportamental-mt5', 'Risco e desempenho'],
];

const camposCliente = (v = {}) => `<div class="row"><label>Nome completo<input name="nome" required autocomplete="name" value="${esc(v.nome)}"></label>
<label>E-mail<input type="email" name="email" required autocomplete="email" value="${esc(v.email)}"></label></div>
<div class="row"><label>CPF ou CNPJ<input name="cpf" inputmode="numeric" placeholder="somente números" value="${esc(v.cpf)}"></label>
<label>Número da conta MT5<input name="login" inputmode="numeric" required value="${esc(v.login)}"></label>
<label>Servidor da corretora<input name="srv" list="srvs" required placeholder="ClearInvestimentos-PRD" value="${esc(v.srv)}"></label></div>
<datalist id="srvs"><option value="ClearInvestimentos-PRD"><option value="ClearInvestimentos-DEMO"></datalist>
<p class="dim small">O número da conta e o servidor aparecem no MetaTrader 5 em Arquivo &gt; Abrir uma conta. A licença fica ligada a essa conta; dá para trocar depois na área do cliente.</p>`;

// erro: texto; form: FormData do envio anterior (mantém o que a pessoa digitou); vende: vendas abertas (ou prévia)
export async function paginaPrecos(env, { erro = '', form = null, vende = false } = {}) {
  const p = await lerPrecos(env.DB);
  const v = form ? Object.fromEntries(['nome', 'email', 'cpf', 'login', 'srv', 'modo', 'meses'].map((k) => [k, form.get(k) || ''])) : {};
  const marc = new Set(form ? form.getAll('p') : []);
  const ck = (c) => (marc.has(c) ? 'checked' : '');
  const sel = (n, val, txt, padrao) => `<option value="${val}" ${(v[n] || padrao) === val ? 'selected' : ''}>${txt}</option>`;
  const anualSuite = p.suite * 12 * (1 - p.anual / 100);
  const itens = CATALOGO.filter(([c]) => p.produtos[c] > 0);
  const caixa = (val) => (vende ? `<input type="checkbox" name="p" value="${val}" ${ck(val)}>` : '');

  const cards = `<div class="plans">
${p.suite > 0 ? `<article class="plan full"><span class="eyebrow">Suíte completa</span><h3>P2 Full</h3><div class="price">${brl(p.suite)} <small>/mês</small></div>
<p>As 10 ferramentas, incluindo o Saldo de Agressão no P2 Fluxo, e as que forem lançadas depois.</p>
<ul class="checklist"><li>Anual: ${brl(anualSuite)} (${p.anual}% de desconto)</li><li>Até 2 contas MT5 ao mesmo tempo</li></ul>
<a class="btn primary" href="${vende ? '#comprar' : '#teste'}">${vende ? 'Assinar' : 'Teste grátis'} →</a></article>` : ''}
<article class="plan"><span class="eyebrow">Monte seu plano</span><h3>Só o que você usa</h3><div class="price">${itens.length ? brl(Math.min(...itens.map(([c]) => p.produtos[c]))) : '-'} <small>/mês, a partir de</small></div>
<p>Escolha as ferramentas na tabela abaixo.</p><ul class="checklist"><li>${p.desc3}% de desconto com 3 ou mais</li><li>${p.desc5}% de desconto com 5 ou mais</li></ul></article>
<article class="plan"><span class="eyebrow">Teste grátis</span><h3>${p.teste_dias} dias</h3><div class="price">R$ 0 <small>sem cartão</small></div>
<p>Todas as ferramentas em conta demo, para conhecer antes de contratar.</p><ul class="checklist"><li>Só em conta de demonstração</li><li>Um teste por pessoa e por conta</li></ul>
<a class="btn ghost" href="#teste">Liberar teste →</a></article></div>
${p.combos.length ? `<div class="plans" style="margin-top:16px">${p.combos.map((c, i) => `<article class="plan"><span class="eyebrow">Combo</span><h3>${esc(c.nome)}</h3><div class="price">${brl(c.preco)} <small>/mês</small></div>
<p>${esc(c.produtos.map((x) => (CATALOGO.find((k) => k[0] === x) || [x, x])[1]).join(', '))}</p>${vende ? `<label class="dim small" style="margin-top:10px;flex-direction:row"><input type="checkbox" name="p" value="COMBO:${i}" form="fcompra" ${ck('COMBO:' + i)}> escolher este combo</label>` : ''}</article>`).join('')}</div>` : ''}`;

  const tabela = `<div class="tablewrap"><table><thead><tr><th>Ferramenta</th><th class="cat">Categoria</th><th class="preco">Mensalidade</th></tr></thead><tbody>
${p.suite > 0 && vende ? `<tr><td><label style="flex-direction:row;color:var(--ink)">${caixa('TUDO')}<b>P2 Full - suíte completa</b></label></td><td class="cat"></td><td class="preco">${brl(p.suite)}/mês</td></tr>` : ''}
${itens.map(([c, n, url, cat]) => `<tr><td><label style="flex-direction:row;color:var(--ink)">${caixa(c)}<a href="${url}">${esc(n)}</a></label></td><td class="cat">${esc(cat)}</td><td class="preco">${brl(p.produtos[c])}/mês</td></tr>`).join('')}
</tbody></table></div>`;

  const compra = vende ? `<form method="post" action="/v1/checkout" id="fcompra" class="bx">${tabela}
<p class="tot">Saldo de Agressão vem junto com o P2 Fluxo. Se a soma passar do valor do P2 Full, escolha o P2 Full.</p>
<div class="row"><label>Forma de pagamento<select name="modo">${sel('modo', 'avulso', 'Pix, boleto ou cartão - pagar o período', 'avulso')}${sel('modo', 'assinatura', 'Cartão de crédito - renova sozinho todo mês', 'avulso')}</select></label>
<label>Período (Pix, boleto ou cartão avulso)<select name="meses">${sel('meses', '1', '1 mês', '1')}${sel('meses', '3', `3 meses (${p.tri}% de desconto)`, '1')}${sel('meses', '12', `12 meses (${p.anual}% de desconto)`, '1')}</select></label></div>
${camposCliente(v)}<button class="full">Ir para o pagamento seguro (Mercado Pago)</button>
<p class="dim small" style="margin-top:12px">Ao continuar, você concorda com os <a class="gold" href="/termos">termos de uso</a> e a <a class="gold" href="/privacidade">política de privacidade</a>. Arrependimento: reembolso integral em até 7 dias da compra.</p></form>`
    : `<div class="bx">${tabela}<p class="dim small">A contratação pelo site abre em breve.</p></div>`;

  const teste = vende ? `<form method="post" action="/v1/teste" class="bx">${camposCliente()}<button class="full">Liberar teste grátis</button>
<p class="dim small" style="margin-top:12px">Teste de ${p.teste_dias} dias com todas as ferramentas, só em conta demo. Você recebe o passo a passo no e-mail.</p></form>`
    : '<div class="bx"><p class="dim">O teste grátis abre junto com o site.</p></div>';

  return moldura(env, 'Planos e preços', `<section class="pricing-intro"><div class="wrap p2app"><span class="eyebrow">P2 Trader Center / Planos</span>
<h1>Escolha o seu <span class="gold">P2.</span></h1><p class="lead">Contrate só o que faz sentido para a sua rotina, ou a suíte completa.</p>
${erro ? `<div class="msg e">Não foi possível continuar: ${esc(erro)}</div>` : ''}</div></section>
<section class="section" style="padding-top:20px"><div class="wrap">${cards}</div></section>
<section class="section alt" id="comprar"><div class="wrap p2app" style="padding:0"><span class="eyebrow">Monte seu plano</span><h2 style="font-size:clamp(28px,3.5vw,40px);color:var(--ink);text-transform:none;letter-spacing:-.04em;margin:8px 0 10px">Preços por ferramenta</h2>${compra}</div></section>
<section class="section" id="teste"><div class="wrap p2app" style="padding:0"><span class="eyebrow">Conheça antes de contratar</span><h2 style="font-size:clamp(28px,3.5vw,40px);color:var(--ink);text-transform:none;letter-spacing:-.04em;margin:8px 0 10px">Teste grátis.</h2>${teste}</div></section>
<section class="section alt"><div class="wrap faq"><span class="eyebrow">Informações comerciais</span><h2>Perguntas sobre os planos</h2>
<details><summary>Como funciona a renovação?</summary><p>No cartão de crédito com renovação automática, a cobrança é mensal até você cancelar. No Pix, boleto ou cartão avulso, você paga o período escolhido (1, 3 ou 12 meses) e recebe um aviso por e-mail 5 dias antes de vencer. Depois do vencimento há ${p.folga_dias} dias de tolerância antes do bloqueio.</p></details>
<details><summary>Como cancelo ou peço reembolso?</summary><p>Pela área do cliente. O cancelamento da assinatura interrompe as próximas cobranças e o acesso segue até o fim do período pago. Você pode desistir em até 7 dias da compra, com reembolso integral: na primeira compra, direto pela área do cliente; nas demais, pelo atendimento. O acesso é encerrado no reembolso.</p></details>
<details><summary>Em quantas contas posso usar?</summary><p>Em até 2 contas MetaTrader 5 ao mesmo tempo (por exemplo, uma real e uma demo). Você troca as contas pela área do cliente.</p></details>
<details><summary>Preciso de internet o tempo todo?</summary><p>O MT5 confere a licença pela internet a cada 5 minutos. Se a conexão cair, as ferramentas seguem funcionando por até 72 horas.</p></details>
<details><summary>O teste garante que terei lucro?</summary><p>Não. O teste permite conhecer as funcionalidades e não demonstra resultados futuros de negociação.</p></details></div></section>`,
  'Planos, preços e teste grátis das ferramentas P2 para MetaTrader 5.');
}

// dados legais (preenchidos pelo Pedro no painel, aba Lancamento)
export const CAMPOS_LEGAIS = [
  ['fornecedor', 'Nome completo ou razao social'], ['documento', 'CPF ou CNPJ (ex.: CPF 000.000.000-00)'],
  ['endereco', 'Endereco completo'], ['email', 'E-mail de atendimento'], ['atendimento', 'WhatsApp ou horario (opcional)'], ['vigencia', 'Data de vigencia (ex.: 20/12/2026)'],
];
export async function lerLegal(db) {
  const s = await cfgGet(db, 'legal');
  return s ? JSON.parse(s) : {};
}

// serve as páginas estáticas: preenche os dados legais e tira o noindex quando o site estiver aberto
export async function servirEstatico(env, req, aberto) {
  const r = await env.ASSETS.fetch(req);
  if (!(r.headers.get('Content-Type') || '').includes('text/html')) return r;
  let h = await r.text();
  if (h.includes('%%')) {
    const lg = await lerLegal(env.DB), p = await lerPrecos(env.DB);
    const val = (k) => esc(lg[k] || '[a preencher]');
    h = h.replace(/%%FORNECEDOR%%/g, val('fornecedor')).replace(/%%DOCUMENTO%%/g, val('documento')).replace(/%%ENDERECO%%/g, val('endereco'))
      .replace(/%%EMAIL%%/g, lg.email ? `<a class="gold" href="mailto:${esc(lg.email)}">${esc(lg.email)}</a>` : '[a preencher]')
      .replace(/%%ATENDIMENTO%%/g, lg.atendimento ? ' ou ' + esc(lg.atendimento) : '').replace(/%%VIGENCIA%%/g, val('vigencia'))
      .replace(/%%FOLGA%%/g, String(p.folga_dias)).replace(/%%TESTE%%/g, String(p.teste_dias));
  }
  if (aberto) h = h.replace('<meta name="robots" content="noindex,nofollow">', '');
  const out = new Response(h, r);
  out.headers.set('Content-Type', 'text/html; charset=utf-8');
  out.headers.delete('Content-Length');
  return out;
}
