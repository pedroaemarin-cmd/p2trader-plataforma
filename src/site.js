// Site comercial: arquivos estáticos (pasta public) + páginas dinâmicas na mesma identidade visual.
// Lançamento controlado: site e vendas fechados até o Pedro abrir no painel; a "prévia" libera tudo só no navegador dele.
import { agora, cfgGet, cfgSet } from './db.js';
import { hex } from './chave.js';
import { lerPrecos, calcular, condicoes, melhorPlano } from './precos.js';
import { escolhaDe, vagasFundador } from './mp.js';
import { TERMOS_VERSAO } from './db.js';
import { lerAnalytics } from './analytics.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const dias = (n) => `${n} ${Number(n) === 1 ? 'dia' : 'dias'}`;
export const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

// ---------- lançamento e prévia -----------------------------------------------
export async function lancamento(db) {
  const s = await cfgGet(db, 'lancamento');
  return { site: false, vendas: false, recorrente: false, ...(s ? JSON.parse(s) : {}) };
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
.p2app ol li{margin:6px 0}.sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ajuda{margin:6px 0 4px}.ajuda summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;gap:8px;color:var(--gold);font-size:13px;font-weight:600}
.ajuda summary::-webkit-details-marker{display:none}.ajuda summary i{font-style:normal;width:20px;height:20px;border-radius:50%;background:var(--gold);color:#14120b;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:800}
.ajuda>div{margin-top:10px;padding:14px 16px;border:1px solid var(--line);border-radius:10px;background:#0f1117;font-size:14px;color:var(--muted)}.ajuda>div b{color:var(--ink)}
.ajuda img{display:block;max-width:100%;width:520px;border-radius:8px;border:1px solid #333744;margin:10px 0}.ajuda ul{margin:6px 0;padding-left:18px}.p2app td label input{flex:none}
@media(max-width:620px){.p2app .cat{display:none}.p2app .bx{padding:16px 14px}.p2app td,.p2app th{padding:10px 5px}}`;

// devolve a página completa: titulo, conteúdo do <main>, sem indexação
// devolve a página completa. Por padrão noindex (revisão, conta, erros); indexar=true só em páginas públicas com o site aberto.
export async function moldura(env, titulo, mainHtml, descricao, status = 200, { indexar = false, canonico = '' } = {}) {
  let h = await lerModelo(env);
  const t = `${esc(titulo)} | P2 Trader Center`, d = esc(descricao || 'P2 Trader Center');
  h = h.replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${d}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${t}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${d}">`)
    .replace(/<link rel="canonical"[^>]*>/, canonico ? `<link rel="canonical" href="${canonico}">` : '')
    .replace(/<meta property="og:url" content="[^"]*">/, canonico ? `<meta property="og:url" content="${canonico}">` : '')
    .replace('</head>', `<style>${CSS_APP}</style></head>`);
  if (indexar) h = h.replace('<meta name="robots" content="noindex,nofollow">', '');
  const i = h.indexOf('<main>'), j = h.indexOf('</main>');
  h = h.slice(0, i) + '<main>' + mainHtml + h.slice(j);
  h = await preencherLegal(env, h);
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  if (!indexar) headers['X-Robots-Tag'] = 'noindex';
  return new Response(h, { status, headers });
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
<label>Servidor da corretora<input name="srv" required autocomplete="off" value="${esc(v.srv)}"></label></div>
${AJUDA_CONTA}<p class="dim small">A licença fica ligada a essa conta; dá para trocar depois na área do cliente.</p>`;

// "?" com a explicação de onde achar o número da conta e o servidor (sem JavaScript: <details>)
export const AJUDA_CONTA = `<details class="ajuda"><summary><i>?</i>Onde encontro o número da conta e o servidor?</summary><div>
<p>No MetaTrader 5, clique em <b>Arquivo → Login da conta de negociação</b>. Na janela que abre:</p>
<ul><li><b>Login</b> é o número da sua conta.</li><li><b>Servidor</b> é o nome do servidor da sua corretora, por exemplo <b>NomeDaCorretora-DEMO</b> ou <b>NomeDaCorretora-PRD</b>. Copie igual ao que aparece.</li></ul>
<img src="/assets/ajuda-login-mt5.webp" alt="Janela Login da conta de negociação do MetaTrader 5, com os campos Login e Servidor" loading="lazy">
<p>Não informe a senha: a P2 nunca pede a senha da sua conta.</p></div></details>`;

const caixaAceite = (extra = '') => `<label class="small" style="flex-direction:row;align-items:flex-start;color:var(--ink);margin-top:14px"><input type="checkbox" name="aceite" value="1" required>
<span>Li e aceito os <a class="gold" href="/termos" target="_blank">Termos de uso</a> (versão ${TERMOS_VERSAO}) e a <a class="gold" href="/privacidade" target="_blank">Política de privacidade</a> (versão %%PRIV_VERSAO%%)${extra}.</span></label>`;

const nomeProd = (c) => (CATALOGO.find((k) => k[0] === c) || [c, c])[1];
const linkRevisar = (plano, periodo) => `/precos/revisar?plano=${encodeURIComponent(plano)}&periodo=${periodo}`;
const h2 = (t) => `<h2 style="font-size:clamp(28px,3.5vw,40px);color:var(--ink);text-transform:none;letter-spacing:-.04em;margin:8px 0 10px">${t}</h2>`;

// erro: texto; form: FormData do envio anterior; vende: vendas abertas (ou prévia)
export async function paginaPrecos(env, { erro = '', form = null, vende = false, indexar = false } = {}) {
  const p = await lerPrecos(env.DB);
  const v = form ? Object.fromEntries(['nome', 'email', 'cpf', 'login', 'srv'].map((k) => [k, form.get(k) || ''])) : {};
  const marc = new Set(form ? form.getAll('p') : []);
  const rec = (await lancamento(env.DB)).recorrente;
  const vagas = p.fundador.ativo && rec ? await vagasFundador(env.DB, p) : null;
  const botoes = (plano, m, a) => (vende ? `<div class="actions" style="margin-top:14px">${m > 0 ? `<a class="btn primary" href="${linkRevisar(plano, 'mensal')}">Mensal →</a>` : ''}${a > 0 ? `<a class="btn ghost" href="${linkRevisar(plano, 'anual')}">Anual →</a>` : ''}</div>` : '');
  const anualTxt = (m, a) => (a > 0 ? `<li>Anual: ${brl(a)}${m > 0 && a < m * 12 ? ` (economia de ${brl(m * 12 - a)} sobre 12 mensalidades)` : ''}</li>` : '');
  const itens = CATALOGO.filter(([c]) => p.produtos[c].m > 0 || p.produtos[c].a > 0);
  const somaM = itens.reduce((s, [c]) => s + p.produtos[c].m, 0);

  const full = p.full.m > 0 || p.full.a > 0 ? `<article class="plan full"><span class="eyebrow">Oferta principal</span><h3>P2 Trader Center Full</h3><div class="price">${brl(p.full.m)} <small>/mês</small></div>
<p>As 10 ferramentas, incluindo o Saldo de Agressão no P2 Fluxo.</p><ul class="checklist">${anualTxt(p.full.m, p.full.a)}${somaM > p.full.m ? `<li>Separadas, as 10 custam ${brl(somaM)}/mês</li>` : ''}<li>Até 2 contas MT5 ao mesmo tempo</li></ul>${botoes('FULL', p.full.m, p.full.a)}</article>` : '';
  const fund = vagas ? `<article class="plan"><span class="eyebrow">Clientes Fundadores</span><h3>Full de lançamento</h3><div class="price">${brl(p.fundador.preco)} <small>/mês</small></div>
<p>As 10 ferramentas pelo preço de fundador nas ${p.fundador.meses} primeiras mensalidades seguidas, no cartão com renovação automática. Depois, preço regular do Full, com aviso 30 dias antes.</p>
<ul class="checklist"><li>${vagas.livres ? `${vagas.livres} de ${p.fundador.vagas} vagas disponíveis` : 'Vagas esgotadas'}</li><li>Sem fidelidade: cancele quando quiser</li></ul>
${vende && vagas.livres ? `<div class="actions" style="margin-top:14px"><a class="btn primary" href="${linkRevisar('FUNDADOR', 'mensal')}">Quero ser fundador →</a></div>` : ''}</article>` : '';
  const teste = `<article class="plan"><span class="eyebrow">Teste grátis</span><h3>${dias(p.teste_dias)}</h3><div class="price">R$ 0 <small>sem cartão</small></div>
<p>As 10 ferramentas em conta demo, para conhecer antes de contratar.</p><ul class="checklist"><li>Só em conta de demonstração</li><li>Sem cobrança ao terminar</li></ul><a class="btn ghost" href="#teste">Liberar teste →</a></article>`;

  const pacotes = p.pacotes.filter((x) => x.m > 0 || x.a > 0);
  const secPac = pacotes.length ? `<section class="section alt"><div class="wrap"><span class="eyebrow">Pacotes</span>${h2('Ferramentas que trabalham juntas.')}
<div class="plans">${pacotes.map((x) => `<article class="plan"><span class="eyebrow">${esc(x.desc || 'Pacote')}</span><h3>${esc(x.nome)}</h3><div class="price">${brl(x.m)} <small>/mês</small></div>
<p>${esc(x.produtos.map(nomeProd).join(', '))}</p><ul class="checklist">${anualTxt(x.m, x.a)}</ul>${botoes('PAC:' + x.id, x.m, x.a)}</article>`).join('')}</div></div></section>` : '';

  const tabela = `<div class="tablewrap"><table><thead><tr><th>Ferramenta</th><th class="cat">Categoria</th><th class="preco">Mensal</th><th class="preco">Anual</th></tr></thead><tbody>
${itens.map(([c, n, url, cat]) => `<tr><td><label style="flex-direction:row;color:var(--ink)">${vende ? `<input type="checkbox" name="p" value="${c}" ${marc.has(c) ? 'checked' : ''}>` : ''}<a href="${url}">${esc(n)}</a></label></td><td class="cat">${esc(cat)}</td><td class="preco">${brl(p.produtos[c].m)}</td><td class="preco">${p.produtos[c].a > 0 ? brl(p.produtos[c].a) : '-'}</td></tr>`).join('')}
</tbody></table></div>`;
  const avulsos = itens.length ? (vende ? `<form method="get" action="/precos/revisar" class="bx"><input type="hidden" name="plano" value="AVULSOS">${tabela}
<p class="tot">Saldo de Agressão vem junto com o P2 Fluxo. Se a soma passar do valor do Full ou de um pacote, vale mais escolher o plano.</p>
<div class="row"><label>Período<select name="periodo"><option value="mensal">Mensal</option><option value="anual">Anual</option></select></label><button>Continuar →</button></div></form>`
    : `<div class="bx">${tabela}<p class="dim small">A contratação pelo site abre em breve.</p></div>`) : '';

  const formTeste = vende ? `<form method="post" action="/v1/teste" class="bx">${camposCliente(v)}${caixaAceite()}<button class="full">Liberar teste grátis</button>
<p class="dim small" style="margin-top:12px">Teste de ${dias(p.teste_dias)} com as 10 ferramentas, só em conta demo, sem cartão e sem cobrança ao terminar. Um teste por pessoa e por conta. Você recebe o passo a passo no e-mail.</p></form>`
    : '<div class="bx"><p class="dim">O teste grátis abre junto com o site.</p></div>';

  // catálogo para os eventos view_item_list/select_item do GA4 (lido pelo p2-consent.js, só com consentimento)
  const gaItens = [];
  const addIt = (id, nome, cat, m, a) => { if (m > 0) gaItens.push({ item_id: id, item_name: nome, item_category: cat, item_variant: 'mensal', price: m }); if (a > 0) gaItens.push({ item_id: id, item_name: nome, item_category: cat, item_variant: 'anual', price: a }); };
  addIt('FULL', 'P2 Trader Center Full', 'full', p.full.m, p.full.a);
  if (vagas) addIt('FUNDADOR', 'P2 Trader Center Full - Fundador', 'full', p.fundador.preco, 0);
  for (const x of pacotes) addIt(x.id, x.nome, 'pacote', x.m, x.a);
  for (const [c, n] of itens) addIt(c, n, 'ferramentas', p.produtos[c].m, p.produtos[c].a);
  const gaLista = `<div id="p2-ga-lista" hidden data-itens="${esc(JSON.stringify(gaItens))}"></div>`;
  return moldura(env, 'Planos e preços MT5', `${gaLista}<section class="pricing-intro"><div class="wrap p2app"><span class="eyebrow">P2 Trader Center / Planos</span>
<h1>Escolha o seu <span class="gold">P2.</span></h1><p class="lead">Contrate só o que faz sentido para a sua rotina, um pacote ou a suíte completa. Mensal ou anual.</p>
${erro ? `<div class="msg e">Não foi possível continuar: ${esc(erro)}</div>` : ''}</div></section>
<section class="section" style="padding-top:20px"><div class="wrap"><h2 class="sr">Planos principais e teste grátis</h2><div class="plans">${full}${fund}${teste}</div></div></section>
${secPac}
${itens.length ? `<section class="section" id="comprar"><div class="wrap p2app" style="padding:0"><span class="eyebrow">Monte seu plano</span>${h2('Preços por ferramenta')}${avulsos}</div></section>` : ''}
<section class="section alt" id="teste"><div class="wrap p2app" style="padding:0"><span class="eyebrow">Conheça antes de contratar</span>${h2('Teste grátis.')}${formTeste}</div></section>
<section class="section"><div class="wrap faq"><span class="eyebrow">Informações comerciais</span><h2>Perguntas sobre os planos</h2>
<details><summary>Como funciona a renovação?</summary><p>${rec ? 'Você escolhe na hora de pagar. No cartão de crédito com renovação automática, a cobrança se repete a cada mês ou a cada ano, no mesmo valor, até você cancelar; no anual, avisamos por e-mail 30 dias antes. No pagamento único (Pix, boleto ou cartão), você paga o período e recebe um aviso 5 dias antes de vencer.' : 'Não há renovação automática: você paga o período escolhido (mensal ou anual) por Pix, boleto ou cartão e recebe um aviso por e-mail 5 dias antes de vencer. Para continuar, é só pagar o próximo período.'} Depois do vencimento há ${dias(p.folga_dias)} de tolerância antes do bloqueio.</p></details>
<details><summary>Como cancelo ou peço reembolso?</summary><p>Pela área do cliente, sem multa. ${rec ? 'O cancelamento interrompe as próximas cobranças e o acesso segue até o fim do período pago.' : 'Como não há cobrança automática, basta não renovar: o acesso segue até o fim do período pago.'} Você pode desistir em até 7 dias depois do pagamento, com reembolso integral, direto pela área do cliente. O acesso é encerrado no reembolso.</p></details>
<details><summary>Em quantas contas posso usar?</summary><p>Em até 2 contas MetaTrader 5 ao mesmo tempo (por exemplo, uma real e uma demo). Você troca as contas pela área do cliente.</p></details>
<details><summary>Preciso de internet o tempo todo?</summary><p>O MT5 confere a licença pela internet a cada 5 minutos. Se a conexão cair, as ferramentas seguem funcionando por até 72 horas.</p></details>
<details><summary>O que acontece com minhas posições se a licença vencer?</summary><p>As ferramentas bloqueiam novas entradas. Na Boleta e no Super DOM, os comandos de zerar a posição e cancelar ordens continuam disponíveis, e a Boleta continua gerenciando a grade das posições já abertas. O vencimento não zera posições automaticamente: acompanhe sempre suas operações também pela corretora.</p></details>
<details><summary>Produtos lançados depois entram no Full?</summary><p>Não necessariamente. O Full inclui as 10 ferramentas listadas nesta página e as atualizações delas durante a assinatura.</p></details>
<details><summary>O teste garante que terei lucro?</summary><p>Não. O teste permite conhecer as funcionalidades e não demonstra resultados futuros de negociação.</p></details></div></section>`,
  `Compare ferramentas individuais, quatro pacotes e o plano Full para MetaTrader 5. Teste grátis de ${dias(p.teste_dias)} em conta demo.`,
  200, { indexar: indexar && !erro && !form, canonico: 'https://p2trader.com.br/precos' });
}

// revisão do pedido: resumo, forma de pagamento, dados e aceite expresso dos termos antes de ir ao Mercado Pago
export async function paginaRevisar(env, form, erro = '') {
  const p = await lerPrecos(env.DB);
  const { plano, sel, periodo } = escolhaDe(form);
  let calc;
  try { calc = calcular(p, plano, sel, periodo); } catch (e) { return paginaPrecos(env, { erro: e.message, form, vende: true }); }
  const rec = (await lancamento(env.DB)).recorrente;
  if (calc.fundador && !rec) return paginaPrecos(env, { erro: 'a oferta Clientes Fundadores não está disponível', vende: true });
  if (calc.fundador) {
    const vg = await vagasFundador(env.DB, p);
    if (!vg.livres) return paginaPrecos(env, { erro: 'as vagas de Cliente Fundador estão esgotadas no momento', vende: true });
  }
  const v = Object.fromEntries(['nome', 'email', 'cpf', 'login', 'srv'].map((k) => [k, form.get(k) || '']));
  const renova = calc.fundador ? 'auto' : rec && form.get('renova') === 'auto' ? 'auto' : 'unico';
  const cA = condicoes(p, calc, 'auto'), cU = condicoes(p, calc, 'unico');
  const comuns = cA.filter((x) => !x.startsWith('Pagamento'));
  const opc = (val, txt) => `<label style="flex-direction:row;align-items:flex-start;color:var(--ink);margin:8px 0"><input type="radio" name="renova" value="${val}" ${renova === val ? 'checked' : ''} required><span>${esc(txt)}</span></label>`;
  const per = calc.meses === 12 ? 'ano' : 'mês';
  const ocultos = `<input type="hidden" name="plano" value="${esc(calc.plano)}"><input type="hidden" name="periodo" value="${periodo}">${calc.plano === 'AVULSOS' ? calc.produtos.map((c) => `<input type="hidden" name="p" value="${c}">`).join('') : ''}`;
  return moldura(env, 'Revisar pedido', `<section class="pricing-intro"><div class="wrap p2app"><span class="eyebrow">P2 Trader Center / Contratação</span>
<h1>Revise o seu <span class="gold">pedido.</span></h1>${erro ? `<div class="msg e">Não foi possível continuar: ${esc(erro)}</div>` : ''}
${(() => {
    // sugestão de plano mais barato para a mesma seleção (não troca nada sozinho: o comprador decide)
    if (calc.plano !== 'AVULSOS') return '';
    const m = melhorPlano(p, calc.produtos, periodo);
    if (!m) return '';
    const n = calc.produtos.length, quais = n === 1 ? 'a ferramenta que você escolheu' : n === 10 ? 'as 10 ferramentas que você escolheu' : `as ${n} ferramentas que você escolheu`;
    const extras = m.extras.length ? ` Inclui também: ${esc(m.extras.map(nomeProd).join(', '))}.` : '';
    return `<div class="msg" id="sugestao-plano">O ${m.plano === 'FULL' ? 'plano' : 'pacote'} <b>${esc(m.nome)}</b> inclui ${quais} por <b>${brl(m.valor)}</b> por ${per}. Você economiza <b>${brl(m.economia)}</b> por ${per}.${extras}
<div class="actions" style="margin-top:10px"><a class="btn primary" href="${linkRevisar(m.plano, periodo)}">Escolher ${esc(m.nome)}</a> <a class="btn ghost" href="#seus-dados">Manter avulsos</a></div></div>`;
  })()}
<form method="post" action="/v1/checkout" id="p2-checkout" data-ga="${esc(JSON.stringify({ value: calc.valor, currency: 'BRL', items: [{ item_id: calc.fundador ? 'FUNDADOR' : calc.plano === 'AVULSOS' ? calc.produtos.join('+') : calc.plano.replace('PAC:', ''), item_name: calc.nome, item_category: calc.plano === 'AVULSOS' ? 'ferramentas' : calc.plano === 'FULL' || calc.fundador ? 'full' : 'pacote', item_variant: periodo, price: calc.valor, quantity: 1 }] }))}">${ocultos}
<div class="bx"><h2>Resumo</h2><table><tr><td><b>${esc(calc.nome)}</b>${calc.produtos.length > 1 ? `<div class="dim small">${esc(calc.produtos.map(nomeProd).join(', '))}</div>` : ''}</td><td class="preco"><b style="font-size:22px">${brl(calc.valor)}</b> <span class="dim">/${per}</span></td></tr></table>
<p class="dim small" style="margin-top:10px"><a class="gold" href="/precos">Alterar o plano</a></p></div>
<div class="bx"><h2>Forma de pagamento</h2>${calc.fundador ? `<input type="hidden" name="renova" value="auto"><p>${esc(cA.find((x) => x.startsWith('Pagamento')))}</p>`
    : rec ? opc('unico', cU.find((x) => x.startsWith('Pagamento'))) + opc('auto', cA.find((x) => x.startsWith('Pagamento'))) : `<input type="hidden" name="renova" value="unico"><p>${esc(cU.find((x) => x.startsWith('Pagamento')))}</p>`}</div>
<div class="bx" id="seus-dados"><h2>Seus dados</h2>${camposCliente(v)}</div>
<div class="bx"><h2>Condições da contratação</h2><ul style="margin:0;padding-left:18px">${comuns.map((x) => `<li style="margin:7px 0">${esc(x)}</li>`).join('')}</ul>
${caixaAceite(' e as condições acima')}<button class="full">Ir para o pagamento seguro (Mercado Pago)</button>
<p class="dim small" style="margin-top:12px">O valor é conferido de novo no servidor. Você recebe uma cópia destas condições por e-mail.</p></div></form></div></section>`,
  'Revisão do pedido: resumo, forma de pagamento, condições e aceite dos termos antes do pagamento seguro pelo Mercado Pago.');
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

// troca os marcadores %%...%% pelos dados legais e regras atuais (páginas estáticas e moldura)
const COOKIES_SEM_GA = '<p>Usamos apenas cookies necessários: o de sessão da área do cliente (até 30 dias) e os de acesso restrito do painel de administração e da prévia do site, usados só pelo responsável. Não usamos cookies de publicidade nem ferramentas de rastreamento de terceiros. As fontes do site são hospedadas no próprio domínio.</p>';
// texto da política com o Google Analytics (versão 1.1). Só aparece no site com o GA no modo "ligado".
export const COOKIES_COM_GA = `<p><strong>Cookies essenciais</strong> (sempre ativos): sessão da área do cliente (até 30 dias), escolha de cookies (p2consent, 6 meses), aviso de revogação pendente (p2rev, só se a revogação não puder ser comunicada ao nosso servidor na hora; some assim que for confirmada, no máximo 200 dias) e os de acesso restrito do painel e da prévia, usados só pelo responsável. Sem eles o site, o login e a compra não funcionam.</p>
<p><strong>Cookies analíticos</strong> (só com a sua autorização): usamos o Google Analytics 4, do Google, para saber quantas pessoas visitam o site, quais páginas e ferramentas são mais vistas, de onde vêm as visitas (por exemplo, links de campanha com parâmetros utm) e em que etapa da contratação as pessoas desistem. Os cookies _ga e _ga_* guardam um identificador aleatório do navegador por até 2 anos.</p>
<p>O que enviamos ao Google: páginas visitadas (sem parâmetros pessoais no endereço), dados técnicos do navegador e do aparelho, cidade ou região aproximada calculada pelo próprio Google, e eventos da contratação: plano, período, valor, moeda e um número de pedido sem dados pessoais. <strong>Nunca enviamos</strong> nome, e-mail, CPF ou CNPJ, telefone, número da conta MetaTrader 5, servidor da corretora, senhas, chaves de licença, dados de cartão, saldos, posições ou operações. O teste grátis e a confirmação de pagamento são registrados pelo nosso servidor apenas quando você autorizou os cookies analíticos naquele navegador.</p>
<p>Base legal: o seu consentimento (LGPD, art. 7º, I). Você pode aceitar, recusar ou mudar a escolha a qualquer momento em "Preferências de cookies", no rodapé do site. Ao recusar ou revogar, os cookies analíticos são apagados e a coleta para; comprar e usar o teste grátis continua funcionando normalmente. Não usamos publicidade, remarketing nem personalização de anúncios, e os sinais do Google para anúncios ficam desativados.</p>
<p>O Google pode tratar esses dados fora do Brasil, com as garantias previstas nos termos de proteção de dados do Google e no art. 33 da LGPD.</p>
<p><strong>Por quanto tempo:</strong> no Google Analytics, os dados no nível de evento e de usuário (não agregados) ficam guardados por 14 meses, conforme a configuração de retenção da nossa conta, e depois são apagados automaticamente. Relatórios estatísticos agregados, que não identificam pessoas, podem continuar disponíveis por mais tempo. No nosso próprio sistema, quando você autoriza os cookies analíticos e faz um teste grátis ou uma compra, guardamos junto do pedido apenas o identificador aleatório do Google Analytics daquele navegador (e da visita), para registrar a contratação na mesma visita. Ele é apagado automaticamente em até 6 meses, ou na hora em que você revoga o consentimento; depois de revogado, não é mais usado nem para pedidos em andamento, reembolsos ou renovações. Quando você revoga, guardamos apenas o identificador aleatório revogado e a data da revogação, por 200 dias, só para garantir que ele não seja usado de novo; depois disso esse registro também é apagado automaticamente. As fontes do site são hospedadas no próprio domínio.</p>`;

export async function preencherLegal(env, h) {
  if (!h.includes('%%')) return h;
  const lg = await lerLegal(env.DB), p = await lerPrecos(env.DB);
  const gac = await lerAnalytics(env.DB), gaLigado = gac.modo === 'ligado';
  h = h.replace(/%%COOKIES%%/g, gaLigado ? COOKIES_COM_GA : COOKIES_SEM_GA)
    .replace(/%%GA_COMPARTILHA%%/g, gaLigado ? ' e Google (Google Analytics, só com o seu consentimento para cookies analíticos)' : '')
    .replace(/%%PRIV_VERSAO%%/g, gaLigado ? '1.1' : '1.0')
    .replace(/%%PRIV_VIGENCIA%%/g, gaLigado && gac.desde ? esc(gac.desde) : '%%VIGENCIA%%');
  const val = (k) => esc(lg[k] || '[a preencher]');
  return h.replace(/%%FORNECEDOR%%/g, val('fornecedor')).replace(/%%DOCUMENTO%%/g, val('documento')).replace(/%%ENDERECO%%/g, val('endereco'))
    .replace(/%%EMAIL%%/g, lg.email ? `<a class="gold" href="mailto:${esc(lg.email)}">${esc(lg.email)}</a>` : '[a preencher]')
    .replace(/%%ATENDIMENTO%%/g, lg.atendimento ? ' ou ' + esc(lg.atendimento) : '').replace(/%%VIGENCIA%%/g, val('vigencia'))
    .replace(/%%FOLGA%% dias/g, dias(p.folga_dias)).replace(/%%TESTE%% dias/g, dias(p.teste_dias))
    .replace(/%%FOLGA%%/g, String(p.folga_dias)).replace(/%%TESTE%%/g, String(p.teste_dias));
}

// serve as páginas estáticas: preenche os dados legais e tira o noindex quando o site estiver aberto
export async function servirEstatico(env, req, aberto) {
  const r = await env.ASSETS.fetch(req);
  if (!(r.headers.get('Content-Type') || '').includes('text/html')) return r;
  let h = await r.text();
  h = await preencherLegal(env, h);
  if (aberto) h = h.replace('<meta name="robots" content="noindex,nofollow">', '');
  const out = new Response(h, r);
  out.headers.set('Content-Type', 'text/html; charset=utf-8');
  out.headers.delete('Content-Length');
  return out;
}
