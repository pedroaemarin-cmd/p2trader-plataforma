// Página de retorno do pagamento (o restante do site é estático, em public/, e a de preços fica em site.js).
import { paginaSite } from './cliente.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function paginaObrigado(msg) {
  return paginaSite('Obrigado', `<span class="eyebrow">P2 Trader Center</span><h1>Obrigado<span class="gold">.</span></h1><div class="bx">${msg ? `<p>${esc(msg)}</p>` : '<p>Assim que o Mercado Pago confirmar o pagamento, a licença é liberada sozinha e você recebe um e-mail com o passo a passo. No Pix e no cartão isso leva segundos; no boleto, até 2 dias úteis.</p>'}
<p>Os arquivos e a instalação ficam na <a class="gold" href="/conta">área do cliente</a>. Para entrar, use o mesmo e-mail da compra.</p></div>`);
}
