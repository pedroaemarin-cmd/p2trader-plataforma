// Área do cliente: /conta (login por link no e-mail, sem senha).
import { agora, cfgGet, cfgSet, evento } from './db.js';
import { hex } from './chave.js';
import { enviar, MSG, nomesProdutos } from './email.js';
import { mp, ligarConta, reembolsar } from './mp.js';
import { zip } from './zip.js';
import { CODIGOS } from './passe.js';

const MAX_CONTAS = 2, MAX_TROCAS_30D = 3, DIA = 86400;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dia = (t) => (t ? new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');
const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export const CSS_SITE = `*{box-sizing:border-box}body{margin:0;background:#0e0f13;color:#edeef2;font:15px/1.55 'Segoe UI',Inter,Arial,sans-serif}
a{color:#f5b800}header.top{display:flex;align-items:center;gap:22px;padding:14px 22px;border-bottom:1px solid #22242c;background:#111217}
header.top .marca{color:#f5b800;font-weight:800;letter-spacing:.6px;font-size:17px;text-decoration:none}header.top nav{display:flex;gap:18px;flex:1}header.top nav a{color:#c9cbd3;text-decoration:none}
main{max-width:880px;margin:0 auto;padding:26px 18px 60px}h1{font-size:24px;margin:6px 0 4px}h2{color:#f5b800;font-size:14px;text-transform:uppercase;letter-spacing:.5px;margin:0 0 12px}
.card{background:#17181f;border:1px solid #2c2e38;border-left:3px solid #f5b800;border-radius:10px;padding:18px 20px;margin:16px 0}
table{width:100%;border-collapse:collapse}td,th{padding:8px 6px;border-bottom:1px solid #262833;text-align:left;vertical-align:middle}th{color:#8a8d98;font-weight:600;font-size:12px}
input,select{background:#1e1f27;border:1px solid #3a3c48;color:#edeef2;border-radius:6px;padding:9px 10px;font:inherit}
.btn,button{background:#f5b800;color:#111;border:0;border-radius:8px;padding:10px 16px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-block;font:inherit;font-weight:700}
button.sec,.btn.sec{background:#2a2c36;color:#edeef2}button.red{background:#ef4444;color:#fff}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:end}.row label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:#8a8d98}
.ok{color:#22c55e}.bad{color:#ef4444}.dim{color:#8a8d98}.msg{padding:11px 14px;border-radius:8px;background:#1c2a1f;border:1px solid #22c55e;margin:12px 0}.msg.e{background:#2a1c1c;border-color:#ef4444}
footer{color:#5a5d68;font-size:12px;text-align:center;padding:30px}`;

export function paginaSite(titulo, corpo, msg, logado) {
  const aviso = msg ? `<div class="msg ${/^(Erro|Não|Nao)/.test(msg) ? 'e' : ''}">${esc(msg)}</div>` : '';
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)} - P2 TRADER</title><style>${CSS_SITE}</style></head><body>
<header class="top"><a class="marca" href="/">P2 TRADER</a><nav><a href="/#produtos">Produtos</a><a href="/precos">Preços</a><a href="/manuais">Manuais</a></nav>
${logado ? '<a href="/conta">Minha conta</a> <a href="/conta/sair" class="dim">Sair</a>' : '<a href="/conta">Área do cliente</a>'}</header>
<main>${aviso}${corpo}</main><footer>P2 TRADER · <a href="/termos">Termos de uso</a> · <a href="/privacidade">Privacidade</a></footer></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const ir = (url, msg) => new Response(null, { status: 303, headers: { Location: url + (msg ? '?m=' + encodeURIComponent(msg) : '') } });

