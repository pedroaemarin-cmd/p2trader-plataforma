// Páginas públicas: início, preços (compra e teste grátis), obrigado, termos.
// Os textos de venda definitivos entram na fase 4b (marketing).
import { lerPrecos } from './precos.js';
import { PRODUTOS } from './passe.js';
import { paginaSite } from './cliente.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
const logado = (req) => /p2cli=\d/.test(req?.headers?.get('Cookie') || '');

const DESC = {
  FLUXO: 'Footprint de agressão no gráfico e saldo de agressão por candle.',
  GUARDIAO: 'Gerente de risco: trava o dia ao bater o limite de perda ou de ganho.',
  SUPERDOM: 'Book de ofertas com ordens no clique, zerar e inverter.',
  BOLETA: 'Boleta com parciais automáticas, grade e ordens no gráfico.',
  RAIOX: 'Resumo do dia: gap, amplitude, volume, VWAP e referências do dia anterior.',
  LIQUIDEZ: 'Mapa de calor do book: onde está a liquidez parada.',
  ABSORCAO: 'Detecta absorção e ordens iceberg no fluxo.',
  TERMOMETRO: 'Força das ações do índice em tempo real.',
  ANALISTA: 'Analisa o seu comportamento operacional a partir das suas operações.',
  AJUSTE: 'Ajuste estimado, vencimento e rolagem do contrato.',
  REGIOES: 'Mapa de regiões de interesse do dia (WIN, WDO e BIT).',
};

export function paginaInicio(req) {
  const cards = PRODUTOS.map(([c, n]) => `<div class="card"><h2>${esc(n)}</h2><p>${esc(DESC[c] || '')}</p></div>`).join('');
  return paginaSite('Ferramentas para MetaTrader 5', `<h1>Ferramentas profissionais para MetaTrader 5</h1>
<p class="dim">Indicadores e robôs para o mini índice, mini dólar e Bitcoin na B3. Compra, instalação e atualizações pelo site, licença liberada na hora.</p>
<p><a class="btn" href="/precos">Ver preços</a> <a class="btn sec" href="/precos#teste">Testar grátis por 7 dias</a></p>
<div id="produtos">${cards}</div>`, '', logado(req));
}

const campos = (v = {}) => `<div class="row"><label style="flex:1">Nome completo<input name="nome" required value="${esc(v.nome)}"></label><label style="flex:1">E-mail<input type="email" name="email" required value="${esc(v.email)}"></label></div>
<div class="row" style="margin-top:8px"><label style="flex:1">CPF (ou CNPJ)<input name="cpf" inputmode="numeric" placeholder="somente números" value="${esc(v.cpf)}"></label>
<label style="flex:1">Número da conta MT5<input name="login" inputmode="numeric" required value="${esc(v.login)}"></label>
<label style="flex:1">Servidor da corretora<input name="srv" list="srvs" required placeholder="ClearInvestimentos-PRD" value="${esc(v.srv)}"></label></div>
<datalist id="srvs"><option value="ClearInvestimentos-PRD"><option value="ClearInvestimentos-DEMO"></datalist>
<p class="dim">O número da conta e o servidor aparecem no MT5 em Arquivo &gt; Abrir uma conta.</p>`;

// erro: mensagem; form: FormData do envio anterior (para não apagar o que a pessoa digitou)
export async function paginaComprar(env, erro, form, req) {
  const p = await lerPrecos(env.DB);
  const v = form ? Object.fromEntries(['nome', 'email', 'cpf', 'login', 'srv', 'modo', 'meses'].map((k) => [k, form.get(k) || ''])) : {};
  const marc = new Set(form ? form.getAll('p') : []);
  const ck = (c) => (marc.has(c) ? 'checked' : '');
  const linha = (val, rot, preco) => `<label style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #262833;color:#edeef2"><span><input type="checkbox" name="p" value="${val}" ${ck(val)}> ${rot}</span><span>${brl(preco)}/mês</span></label>`;
  const lista = PRODUTOS.filter(([c]) => p.produtos[c] > 0).map(([c, n]) => linha(c, esc(n), p.produtos[c])).join('');
  const suite = p.suite > 0 ? linha('TUDO', '<b>Suíte completa</b> (todos os produtos, inclusive os futuros)', p.suite) : '';
  const combos = p.combos.map((c, i) => linha('COMBO:' + i, 'Combo ' + esc(c.nome), c.preco)).join('');
  const vende = lista || suite || combos;
  const sel = (n, val, txt) => `<option value="${val}" ${v[n] === val ? 'selected' : ''}>${txt}</option>`;
  return paginaSite('Preços', `<h1>Preços</h1>
${erro ? `<div class="msg e">Não foi possível continuar: ${esc(erro)}</div>` : ''}
${vende ? `<form method="post" action="/v1/checkout" class="card"><h2>Monte seu plano</h2>${suite}${combos}${lista}
<p class="dim">${p.desc3}% de desconto com 3 produtos ou mais, ${p.desc5}% com 5 ou mais.</p>
<div class="row"><label style="flex:2">Forma de pagamento<select name="modo">${sel('modo', 'avulso', 'Pix, boleto ou cartão - pagar o período')}${sel('modo', 'assinatura', 'Cartão de crédito - renova sozinho todo mês')}</select></label>
<label style="flex:1">Período (Pix, boleto ou cartão avulso)<select name="meses">${sel('meses', '1', '1 mês')}${sel('meses', '3', `3 meses (${p.tri}% off)`)}${sel('meses', '12', `12 meses (${p.anual}% off)`)}</select></label></div>
${campos(v)}<button style="margin-top:12px;width:100%">Ir para o pagamento</button></form>` : '<div class="card">Os preços ainda não foram definidos.</div>'}
<form method="post" action="/v1/teste" class="card" id="teste"><h2>Teste grátis</h2><p class="dim">${p.teste_dias} dias com todos os produtos, só em conta demo. Sem cartão.</p>${campos()}<button style="margin-top:12px;width:100%">Liberar teste</button></form>`, '', logado(req));
}

export function paginaObrigado(msg, req) {
  return paginaSite('Obrigado', `<h1>Obrigado!</h1><div class="card">${msg ? `<p>${esc(msg)}</p>` : '<p>Assim que o Mercado Pago confirmar o pagamento, a licença é liberada sozinha e você recebe um e-mail. No Pix e no cartão isso leva segundos; no boleto, até 2 dias úteis.</p>'}
<p>Os arquivos e o passo a passo de instalação estão na <a href="/conta">área do cliente</a>. Para entrar, use o mesmo e-mail da compra.</p></div>`, '', logado(req));
}

export function paginaTexto(titulo, req) {
  return paginaSite(titulo, `<h1>${esc(titulo)}</h1><div class="card"><p>Em elaboração.</p></div>`, '', logado(req));
}
