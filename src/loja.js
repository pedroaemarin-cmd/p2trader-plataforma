// Pagina de compra provisoria (o site definitivo vem na fase 4 e usa os mesmos enderecos /v1/checkout e /v1/teste).
import { lerPrecos } from './precos.js';
import { PRODUTOS } from './passe.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',');

const CSS = `*{box-sizing:border-box}body{margin:0;background:#0e0f13;color:#edeef2;font:15px/1.5 Segoe UI,Inter,Arial,sans-serif}
main{max-width:760px;margin:0 auto;padding:28px 18px}h1{color:#f5b800;font-size:22px;margin:0 0 4px}h2{color:#f5b800;font-size:15px;text-transform:uppercase;margin:0 0 12px}
.card{background:#17181f;border:1px solid #2c2e38;border-left:3px solid #f5b800;border-radius:10px;padding:16px 18px;margin:16px 0}
label{display:block;margin:8px 0;color:#c9cbd3}input[type=text],input[type=email],select{width:100%;background:#1e1f27;border:1px solid #3a3c48;color:#edeef2;border-radius:6px;padding:9px 10px;font:inherit}
.p{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid #262833}.dim{color:#8a8d98;font-size:13px}
button{background:#f5b800;color:#111;border:0;border-radius:8px;padding:11px 18px;font-weight:700;font-size:15px;cursor:pointer;width:100%;margin-top:12px}
.erro{background:#2a1c1c;border:1px solid #ef4444;padding:10px 14px;border-radius:8px}.g{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}`;

function html(titulo, corpo) {
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(titulo)} - P2 TRADER</title><style>${CSS}</style></head><body><main>${corpo}</main></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

const campos = `<div class="g"><label>Nome completo<input type="text" name="nome" required></label><label>E-mail<input type="email" name="email" required></label></div>
<label>CPF (ou CNPJ)<input type="text" name="cpf" inputmode="numeric" placeholder="somente numeros"></label>
<div class="g"><label>Numero da conta MT5<input type="text" name="login" inputmode="numeric" required></label>
<label>Servidor da corretora<input type="text" name="srv" list="srvs" required placeholder="ClearInvestimentos-PRD"></label></div>
<datalist id="srvs"><option value="ClearInvestimentos-PRD"><option value="ClearInvestimentos-DEMO"></datalist>
<p class="dim">O numero da conta e o servidor aparecem no MT5 em Arquivo &gt; Abrir uma conta, ou no topo da janela Navegador.</p>`;

export async function paginaComprar(env, erro) {
  const p = await lerPrecos(env.DB);
  const lista = PRODUTOS.filter(([c]) => p.produtos[c] > 0)
    .map(([c, n]) => `<label class="p"><span><input type="checkbox" name="p" value="${c}"> ${esc(n)}</span><span>${brl(p.produtos[c])}/mes</span></label>`).join('');
  const suite = p.suite > 0 ? `<label class="p"><span><input type="checkbox" name="p" value="TUDO"> <b>Suite completa</b> (todos os produtos, inclusive os futuros)</span><span>${brl(p.suite)}/mes</span></label>` : '';
  const combos = p.combos.map((c, i) => c.preco > 0 ? `<label class="p"><span><input type="radio" name="p" value="COMBO:${i}"> Combo ${esc(c.nome)}</span><span>${brl(c.preco)}/mes</span></label>` : '').join('');
  const vende = lista || suite || combos;
  return html('Comprar', `<h1>P2 TRADER</h1><p class="dim">Pagina provisoria de compra.</p>
${erro ? `<p class="erro">${esc(erro)}</p>` : ''}
${vende ? `<form method="post" action="/v1/checkout" class="card"><h2>Assinar</h2>${suite}${combos}${lista}
<p class="dim">Monte seu plano: ${p.desc3}% de desconto com 3 produtos ou mais, ${p.desc5}% com 5 ou mais.</p>
<label>Forma de pagamento<select name="modo"><option value="assinatura">Cartao de credito - renova sozinho todo mes</option><option value="avulso">Pix, boleto ou cartao - pagar o periodo</option></select></label>
<label>Periodo (so para Pix, boleto ou cartao avulso)<select name="meses"><option value="1">1 mes</option><option value="3">3 meses (${p.tri}% off)</option><option value="12">12 meses (${p.anual}% off)</option></select></label>
${campos}<button>Ir para o pagamento</button></form>` : '<p class="card">Os precos ainda nao foram definidos.</p>'}
<form method="post" action="/v1/teste" class="card"><h2>Teste gratis</h2><p class="dim">${p.teste_dias} dias com todos os produtos, so em conta demo. Sem cartao.</p>${campos}<button>Liberar teste</button></form>`);
}

export function paginaObrigado(msg) {
  return html('Obrigado', `<h1>Obrigado!</h1><div class="card">${msg ? `<p>${esc(msg)}</p>` : '<p>Assim que o Mercado Pago confirmar o pagamento, a sua licenca e liberada automaticamente. No Pix e no cartao isso leva poucos segundos; no boleto, ate 2 dias uteis.</p>'}
<p>Para usar no MT5:</p><ol><li>Em Ferramentas &gt; Opcoes &gt; Expert Advisors, marque "Permitir WebRequest" e adicione <b>https://api.p2trader.com.br</b>.</li>
<li>No Navegador, em Servicos, clique com o botao direito em <b>P2_Licenca</b> e escolha Iniciar.</li><li>Coloque os produtos no grafico.</li></ol></div>`);
}