// ---------- sessão ------------------------------------------------------------
async function chave(db) {
  let k = await cfgGet(db, 'sessao_cli');
  if (!k) { k = hex(crypto.getRandomValues(new Uint8Array(32))); await cfgSet(db, 'sessao_cli', k); }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
async function assina(db, cid, exp) {
  return hex(await crypto.subtle.sign('HMAC', await chave(db), new TextEncoder().encode(`cli${cid}.${exp}`)));
}
async function sessao(req, db) {
  const m = (req.headers.get('Cookie') || '').match(/p2cli=(\d+)\.(\d+)\.([0-9a-f]{64})/);
  if (!m || Number(m[2]) < agora()) return null;
  if ((await assina(db, m[1], m[2])) !== m[3]) return null;
  return db.prepare('SELECT * FROM clientes WHERE id=?').bind(Number(m[1])).first();
}

// ---------- dados do cliente -----------------------------------------------------
async function situacao(db, cid) {
  const t = agora();
  const lic = (await db.prepare('SELECT * FROM licencas WHERE cliente_id=? ORDER BY expira DESC').bind(cid).all()).results;
  const ativas = lic.filter((l) => l.status === 'ativa' && l.expira > t);
  const prods = new Set();
  for (const l of ativas) for (const p of l.produtos.split(',')) prods.add(p);
  return { lic, ativas, produtos: prods.has('TUDO') ? new Set(['TUDO', ...CODIGOS]) : prods };
}
const STATUS = { ativa: 'ativa', cancelada: 'cancelada', reembolsada: 'reembolsada', estornada: 'estornada (contestação)' };

async function painel(db, c, msg) {
  const t = agora();
  const { lic, ativas, produtos } = await situacao(db, c.id);
  const contas = (await db.prepare('SELECT * FROM contas WHERE cliente_id=? AND ativa=1 ORDER BY id').bind(c.id).all()).results;
  const peds = (await db.prepare("SELECT * FROM pedidos WHERE cliente_id=? AND (pago_em IS NOT NULL OR status LIKE 'assinatura%') ORDER BY id DESC").bind(c.id).all()).results;
  const primeiro = (await db.prepare('SELECT MIN(id) id FROM pedidos WHERE cliente_id=? AND pago_em IS NOT NULL').bind(c.id).first()).id;
  const form = (acao, extra, label, cls = 'sec', conf = '') =>
    `<form method="post" action="/conta/acao" style="display:inline" ${conf ? `onsubmit="return confirm('${conf}')"` : ''}><input type="hidden" name="acao" value="${acao}">${extra}<button class="${cls}">${label}</button></form>`;

  const ll = lic.map((l) => {
    const st = l.status !== 'ativa' ? `<span class="bad">${STATUS[l.status] || esc(l.status)}</span>` : l.expira < t ? '<span class="bad">vencida</span>' : '<span class="ok">ativa</span>';
    return `<tr><td>${esc(nomesProdutos(l.produtos))}${l.so_demo ? ' <span class="dim">(teste, só conta demo)</span>' : ''}</td><td>${dia(l.expira)}</td><td>${st}</td></tr>`;
  }).join('');
  const lc = contas.map((a) => `<tr><td><b>${esc(a.login)}</b></td><td>${esc(a.srv)}</td><td class="dim">${a.ultimo_acesso ? 'último contato ' + dia(a.ultimo_acesso) : 'ainda não conectou'}</td>
    <td>${form('conta_rem', `<input type="hidden" name="aid" value="${a.id}">`, 'Remover', 'sec', 'Remover esta conta? Os produtos param de funcionar nela.')}</td></tr>`).join('');
  const lp = peds.map((p) => {
    const reemb = p.pago_em && p.id === primeiro && t - p.pago_em <= 7 * DIA && ['pago', 'assinatura_ativa'].includes(p.status);
    const assin = p.modo === 'assinatura' && ['assinatura_ativa', 'pago'].includes(p.status);
    const acoes = [reemb ? form('reembolso', `<input type="hidden" name="pid" value="${p.id}">`, 'Pedir reembolso', 'red', 'Pedir o reembolso? O valor volta e o acesso é encerrado na hora.') : '',
      assin ? form('cancelar', `<input type="hidden" name="pid" value="${p.id}">`, 'Cancelar assinatura', 'sec', 'Cancelar a assinatura? Não haverá novas cobranças; o acesso vai até o fim do período pago.') : ''].join(' ');
    const st = { pago: 'pago', assinatura_ativa: 'assinatura ativa', assinatura_cancelada: 'assinatura cancelada', assinatura_pausada: 'assinatura pausada', refunded: 'reembolsado', charged_back: 'contestado' }[p.status] || p.status;
    return `<tr><td>${dia(p.pago_em || p.criado)}</td><td>${esc(nomesProdutos(p.produtos))}</td><td>${p.modo === 'assinatura' ? 'cartão, mensal' : p.meses + (p.meses > 1 ? ' meses' : ' mês')}</td><td>${brl(p.valor)}</td><td>${esc(st)}</td><td>${acoes}</td></tr>`;
  }).join('');

  const baixar = produtos.size
    ? `<a class="btn" href="/conta/baixar">Baixar meus produtos (.zip)</a>
<ol class="dim" style="margin-top:14px"><li>No MT5, abra <b>Arquivo &gt; Abrir pasta de dados</b> e extraia o zip dentro dessa pasta (ele já tem as pastas MQL5 certas).</li>
<li>Em <b>Ferramentas &gt; Opções &gt; Expert Advisors</b>, marque "Permitir WebRequest para as URLs listadas" e adicione <b>https://api.p2trader.com.br</b>.</li>
<li>Reinicie o MT5. No Navegador, em <b>Serviços</b>, clique com o botão direito em <b>P2_Licenca</b> e escolha <b>Iniciar</b>.</li>
<li>Coloque os produtos no gráfico. Versão nova? O painel avisa e é só baixar o zip de novo.</li></ol>`
    : '<p class="dim">Você não tem produtos ativos no momento.</p>';

  return paginaSite('Minha conta', `<h1>Olá, ${esc(c.nome.split(' ')[0] || c.email)}</h1><p class="dim">${esc(c.email)}</p>
<div class="card"><h2>Minhas licenças</h2><table><tr><th>Produtos</th><th>Vale até</th><th>Situação</th></tr>${ll || '<tr><td colspan=3 class="dim">nenhuma licença</td></tr>'}</table>
<p style="margin-top:14px"><a class="btn sec" href="/precos">${ativas.length ? 'Renovar ou adicionar produtos' : 'Assinar'}</a></p></div>
<div class="card"><h2>Downloads</h2>${baixar}</div>
<div class="card"><h2>Contas MT5 liberadas</h2><p class="dim">Até ${MAX_CONTAS} contas ao mesmo tempo (por exemplo, uma real e uma demo). O número e o servidor aparecem no MT5 em Arquivo &gt; Abrir uma conta.</p>
<table>${lc || '<tr><td class="dim">nenhuma conta cadastrada</td></tr>'}</table>
${contas.length < MAX_CONTAS ? `<form method="post" action="/conta/acao" class="row" style="margin-top:14px"><input type="hidden" name="acao" value="conta_add">
<label>Número da conta<input name="login" inputmode="numeric" required size="14"></label><label>Servidor da corretora<input name="srv" required size="26" placeholder="ClearInvestimentos-PRD"></label><button>Adicionar conta</button></form>` : ''}</div>
<div class="card"><h2>Pagamentos</h2><table><tr><th>Data</th><th>Produtos</th><th>Forma</th><th>Valor</th><th>Situação</th><th></th></tr>${lp || '<tr><td colspan=6 class="dim">nenhum pagamento</td></tr>'}</table>
<p class="dim" style="margin-top:10px">Reembolso: até 7 dias depois da primeira compra, direto por aqui.</p></div>`, msg, true);
}

// ---------- ações ------------------------------------------------------------------
async function acao(env, c, f) {
  const db = env.DB, t = agora(), a = f.get('acao');
  if (a === 'conta_add') {
    const login = String(f.get('login') || '').trim(), srv = String(f.get('srv') || '').trim();
    if (!/^\d{3,20}$/.test(login) || !/^[\w.\- ]{3,64}$/.test(srv)) return ir('/conta', 'Não foi possível: confira o número da conta e o servidor.');
    const n = (await db.prepare('SELECT COUNT(*) n FROM contas WHERE cliente_id=? AND ativa=1').bind(c.id).first()).n;
    if (n >= MAX_CONTAS) return ir('/conta', `Não foi possível: o limite é de ${MAX_CONTAS} contas. Remova uma antes.`);
    const ja = await db.prepare('SELECT * FROM contas WHERE login=? AND srv=?').bind(login, srv).first();
    if (ja && ja.cliente_id === c.id) {
      await db.prepare('UPDATE contas SET ativa=1 WHERE id=?').bind(ja.id).run();
      return ir('/conta', 'Conta reativada.');
    }
    const erro = await ligarConta(db, c.id, login, srv);
    return ir('/conta', erro ? 'Não foi possível: ' + erro + '. Fale com o suporte.' : 'Conta adicionada. Em até 5 minutos os produtos liberam nela.');
  }
  if (a === 'conta_rem') {
    const trocas = (await db.prepare("SELECT COUNT(*) n FROM eventos WHERE cliente_id=? AND tipo='conta_removida' AND quando>?").bind(c.id, t - 30 * DIA).first()).n;
    if (trocas >= MAX_TROCAS_30D) return ir('/conta', `Não foi possível: limite de ${MAX_TROCAS_30D} trocas de conta por mês. Fale com o suporte.`);
    const r = await db.prepare('UPDATE contas SET ativa=0 WHERE id=? AND cliente_id=?').bind(Number(f.get('aid')), c.id).run();
    if (r.meta.changes) await evento(db, 'conta_removida', c.id, 'conta ' + f.get('aid'));
    return ir('/conta', 'Conta removida.');
  }
  const p = await db.prepare('SELECT * FROM pedidos WHERE id=? AND cliente_id=?').bind(Number(f.get('pid')), c.id).first();
  if (!p) return ir('/conta', 'Não foi possível: pagamento não encontrado.');
  if (a === 'cancelar') {
    if (p.modo !== 'assinatura') return ir('/conta');
    await mp(env, 'PUT', '/preapproval/' + encodeURIComponent(p.mp_id), { status: 'cancelled' });
    await db.prepare("UPDATE pedidos SET status='assinatura_cancelada', atualizado=? WHERE id=?").bind(t, p.id).run();
    await evento(db, 'assinatura_cancelada', c.id, `pedido #${p.id} pelo cliente`);
    const l = await db.prepare('SELECT expira FROM licencas WHERE ref=?').bind('pedido:' + p.id).first();
    if (l) await enviar(env, c.email, ...MSG.cancelada(l.expira), c.id);
    return ir('/conta', 'Assinatura cancelada. O acesso continua até o fim do período pago.');
  }
  if (a === 'reembolso') {
    const primeiro = (await db.prepare('SELECT MIN(id) id FROM pedidos WHERE cliente_id=? AND pago_em IS NOT NULL').bind(c.id).first()).id;
    if (p.id !== primeiro || !p.pago_em || t - p.pago_em > 7 * DIA || !['pago', 'assinatura_ativa'].includes(p.status))
      return ir('/conta', 'Não foi possível: o reembolso pelo site vale até 7 dias depois da primeira compra.');
    if (p.modo === 'assinatura') {
      const pg = await db.prepare("SELECT pag_id FROM mp_pag WHERE pedido_id=? AND status='approved' ORDER BY quando LIMIT 1").bind(p.id).first();
      if (pg) await mp(env, 'POST', `/v1/payments/${encodeURIComponent(pg.pag_id)}/refunds`, {});
      try { await mp(env, 'PUT', '/preapproval/' + encodeURIComponent(p.mp_id), { status: 'cancelled' }); } catch { /* ja cancelada */ }
    } else {
      await mp(env, 'POST', `/v1/orders/${encodeURIComponent(p.mp_id)}/refund`, {});
    }
    await reembolsar(env, p, 'cliente', 'refunded');
    return ir('/conta', 'Reembolso pedido. O acesso foi encerrado e o valor volta pelo Mercado Pago.');
  }
  return ir('/conta');
}

// ---------- download ----------------------------------------------------------------
async function baixar(db, c) {
  const { produtos } = await situacao(db, c.id);
  if (!produtos.size) return ir('/conta', 'Não foi possível: você não tem produtos ativos.');
  const { results } = await db.prepare('SELECT caminho, produto, dados FROM arquivos').all();
  const sel = results.filter((r) => r.produto === 'SERVICO' || produtos.has(r.produto));
  if (!sel.some((r) => r.produto !== 'SERVICO')) return ir('/conta', 'Não foi possível: os arquivos ainda não foram publicados. Tente mais tarde.');
  const z = zip(sel.map((r) => ({ nome: r.caminho, dados: new Uint8Array(r.dados) })));
  await evento(db, 'download', c.id, `${sel.length} arquivos`);
  return new Response(z, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="P2_TRADER.zip"', 'Cache-Control': 'no-store' } });
}

// ---------- login ------------------------------------------------------------------
function pagLogin(msg) {
  return paginaSite('Área do cliente', `<h1>Área do cliente</h1>
<div class="card"><h2>Entrar</h2><p class="dim">Digite o e-mail usado na compra. Enviamos um link de acesso, sem senha.</p>
<form method="post" action="/conta/link" class="row"><input type="email" name="email" required placeholder="seu@email.com" style="flex:1;min-width:240px"><button>Receber link</button></form></div>`, msg, false);
}

export async function areaCliente(req, env, url) {
  const db = env.DB, p = url.pathname, t = agora();
  if (p === '/conta/link' && req.method === 'POST') {
    const email = String((await req.formData()).get('email') || '').trim().toLowerCase();
    const c = await db.prepare('SELECT * FROM clientes WHERE email=?').bind(email).first();
    if (c) {
      const rec = (await db.prepare('SELECT COUNT(*) n FROM logins WHERE cliente_id=? AND expira>?').bind(c.id, t).first()).n;
      if (rec < 5) {
        const tok = hex(crypto.getRandomValues(new Uint8Array(24)));
        await db.prepare('INSERT INTO logins(token,cliente_id,expira) VALUES(?,?,?)').bind(await sha(tok), c.id, t + 20 * 60).run();
        await enviar(env, c.email, ...MSG.login(`https://${url.host}/conta/entrar?t=${tok}`), c.id);
      }
    }
    return pagLogin('Se esse e-mail tiver cadastro, o link de acesso chega em instantes. Confira também o spam.');
  }
  if (p === '/conta/entrar') {
    const tok = url.searchParams.get('t') || '';
    const l = /^[0-9a-f]{48}$/.test(tok) ? await db.prepare('SELECT * FROM logins WHERE token=?').bind(await sha(tok)).first() : null;
    if (!l || l.usado || l.expira < t) return pagLogin('Não foi possível: esse link expirou ou já foi usado. Peça um novo.');
    await db.prepare('UPDATE logins SET usado=1 WHERE token=?').bind(l.token).run();
    await db.prepare('DELETE FROM logins WHERE expira<?').bind(t - DIA).run();
    const exp = t + 30 * DIA;
    await evento(db, 'login_cliente', l.cliente_id, req.headers.get('CF-Connecting-IP') || '');
    return new Response(null, { status: 303, headers: { Location: '/conta', 'Set-Cookie': `p2cli=${l.cliente_id}.${exp}.${await assina(db, l.cliente_id, exp)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * DIA}` } });
  }
  if (p === '/conta/sair') return new Response(null, { status: 303, headers: { Location: '/conta', 'Set-Cookie': 'p2cli=; Path=/; Max-Age=0' } });
  const c = await sessao(req, db);
  if (!c) return pagLogin(url.searchParams.get('m') || '');
  if (p === '/conta/baixar') return baixar(db, c);
  if (p === '/conta/acao' && req.method === 'POST') {
    try { return await acao(env, c, await req.formData()); }
    catch (e) { await evento(db, 'erro_cliente', c.id, e.message); return ir('/conta', 'Não foi possível concluir agora. Tente de novo ou fale com o suporte.'); }
  }
  return painel(db, c, url.searchParams.get('m') || '');
}
