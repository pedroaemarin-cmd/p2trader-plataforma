// Painel do Pedro: /admin (senha no segredo ADMIN_SENHA).
import { agora, cfgGet, cfgSet, evento } from './db.js';
import { chaveExiste, gerarChave, importarChave, chavePublica, sementeBackup, hex } from './chave.js';
import { PRODUTOS, CODIGOS } from './passe.js';
import { lerPrecos, salvarPrecos, TABELA_ATLAS } from './precos.js';
import { vagasFundador } from './mp.js';
import { lerAnalytics, salvarAnalytics, gaValidar, exemplosServidor } from './analytics.js';
import { lancamento, salvarLancamento, cookiePrevia, CAMPOS_LEGAIS, lerLegal } from './site.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const data = (t) => (t ? new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');
const dia = (t) => (t ? new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');

// ---------- sessao -------------------------------------------------------
async function chaveSessao(db) {
  let k = await cfgGet(db, 'sessao_key');
  if (!k) { k = hex(crypto.getRandomValues(new Uint8Array(32))); await cfgSet(db, 'sessao_key', k); }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function assinaSessao(db, exp) {
  const k = await chaveSessao(db);
  return exp + '.' + hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('adm' + exp)));
}
async function sessaoOk(req, db) {
  const m = (req.headers.get('Cookie') || '').match(/p2adm=(\d+)\.([0-9a-f]{64})/);
  if (!m || Number(m[1]) < agora()) return false;
  return (await assinaSessao(db, m[1])) === m[1] + '.' + m[2];
}
function igual(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let r = 0; for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}
const falhas = new Map();   // limite simples de tentativas por IP

// ---------- html ---------------------------------------------------------
const CSS = `
*{box-sizing:border-box}body{margin:0;background:#0e0f13;color:#edeef2;font:14px/1.45 Segoe UI,Inter,Arial,sans-serif}
a{color:#f5b800}header{display:flex;gap:18px;align-items:center;padding:14px 24px;border-bottom:1px solid #2a2c35;background:#121318}
header b{color:#f5b800;font-size:16px;letter-spacing:.5px}main{max-width:1100px;margin:0 auto;padding:20px}
.card{background:#17181f;border:1px solid #2c2e38;border-left:3px solid #f5b800;border-radius:10px;padding:16px 18px;margin:0 0 16px}
h2{margin:0 0 12px;font-size:15px;color:#f5b800;text-transform:uppercase;letter-spacing:.4px}
table{width:100%;border-collapse:collapse}td,th{padding:7px 8px;border-bottom:1px solid #262833;text-align:left;vertical-align:top}th{color:#8a8d98;font-weight:600;font-size:12px}
input,select,textarea{background:#1e1f27;border:1px solid #3a3c48;color:#edeef2;border-radius:6px;padding:7px 9px;font:inherit}
button{background:#f5b800;color:#111;border:0;border-radius:6px;padding:8px 14px;font-weight:700;cursor:pointer}
button.sec{background:#2a2c36;color:#edeef2}button.red{background:#ef4444;color:#fff}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:end}.row label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:#8a8d98}
.chk{display:flex;flex-wrap:wrap;gap:8px 16px;margin:10px 0}.chk label{color:#edeef2;font-size:13px;flex-direction:row;align-items:center;gap:6px}
.ok{color:#22c55e}.bad{color:#ef4444}.dim{color:#8a8d98}.mono{font-family:Consolas,monospace;word-break:break-all}
.msg{padding:10px 14px;border-radius:8px;background:#1c2a1f;border:1px solid #22c55e;margin-bottom:16px}.msg.e{background:#2a1c1c;border-color:#ef4444}
`;
function pagina(titulo, corpo, msg) {
  const aviso = msg ? `<div class="msg ${msg.startsWith('ERRO') ? 'e' : ''}">${esc(msg)}</div>` : '';
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)} - P2 TRADER</title><meta name="robots" content="noindex"><style>${CSS}</style></head><body>
<header><b>P2 TRADER</b><a href="/admin">Clientes</a><a href="/admin/pedidos">Pedidos</a><a href="/admin/precos">Precos</a><a href="/admin/arquivos">Arquivos</a><a href="/admin/lancamento">Lancamento</a><a href="/admin/versoes">Versoes</a><a href="/admin/eventos">Eventos</a><a href="/admin/chave">Chave</a><span style="flex:1"></span><a href="/admin/sair">Sair</a></header>
<main>${aviso}${corpo}</main></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const ir = (url, msg) => new Response(null, { status: 303, headers: { Location: url + (msg ? (url.includes('?') ? '&' : '?') + 'm=' + encodeURIComponent(msg) : '') } });

function caixasProdutos(sel = []) {
  return `<div class="chk"><label><input type="checkbox" name="p" value="TUDO" ${sel.includes('TUDO') ? 'checked' : ''}> <b>SUITE COMPLETA (todos)</b></label>` +
    PRODUTOS.map(([c, n]) => `<label><input type="checkbox" name="p" value="${c}" ${sel.includes(c) ? 'checked' : ''}> ${esc(n)}</label>`).join('') + '</div>';
}
function produtosDoForm(f) {
  const p = f.getAll('p').filter((x) => x === 'TUDO' || CODIGOS.includes(x));
  return p.includes('TUDO') ? ['TUDO'] : p;
}

// ---------- paginas ------------------------------------------------------
async function pgClientes(db, msg, q, todos) {
  const busca = (q || '').trim();
  const filtro = todos || busca ? '' : 'AND id IN (SELECT cliente_id FROM licencas)';
  const sql = busca
    ? `SELECT * FROM clientes WHERE (email LIKE ?1 OR nome LIKE ?1 OR id IN (SELECT cliente_id FROM contas WHERE login LIKE ?1)) ORDER BY id DESC LIMIT 200`
    : `SELECT * FROM clientes WHERE 1=1 ${filtro} ORDER BY id DESC LIMIT 200`;
  const st = db.prepare(sql);
  const cli = (busca ? await st.bind('%' + busca + '%').all() : await st.all()).results;
  const t = agora();
  const lic = (await db.prepare('SELECT cliente_id, produtos, expira, status FROM licencas').all()).results;
  const ativos = new Set(lic.filter((l) => l.status === 'ativa' && l.expira > t).map((l) => l.cliente_id));
  const linhas = cli.map((c) => `<tr><td><a href="/admin/cliente?id=${c.id}">${esc(c.email)}</a></td><td>${esc(c.nome)}</td>
    <td>${ativos.has(c.id) ? '<span class="ok">ativo</span>' : '<span class="dim">sem licenca ativa</span>'}</td><td class="dim">${dia(c.criado)}</td></tr>`).join('');
  const chave = await chaveExiste(db);
  return pagina('Clientes', `
${chave ? '' : '<div class="msg e">A chave de assinatura ainda nao foi criada. Va em <a href="/admin/chave">Chave</a> antes de liberar clientes.</div>'}
<div class="card"><h2>Liberar acesso (cliente novo ou existente)</h2>
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="novo">
<div class="row"><label>E-mail<input name="email" type="email" required size="28"></label><label>Nome<input name="nome" size="22"></label>
<label>Conta MT5 (numero)<input name="login" inputmode="numeric" size="14"></label><label>Servidor da corretora<input name="srv" placeholder="ClearInvestimentos-PRD" size="24"></label>
<label>Dias<input name="dias" type="number" value="30" min="1" style="width:80px"></label></div>
${caixasProdutos()}
<div class="row"><label style="flex-direction:row;gap:6px;color:#edeef2"><input type="checkbox" name="so_demo" value="1"> so conta demo (teste gratis)</label>
<label>Observacao<input name="obs" size="40" placeholder="ex.: cortesia, parceiro"></label><button>Liberar</button></div></form></div>
<div class="card"><h2>Clientes</h2><form class="row" method="get" action="/admin"><input name="q" value="${esc(busca)}" placeholder="buscar e-mail, nome ou conta" size="32"><button class="sec">Buscar</button></form><br>
<p class="dim">${todos ? 'Mostrando todos, inclusive quem so iniciou uma compra. <a href="/admin">Esconder</a>' : 'Mostrando quem ja teve licenca. <a href="/admin?todos=1">Mostrar todos</a>'}</p>
<table><tr><th>E-mail</th><th>Nome</th><th>Situacao</th><th>Desde</th></tr>${linhas || '<tr><td colspan=4 class="dim">nenhum cliente</td></tr>'}</table></div>`, msg);
}

async function pgCliente(db, id, msg) {
  const c = await db.prepare('SELECT * FROM clientes WHERE id=?').bind(id).first();
  if (!c) return ir('/admin', 'ERRO: cliente nao encontrado');
  const t = agora();
  const contas = (await db.prepare('SELECT * FROM contas WHERE cliente_id=? ORDER BY id').bind(id).all()).results;
  const lic = (await db.prepare('SELECT * FROM licencas WHERE cliente_id=? ORDER BY id DESC').bind(id).all()).results;
  const ev = (await db.prepare('SELECT * FROM eventos WHERE cliente_id=? ORDER BY id DESC LIMIT 30').bind(id).all()).results;
  const ac = (await db.prepare('SELECT * FROM aceites WHERE cliente_id=? ORDER BY id DESC LIMIT 20').bind(id).all()).results;
  const btn = (acao, extra, label, cls = 'sec') =>
    `<form method="post" action="/admin/acao" style="display:inline"><input type="hidden" name="acao" value="${acao}"><input type="hidden" name="cid" value="${id}">${extra}<button class="${cls}">${label}</button></form>`;
  const lc = contas.map((a) => `<tr><td class="mono">${esc(a.login)}</td><td>${esc(a.srv)}</td><td>${a.tipo === 'R' ? 'real' : 'demo'}</td>
    <td>${a.ativa ? '<span class="ok">ativa</span>' : '<span class="bad">desativada</span>'}</td><td class="dim">${data(a.ultimo_acesso)}</td>
    <td>${btn(a.ativa ? 'conta_off' : 'conta_on', `<input type="hidden" name="aid" value="${a.id}">`, a.ativa ? 'Desativar' : 'Reativar')}</td></tr>`).join('');
  const ll = lic.map((l) => {
    const st = l.status !== 'ativa' ? `<span class="bad">${esc(l.status)}</span>` : l.expira < t ? '<span class="bad">vencida</span>' : '<span class="ok">ativa</span>';
    const h = `<input type="hidden" name="lid" value="${l.id}">`;
    return `<tr><td>${esc(l.produtos === 'TUDO' ? 'SUITE COMPLETA' : l.produtos.replace(/,/g, ', '))}${l.so_demo ? ' <span class="dim">(so demo)</span>' : ''}</td><td>${dia(l.expira)}</td><td>${st}</td><td class="dim">${esc(l.origem)}${l.obs ? ' - ' + esc(l.obs) : ''}</td>
    <td>${l.status === 'ativa' ? btn('lic_mais', h + '<input name="dias" type="number" value="30" style="width:60px">', '+ dias') + ' ' + btn('lic_cancelar', h, 'Cancelar') + ' ' + btn('lic_reembolso', h, 'Reembolsada', 'red') : btn('lic_reativar', h, 'Reativar')}</td></tr>`;
  }).join('');
  const le = ev.map((e) => `<tr><td class="dim">${data(e.quando)}</td><td>${esc(e.tipo)}</td><td>${esc(e.detalhe)}</td></tr>`).join('');
  return pagina(c.email, `
<div class="card"><h2>${esc(c.email)}</h2>
<form method="post" action="/admin/acao" class="row"><input type="hidden" name="acao" value="cli_editar"><input type="hidden" name="cid" value="${id}">
<label>Nome<input name="nome" value="${esc(c.nome)}" size="26"></label><label>Observacao<input name="obs" value="${esc(c.obs)}" size="40"></label><button class="sec">Salvar</button></form>
<p class="dim">Cliente desde ${dia(c.criado)}</p></div>
<div class="card"><h2>Contas MT5</h2><table><tr><th>Conta</th><th>Servidor</th><th>Tipo</th><th>Situacao</th><th>Ultimo contato</th><th></th></tr>${lc || '<tr><td colspan=6 class="dim">nenhuma conta</td></tr>'}</table><br>
<form method="post" action="/admin/acao" class="row"><input type="hidden" name="acao" value="conta_nova"><input type="hidden" name="cid" value="${id}">
<label>Conta MT5<input name="login" inputmode="numeric" required size="14"></label><label>Servidor da corretora<input name="srv" required size="26"></label><button>Adicionar conta</button></form></div>
<div class="card"><h2>Licencas</h2><table><tr><th>Produtos</th><th>Vale ate</th><th>Situacao</th><th>Origem</th><th></th></tr>${ll || '<tr><td colspan=5 class="dim">nenhuma licenca</td></tr>'}</table><br>
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="lic_nova"><input type="hidden" name="cid" value="${id}">
${caixasProdutos()}<div class="row"><label>Dias<input name="dias" type="number" value="30" min="1" style="width:80px"></label>
<label style="flex-direction:row;gap:6px;color:#edeef2"><input type="checkbox" name="so_demo" value="1"> so conta demo</label><label>Observacao<input name="obs" size="30"></label><button>Nova licenca</button></div></form></div>
<div class="card"><h2>Aceites dos termos</h2><table><tr><th>Quando</th><th>Tipo</th><th>Versao</th><th>Pedido</th><th>IP</th><th>Condicoes aceitas</th></tr>${ac.map((a) => `<tr><td class="dim">${data(a.quando)}</td><td>${esc(a.tipo)}</td><td>${esc(a.termos)}</td><td>${a.pedido_id ? '#' + a.pedido_id : '-'}</td><td class="mono">${esc(a.ip)}</td><td class="dim" style="white-space:pre-line;font-size:12px">${esc(a.resumo)}</td></tr>`).join('') || '<tr><td colspan=6 class="dim">nenhum aceite</td></tr>'}</table></div>
<div class="card"><h2>Historico</h2><table>${le || '<tr><td class="dim">sem eventos</td></tr>'}</table></div>
<div class="card" style="border-color:#7a3434"><h2 style="color:#ef6b6b">Excluir cliente</h2>
<p class="dim">Apaga o cadastro, as contas MT5, as licencas (os produtos param em ate 5 minutos) e os pedidos nao pagos. Pagamentos confirmados e os aceites deles ficam no historico de Pedidos, sem o cadastro. Nao da para desfazer.</p>
<form method="post" action="/admin/acao" class="row" onsubmit="return confirm('Excluir ${esc(c.email)} de vez?')"><input type="hidden" name="acao" value="cli_excluir"><input type="hidden" name="cid" value="${id}">
<label>Digite o e-mail do cliente para confirmar<input name="confirma" size="32" autocomplete="off" placeholder="${esc(c.email)}"></label><button class="red">Excluir cliente</button></form></div>`, msg);
}

async function pgVersoes(db, msg) {
  const v = Object.fromEntries((await db.prepare('SELECT * FROM versoes').all()).results.map((r) => [r.produto, r]));
  const linhas = PRODUTOS.map(([c, n]) => {
    const r = v[c] || {};
    return `<tr><td>${esc(n)}<div class="dim">${c}</div></td><td><input name="u_${c}" value="${esc(r.ultima || '')}" size="6" placeholder="1.05"></td>
    <td><input name="m_${c}" value="${esc(r.minima || '')}" size="6"></td><td><input name="n_${c}" value="${esc(r.notas || '')}" size="44"></td></tr>`;
  }).join('');
  return pagina('Versoes', `<div class="card"><h2>Versoes publicadas</h2>
<p class="dim"><b>Ultima</b>: quem tiver versao menor ve "ATUALIZACAO DISPONIVEL". <b>Minima</b>: abaixo dela o produto bloqueia ate atualizar (use so para defeito grave).</p>
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="versoes"><table><tr><th>Produto</th><th>Ultima</th><th>Minima</th><th>O que mudou</th></tr>${linhas}</table><br><button>Salvar versoes</button></form></div>`, msg);
}

const brl = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

const STPED = { aguardando: 'aguardando pagamento', expirado: 'expirado (nao pago)', pago: 'pago', refunded: 'reembolsado', charged_back: 'contestado',
  assinatura_ativa: 'assinatura ativa', assinatura_cancelada: 'assinatura cancelada', assinatura_pausada: 'assinatura pausada', erro: 'erro ao criar no Mercado Pago' };

async function pgPedidos(db, msg) {
  const ped = (await db.prepare("SELECT p.*, COALESCE(c.email, '(cliente excluido)') email FROM pedidos p LEFT JOIN clientes c ON c.id=p.cliente_id ORDER BY p.id DESC LIMIT 300").all()).results;
  const t = agora(), mes = t - 30 * 86400;
  const pagos = (await db.prepare("SELECT COALESCE(SUM(valor),0) s, COUNT(*) n FROM mp_pag WHERE status='approved' AND quando>?").bind(mes).first());
  const ativos = (await db.prepare("SELECT COUNT(DISTINCT cliente_id) n FROM licencas WHERE status='ativa' AND expira>? AND origem<>'teste'").bind(t).first());
  const testes = (await db.prepare("SELECT COUNT(DISTINCT cliente_id) n FROM licencas WHERE status='ativa' AND expira>? AND origem='teste'").bind(t).first());
  const cor = (st) => (['pago', 'assinatura_ativa'].includes(st) ? 'ok' : ['refunded', 'charged_back', 'assinatura_cancelada'].includes(st) ? 'bad' : 'dim');
  const l = ped.map((p) => `<tr><td>#${p.id}</td><td class="dim">${data(p.criado)}</td><td><a href="/admin/cliente?id=${p.cliente_id}">${esc(p.email)}</a></td>
    <td>${esc(p.plano && p.plano !== 'AVULSOS' ? (p.plano === 'FULL' ? 'FULL' : p.plano.replace('PAC:', '')) : p.produtos.replace(/,/g, ', '))}${p.fundador ? ' <span class="ok">FUNDADOR</span>' : ''}</td><td>${p.modo === 'assinatura' ? 'cartao, renova ' + (p.meses === 12 ? 'anual' : 'mensal') : 'unico, ' + (p.meses === 12 ? 'anual' : p.meses + ' mes(es)')}</td><td>${brl(p.valor)}</td><td class="${cor(p.status)}">${esc(STPED[p.status] || p.status)}</td></tr>`).join('');
  return pagina('Pedidos', `<div class="card"><h2>Ultimos 30 dias</h2><div class="row" style="gap:40px">
<div><div class="dim">Recebido</div><b style="font-size:22px">${brl(pagos.s)}</b> <span class="dim">(${pagos.n} pagamentos)</span></div>
<div><div class="dim">Clientes pagantes ativos</div><b style="font-size:22px">${ativos.n}</b></div><div><div class="dim">Em teste gratis</div><b style="font-size:22px">${testes.n}</b></div></div></div>
<div class="card"><h2>Pedidos</h2><table><tr><th>#</th><th>Quando</th><th>Cliente</th><th>Produtos</th><th>Forma</th><th>Valor</th><th>Situacao</th></tr>${l || '<tr><td colspan=7 class="dim">nenhum pedido</td></tr>'}</table></div>`, msg);
}

async function pgPrecos(db, msg) {
  const p = await lerPrecos(db);
  const vg = await vagasFundador(db, p);
  const num = (n, v, w = 90) => `<input name="${n}" value="${v ? esc(v) : ''}" inputmode="decimal" style="width:${w}px">`;
  const linhas = PRODUTOS.map(([c, n]) => `<tr><td>${esc(n)}</td><td>${num('pm_' + c, p.produtos[c].m)}</td><td>${num('pa_' + c, p.produtos[c].a)}</td></tr>`).join('');
  const pac = [0, 1, 2, 3, 4, 5].map((i) => {
    const c = p.pacotes[i] || { id: '', nome: '', desc: '', produtos: [], m: '', a: '' };
    return `<tr><td><input name="kn_${i}" value="${esc(c.nome)}" size="18" placeholder="nome"><br><input name="kd_${i}" value="${esc(c.desc)}" size="18" placeholder="frase curta"></td>
<td><input name="kp_${i}" value="${esc(c.produtos.join(','))}" size="34" placeholder="FLUXO,ABSORCAO,LIQUIDEZ"></td><td>${num('km_' + i, c.m)}</td><td>${num('ka_' + i, c.a)}</td></tr>`;
  }).join('');
  const vazio = !(p.full.m > 0) && !Object.values(p.produtos).some((x) => x.m > 0);
  return pagina('Precos', `
<div class="card"><h2>Proposta do Atlas (especificacao v1.0)</h2><p class="dim">Carrega os 10 produtos (mensal e anual), os 4 pacotes, o Full (R$ 99,90 / R$ 999,00), Fundador (R$ 69,90, 30 vagas, 12 meses, <b>desligado</b>) e teste de 15 dias. Depois confira e ajuste abaixo.</p>
<form method="post" action="/admin/acao" ${vazio ? '' : `onsubmit="return confirm('Substituir a tabela atual pela proposta do Atlas?')"`}><input type="hidden" name="acao" value="precos_atlas"><button class="sec">Carregar proposta do Atlas</button></form></div>
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="precos">
<div class="card"><h2>Produtos (R$)</h2><p class="dim">Vazio ou 0 = nao vende naquele periodo.</p><table><tr><th>Produto</th><th>Mensal</th><th>Anual</th></tr>${linhas}
<tr><td><b>P2 Trader Center Full</b> (os 10 produtos)</td><td>${num('fm', p.full.m)}</td><td>${num('fa', p.full.a)}</td></tr></table></div>
<div class="card"><h2>Pacotes</h2><p class="dim">Codigos: ${CODIGOS.join(', ')}. Linha sem nome ou sem preco e ignorada.</p><table><tr><th>Nome</th><th>Produtos</th><th>Mensal</th><th>Anual</th></tr>${pac}</table></div>
<div class="card"><h2>Clientes Fundadores</h2><p class="dim">Full mensal no cartao com renovacao automatica. Depois dos meses de fundador, o sistema avisa o cliente 30 dias antes e passa a assinatura para o preco mensal do Full. Vagas ocupadas: <b>${vg.usadas}</b> de ${p.fundador.vagas} (pagos, sem reembolso, + reservas de ate 1 hora).</p>
<div class="row"><label style="flex-direction:row;gap:6px;color:#edeef2"><input type="checkbox" name="f_ativo" value="1" ${p.fundador.ativo ? 'checked' : ''}> oferta ativa</label>
<label>Preco mensal${num('f_preco', p.fundador.preco)}</label><label>Vagas${num('f_vagas', p.fundador.vagas, 70)}</label><label>Meses${num('f_meses', p.fundador.meses, 70)}</label></div></div>
<div class="card"><h2>Regras</h2><div class="row">
<label>Teste gratis (dias)${num('teste_dias', p.teste_dias, 70)}</label><label>Tolerancia apos vencer (dias)${num('folga_dias', p.folga_dias, 70)}</label></div></div>
<button>Salvar precos</button> <a href="/precos" target="_blank" style="margin-left:14px">ver pagina de precos</a></form>`, msg);
}

const PASTAS = { Indicators: 'Indicadores', Experts: 'Experts (robos)', Services: 'Servicos' };
async function pgArquivos(db, msg) {
  const { results } = await db.prepare('SELECT caminho, produto, versao, tamanho, atualizado FROM arquivos ORDER BY produto, caminho').all();
  const l = results.map((r) => `<tr><td class="mono">${esc(r.caminho)}</td><td>${esc(r.produto)}</td><td>${esc(r.versao)}</td><td>${Math.round(r.tamanho / 1024)} KB</td><td class="dim">${data(r.atualizado)}</td>
    <td><form method="post" action="/admin/acao" onsubmit="return confirm('Remover este arquivo do download?')"><input type="hidden" name="acao" value="arq_rem"><input type="hidden" name="caminho" value="${esc(r.caminho)}"><button class="sec">Remover</button></form></td></tr>`).join('');
  const opts = ['SERVICO', ...CODIGOS].map((c) => `<option value="${c}">${c === 'SERVICO' ? 'SERVICO (P2 Licenca, vai para todos)' : c}</option>`).join('');
  return pagina('Arquivos', `<div class="card"><h2>Publicar arquivo (.ex5)</h2>
<p class="dim">O cliente baixa um zip so com os arquivos dos produtos do plano dele, mais o servico P2 Licenca. Envie a versao protegida (Cloud Protector). Enviar de novo um arquivo com o mesmo nome substitui o anterior.</p>
<form method="post" action="/admin/acao" enctype="multipart/form-data" class="row"><input type="hidden" name="acao" value="arq_add">
<label>Produto<select name="produto">${opts}</select></label><label>Pasta no MT5<select name="pasta">${Object.entries(PASTAS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
<label>Versao<input name="versao" size="6" placeholder="1.05"></label><label>Arquivo<input type="file" name="arq" accept=".ex5" required></label><button>Publicar</button></form></div>
<div class="card"><h2>Publicados</h2><table><tr><th>Caminho no zip</th><th>Produto</th><th>Versao</th><th>Tamanho</th><th>Atualizado</th><th></th></tr>${l || '<tr><td colspan=6 class="dim">nenhum arquivo</td></tr>'}</table></div>`, msg);
}

async function cardGA(db) {
  const a = await lerAnalytics(db);
  const bt = (m, txt, cls = 'sec') => `<form method="post" action="/admin/acao" style="display:inline"><input type="hidden" name="acao" value="ga_modo"><input type="hidden" name="modo" value="${m}"><button class="${cls}" ${a.modo === m ? 'disabled' : ''}>${txt}</button></form>`;
  const st = { desligado: '<b class="bad">DESLIGADO</b> - nenhum script do Google no site', teste: '<b class="ok">TESTE</b> - so nos navegadores com a previa ativada, eventos em DebugView', ligado: '<b class="ok">LIGADO</b> - todos os visitantes (com banner de consentimento) desde ' + esc(a.desde) }[a.modo];
  return `<div class="card"><h2>Google Analytics 4</h2><p>${st}</p>
<form method="post" action="/admin/acao" class="row"><input type="hidden" name="acao" value="ga_id"><label>ID de medicao<input name="id" value="${esc(a.id)}" size="16"></label><button class="sec">Salvar ID</button></form>
<p>${bt('desligado', 'Desligar')} ${bt('teste', 'Modo teste (so previa)')} ${bt('ligado', 'Ligar para todos', '')}</p>
${(() => { const v = a.validacao; return v ? `<p><b>Ultima validacao no Google</b> (${esc(v.quando)}):</p><table>${v.res.map((x) => `<tr><td>${esc(x.nome)}</td><td>${x.mensagens.length ? '<span class="bad">' + esc(x.mensagens.join(' | ')) + '</span>' : x.http === 200 ? '<span class="ok">valido</span>' : '<span class="bad">HTTP ' + x.http + '</span>'}</td></tr>`).join('')}</table>` : ''; })()}
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="ga_validar"><button class="sec">Validar eventos do servidor no Google</button></form>
<p class="dim">Usa o endpoint oficial de validacao (debug/mp/collect): nao registra nada no GA. Precisa do GA_API_SECRET.</p>
<p class="dim">Ligar para todos so depois de aprovar a politica de privacidade 1.1 (ela passa a aparecer no site automaticamente). Eventos de compra e teste dependem do segredo GA_API_SECRET na Cloudflare.</p></div>`;
}

async function pgLancamento(db, msg) {
  const l = await lancamento(db);
  const lg = await lerLegal(db);
  const faltam = CAMPOS_LEGAIS.filter(([k]) => k !== 'atendimento' && !lg[k]).map(([, n]) => n.split(' (')[0]);
  const st = (on, a, b) => (on ? `<b class="ok">${a}</b>` : `<b class="bad">${b}</b>`);
  return pagina('Lancamento', `<div class="card"><h2>Lancamento do site</h2>
<table><tr><td>Site publico (p2trader.com.br)</td><td>${st(l.site, 'ABERTO', 'FECHADO - visitantes veem "em breve"')}</td>
<td><form method="post" action="/admin/acao"><input type="hidden" name="acao" value="lanc"><input type="hidden" name="campo" value="site"><button class="${l.site ? 'red' : ''}">${l.site ? 'Fechar site' : 'Abrir site'}</button></form></td></tr>
<tr><td>Vendas e teste gratis</td><td>${st(l.vendas, 'ABERTAS', 'FECHADAS - sem cobranca')}</td>
<td><form method="post" action="/admin/acao"><input type="hidden" name="acao" value="lanc"><input type="hidden" name="campo" value="vendas"><button class="${l.vendas ? 'red' : ''}">${l.vendas ? 'Fechar vendas' : 'Abrir vendas'}</button></form></td></tr>
<tr><td>Cartao com renovacao automatica<div class="dim">desligado: so pagamento unico (Pix, boleto ou cartao). A oferta Fundadores depende disto.</div></td><td>${st(l.recorrente, 'LIGADO', 'DESLIGADO')}</td>
<td><form method="post" action="/admin/acao"><input type="hidden" name="acao" value="lanc"><input type="hidden" name="campo" value="recorrente"><button class="sec">${l.recorrente ? 'Desligar' : 'Ligar'}</button></form></td></tr></table>
<p class="dim">A area do cliente, o painel e as licencas do MT5 funcionam sempre, aberto ou fechado.</p></div>
<div class="card"><h2>Dados legais (aparecem nos termos de uso e na privacidade)</h2>
<p class="dim">Obrigatorios para vender pela internet (Decreto 7.962/2013): nome, CPF ou CNPJ, endereco e contato.</p>
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="legal">${CAMPOS_LEGAIS.map(([k, n]) => `<div class="row" style="margin:6px 0"><label style="flex:1">${n}<input name="${k}" value="${esc(lg[k] || '')}" style="width:100%"></label></div>`).join('')}
<button>Salvar dados legais</button> <a href="https://p2trader.com.br/termos" target="_blank" style="margin-left:12px">ver termos</a></form>
${faltam.length ? `<p class="bad">Faltam: ${faltam.join(', ')}. Preencha antes de abrir o site.</p>` : ''}</div>
${await cardGA(db)}
<div class="card"><h2>Previa (so neste navegador)</h2><p>Libera o site completo e a compra so para voce, por 14 dias, mesmo com tudo fechado. Use para testar antes do lancamento.</p>
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="previa"><button>Ativar previa neste navegador</button></form></div>`, msg);
}

async function pgEventos(db, msg) {
  const ev = (await db.prepare('SELECT e.*, c.email FROM eventos e LEFT JOIN clientes c ON c.id=e.cliente_id ORDER BY e.id DESC LIMIT 200').all()).results;
  const l = ev.map((e) => `<tr><td class="dim">${data(e.quando)}</td><td>${esc(e.tipo)}</td><td>${e.cliente_id ? `<a href="/admin/cliente?id=${e.cliente_id}">${esc(e.email)}</a>` : ''}</td><td>${esc(e.detalhe)}</td></tr>`).join('');
  return pagina('Eventos', `<div class="card"><h2>Ultimos eventos</h2><table>${l || '<tr><td class="dim">nada ainda</td></tr>'}</table></div>`, msg);
}

async function pgChave(db, msg, mostrar) {
  const pub = await chavePublica(db);
  if (!pub) return pagina('Chave', `<div class="card"><h2>Chave de assinatura</h2>
<p>Ainda nao existe. Ela e criada uma unica vez e assina todas as licencas. Depois de criar, mande a <b>chave publica</b> para o Claude embutir nos produtos e guarde o <b>backup</b> fora do computador.</p>
<form method="post" action="/admin/acao"><input type="hidden" name="acao" value="gerar_chave"><button>Criar chave agora</button></form>
<details style="margin-top:16px"><summary class="dim">Restaurar de um backup</summary><form method="post" action="/admin/acao" class="row" style="margin-top:10px"><input type="hidden" name="acao" value="importar_chave"><input name="semente" size="70" class="mono" placeholder="64 caracteres do backup"><button class="sec">Restaurar</button></form></details></div>`, msg);
  const bloco = (rot, val) => `<p>${rot}</p><div class="mono" style="background:#1e1f27;padding:10px;border-radius:6px;user-select:all">${esc(val)}</div>`;
  let backup = `<form method="post" action="/admin/chave"><input type="hidden" name="ver" value="1"><button class="sec">Mostrar backup da chave privada</button></form>`;
  if (mostrar) backup = bloco('<b class="bad">Backup da chave privada.</b> Guarde num gerenciador de senhas ou papel, fora do computador. Nunca mande para ninguem, nem para o Claude.', await sementeBackup(db));
  return pagina('Chave', `<div class="card"><h2>Chave de assinatura</h2>${bloco('<b>Chave publica</b> (pode mandar para o Claude, ela vai dentro dos produtos):', pub)}<br>${backup}</div>`, msg);
}

// ---------- acoes --------------------------------------------------------
async function acao(db, f, host = '', env = {}) {
  const t = agora();
  const a = f.get('acao');
  const cid = Number(f.get('cid')) || 0;
  const dias = Math.max(1, Math.min(3660, Number(f.get('dias')) || 30));
  switch (a) {
    case 'gerar_chave': { await gerarChave(db); await evento(db, 'chave_criada', null, ''); return ir('/admin/chave', 'Chave criada. Copie a chave publica e mande para o Claude; guarde o backup.'); }
    case 'importar_chave': { await importarChave(db, String(f.get('semente') || '').trim().toLowerCase()); await evento(db, 'chave_restaurada', null, ''); return ir('/admin/chave', 'Chave restaurada.'); }
    case 'novo': {
      const email = String(f.get('email') || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return ir('/admin', 'ERRO: e-mail invalido');
      const prods = produtosDoForm(f);
      if (!prods.length) return ir('/admin', 'ERRO: marque pelo menos um produto');
      await db.prepare('INSERT INTO clientes(email,nome,criado) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET nome=CASE WHEN excluded.nome<>\'\' THEN excluded.nome ELSE clientes.nome END')
        .bind(email, String(f.get('nome') || '').trim(), t).run();
      const c = await db.prepare('SELECT id FROM clientes WHERE email=?').bind(email).first();
      await db.prepare('INSERT INTO licencas(cliente_id,produtos,expira,so_demo,origem,obs,criado,atualizado) VALUES(?,?,?,?,?,?,?,?)')
        .bind(c.id, prods.join(','), t + dias * 86400, f.get('so_demo') ? 1 : 0, 'manual', String(f.get('obs') || ''), t, t).run();
      await evento(db, 'licenca_manual', c.id, `${prods.join(',')} por ${dias} dias`);
      const login = String(f.get('login') || '').trim(), srv = String(f.get('srv') || '').trim();
      if (login) {
        if (!/^\d{1,20}$/.test(login) || !srv) return ir('/admin/cliente?id=' + c.id, 'ERRO: licenca criada, mas a conta MT5 ou o servidor estao invalidos');
        await novaConta(db, c.id, login, srv);
      }
      return ir('/admin/cliente?id=' + c.id, 'Acesso liberado.');
    }
    case 'cli_excluir': {
      // apaga cadastro, contas MT5, licencas e links de acesso. Pagamentos confirmados e seus aceites ficam guardados
      // (obrigacao legal e contabil), sem o cadastro; pedidos nao pagos sao apagados.
      const c = await db.prepare('SELECT email FROM clientes WHERE id=?').bind(cid).first();
      if (!c) return ir('/admin', 'ERRO: cliente nao encontrado');
      if (String(f.get('confirma') || '').trim().toLowerCase() !== c.email) return ir('/admin/cliente?id=' + cid, 'ERRO: digite o e-mail do cliente para confirmar a exclusao.');
      const pagos = (await db.prepare('SELECT COUNT(*) n FROM pedidos WHERE cliente_id=? AND pago_em IS NOT NULL').bind(cid).first()).n;
      await db.batch([
        db.prepare('DELETE FROM aceites WHERE cliente_id=? AND (pedido_id IS NULL OR pedido_id IN (SELECT id FROM pedidos WHERE cliente_id=? AND pago_em IS NULL))').bind(cid, cid),
        db.prepare('DELETE FROM mp_pag WHERE pedido_id IN (SELECT id FROM pedidos WHERE cliente_id=? AND pago_em IS NULL)').bind(cid),
        db.prepare('DELETE FROM pedidos WHERE cliente_id=? AND pago_em IS NULL').bind(cid),
        db.prepare('DELETE FROM licencas WHERE cliente_id=?').bind(cid),
        db.prepare('DELETE FROM contas WHERE cliente_id=?').bind(cid),
        db.prepare('DELETE FROM logins WHERE cliente_id=?').bind(cid),
        db.prepare('DELETE FROM clientes WHERE id=?').bind(cid),
      ]);
      await evento(db, 'cliente_excluido', null, `cliente #${cid} ${c.email}` + (pagos ? ` (${pagos} pagamento(s) mantido(s) no historico)` : ''));
      return ir('/admin', `Cliente ${c.email} excluido.` + (pagos ? ` ${pagos} pagamento(s) ficam no historico de Pedidos.` : ''));
    }
    case 'cli_editar':
      await db.prepare('UPDATE clientes SET nome=?, obs=? WHERE id=?').bind(String(f.get('nome') || ''), String(f.get('obs') || ''), cid).run();
      return ir('/admin/cliente?id=' + cid, 'Salvo.');
    case 'conta_nova': {
      const login = String(f.get('login') || '').trim(), srv = String(f.get('srv') || '').trim();
      if (!/^\d{1,20}$/.test(login) || !srv) return ir('/admin/cliente?id=' + cid, 'ERRO: conta ou servidor invalidos');
      const r = await novaConta(db, cid, login, srv);
      return ir('/admin/cliente?id=' + cid, r);
    }
    case 'conta_off': case 'conta_on':
      await db.prepare('UPDATE contas SET ativa=? WHERE id=? AND cliente_id=?').bind(a === 'conta_on' ? 1 : 0, Number(f.get('aid')), cid).run();
      await evento(db, a, cid, 'conta ' + f.get('aid'));
      return ir('/admin/cliente?id=' + cid, 'Conta atualizada.');
    case 'lic_nova': {
      const prods = produtosDoForm(f);
      if (!prods.length) return ir('/admin/cliente?id=' + cid, 'ERRO: marque pelo menos um produto');
      await db.prepare('INSERT INTO licencas(cliente_id,produtos,expira,so_demo,origem,obs,criado,atualizado) VALUES(?,?,?,?,?,?,?,?)')
        .bind(cid, prods.join(','), t + dias * 86400, f.get('so_demo') ? 1 : 0, 'manual', String(f.get('obs') || ''), t, t).run();
      await evento(db, 'licenca_manual', cid, `${prods.join(',')} por ${dias} dias`);
      return ir('/admin/cliente?id=' + cid, 'Licenca criada.');
    }
    case 'lic_mais': {
      const l = await db.prepare('SELECT expira FROM licencas WHERE id=? AND cliente_id=?').bind(Number(f.get('lid')), cid).first();
      if (!l) break;
      await db.prepare('UPDATE licencas SET expira=?, atualizado=? WHERE id=?').bind(Math.max(l.expira, t) + dias * 86400, t, Number(f.get('lid'))).run();
      await evento(db, 'licenca_estendida', cid, `+${dias} dias`);
      return ir('/admin/cliente?id=' + cid, `Licenca estendida em ${dias} dias.`);
    }
    case 'lic_cancelar': case 'lic_reembolso': case 'lic_reativar': {
      const st = a === 'lic_cancelar' ? 'cancelada' : a === 'lic_reembolso' ? 'reembolsada' : 'ativa';
      await db.prepare('UPDATE licencas SET status=?, atualizado=? WHERE id=? AND cliente_id=?').bind(st, t, Number(f.get('lid')), cid).run();
      await evento(db, 'licenca_' + st, cid, 'licenca ' + f.get('lid'));
      return ir('/admin/cliente?id=' + cid, 'Licenca ' + st + '. Os produtos do cliente param em ate 5 minutos.');
    }
    case 'precos_atlas': {
      await salvarPrecos(db, structuredClone(TABELA_ATLAS));
      await evento(db, 'precos', null, 'tabela carregada da proposta do Atlas v1.0');
      return ir('/admin/precos', 'Proposta do Atlas carregada. Confira e salve se precisar ajustar.');
    }
    case 'precos': {
      const n = (k, max = 100000) => { const v = Number(String(f.get(k) || '0').replace(',', '.')); return isFinite(v) && v >= 0 && v <= max ? Math.round(v * 100) / 100 : 0; };
      const p = await lerPrecos(db);
      for (const c of CODIGOS) p.produtos[c] = { m: n('pm_' + c), a: n('pa_' + c) };
      p.full = { m: n('fm'), a: n('fa') };
      const velhos = p.pacotes;
      p.pacotes = [];
      for (let i = 0; i < 6; i++) {
        const nome = String(f.get('kn_' + i) || '').trim().slice(0, 40), prods = String(f.get('kp_' + i) || '').toUpperCase().split(/[\s,;]+/).filter((x) => CODIGOS.includes(x));
        if (!nome || !prods.length || !(n('km_' + i) > 0 || n('ka_' + i) > 0)) continue;
        // mantém o id do pacote que já estava nessa linha (pedidos antigos apontam para ele)
        const id = (velhos[i] && velhos[i].nome === nome ? velhos[i].id : nome.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)) || 'PAC' + i;
        p.pacotes.push({ id, nome, desc: String(f.get('kd_' + i) || '').trim().slice(0, 60), produtos: [...new Set(prods)], m: n('km_' + i), a: n('ka_' + i) });
      }
      p.fundador = { ativo: f.get('f_ativo') === '1', preco: n('f_preco'), vagas: Math.round(n('f_vagas', 10000)), meses: Math.max(1, Math.round(n('f_meses', 60))) };
      p.teste_dias = Math.max(1, Math.round(n('teste_dias', 60))); p.folga_dias = Math.round(n('folga_dias', 30));
      await salvarPrecos(db, p);
      await evento(db, 'precos', null, 'tabela de precos atualizada' + (p.fundador.ativo ? ' (fundador ATIVO)' : ''));
      return ir('/admin/precos', 'Precos salvos.');
    }
    case 'arq_add': {
      const arq = f.get('arq'), produto = String(f.get('produto') || ''), pasta = String(f.get('pasta') || '');
      if (!arq || typeof arq === 'string' || !arq.size) return ir('/admin/arquivos', 'ERRO: escolha um arquivo');
      if (!(produto === 'SERVICO' || CODIGOS.includes(produto)) || !PASTAS[pasta]) return ir('/admin/arquivos', 'ERRO: produto ou pasta invalidos');
      const nome = String(arq.name || '').replace(/[^\w.\- ]/g, '');
      if (!/\.ex5$/i.test(nome)) return ir('/admin/arquivos', 'ERRO: envie so arquivos .ex5 (nunca o .mq5)');
      if (arq.size > 1900 * 1024) return ir('/admin/arquivos', 'ERRO: arquivo maior que 1,9 MB');
      const caminho = `MQL5/${pasta}/P2 TRADER/${nome}`;
      const dados = new Uint8Array(await arq.arrayBuffer());
      await db.prepare('INSERT INTO arquivos(caminho,produto,versao,tamanho,dados,atualizado) VALUES(?,?,?,?,?,?) ON CONFLICT(caminho) DO UPDATE SET produto=excluded.produto, versao=excluded.versao, tamanho=excluded.tamanho, dados=excluded.dados, atualizado=excluded.atualizado')
        .bind(caminho, produto, String(f.get('versao') || '').trim(), dados.length, dados, t).run();
      await evento(db, 'arquivo_publicado', null, `${caminho} ${f.get('versao') || ''}`);
      return ir('/admin/arquivos', 'Arquivo publicado: ' + caminho);
    }
    case 'arq_rem':
      await db.prepare('DELETE FROM arquivos WHERE caminho=?').bind(String(f.get('caminho') || '')).run();
      await evento(db, 'arquivo_removido', null, String(f.get('caminho') || ''));
      return ir('/admin/arquivos', 'Arquivo removido.');
    case 'ga_modo': {
      const a = await lerAnalytics(db), m = String(f.get('modo'));
      if (!['desligado', 'teste', 'ligado'].includes(m)) return ir('/admin/lancamento');
      a.modo = m;
      if (m === 'ligado') a.desde = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      await salvarAnalytics(db, a);
      await evento(db, 'ga_modo', null, m);
      return ir('/admin/lancamento', 'Google Analytics: ' + m + '.');
    }
    case 'ga_validar': {
      const a = await lerAnalytics(db);
      if (!env.GA_API_SECRET) return ir('/admin/lancamento', 'ERRO: cadastre o segredo GA_API_SECRET na Cloudflare antes.');
      const res = [];
      for (const [nome, corpo] of exemplosServidor()) {
        try { const v = await gaValidar(env, a, corpo); res.push({ nome, http: v.http, mensagens: v.mensagens }); }
        catch (e) { res.push({ nome, http: 0, mensagens: [e.message] }); }
      }
      a.validacao = { quando: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }), res };
      await cfgSet(db, 'analytics', JSON.stringify(a));
      return ir('/admin/lancamento', 'Validacao concluida: ' + res.filter((x) => !x.mensagens.length && x.http === 200).length + ' de ' + res.length + ' validos.');
    }
    case 'ga_id': {
      const a = await lerAnalytics(db), id = String(f.get('id') || '').trim().toUpperCase();
      if (!/^G-[A-Z0-9]{4,20}$/.test(id)) return ir('/admin/lancamento', 'ERRO: ID invalido (formato G-XXXXXXX).');
      a.id = id;
      await salvarAnalytics(db, a);
      return ir('/admin/lancamento', 'ID do GA4 salvo.');
    }
    case 'lanc': {
      const l = await lancamento(db);
      const c = ['vendas', 'recorrente'].includes(f.get('campo')) ? f.get('campo') : 'site';
      l[c] = !l[c];
      await salvarLancamento(db, l);
      await evento(db, 'lancamento', null, `${c} ${l[c] ? 'aberto' : 'fechado'}`);
      return ir('/admin/lancamento', c === 'recorrente' ? `Renovacao automatica ${l[c] ? 'ligada' : 'desligada'}.` : `${c === 'site' ? 'Site' : 'Vendas'} ${l[c] ? 'aberto(as)' : 'fechado(as)'}.`);
    }
    case 'legal': {
      const lg = {};
      for (const [k] of CAMPOS_LEGAIS) lg[k] = String(f.get(k) || '').trim().slice(0, 200);
      await cfgSet(db, 'legal', JSON.stringify(lg));
      await evento(db, 'dados_legais', null, 'atualizados');
      return ir('/admin/lancamento', 'Dados legais salvos.');
    }
    case 'previa': {
      const r = ir('/admin/lancamento', 'Previa ativada neste navegador por 14 dias. Abra https://p2trader.com.br');
      return new Response(null, { status: 303, headers: { Location: r.headers.get('Location'), 'Set-Cookie': await cookiePrevia(db, host) } });
    }
    case 'versoes': {
      const ok = (v) => v === '' || /^\d{1,2}\.\d{2}$/.test(v);
      const st = [];
      for (const c of CODIGOS) {
        const u = String(f.get('u_' + c) || '').trim(), m = String(f.get('m_' + c) || '').trim(), n = String(f.get('n_' + c) || '').trim();
        if (!ok(u) || !ok(m)) return ir('/admin/versoes', `ERRO: versao de ${c} deve ser no formato 1.05`);
        if (!u && !m) { st.push(db.prepare('DELETE FROM versoes WHERE produto=?').bind(c)); continue; }
        st.push(db.prepare('INSERT INTO versoes(produto,ultima,minima,notas,atualizado) VALUES(?,?,?,?,?) ON CONFLICT(produto) DO UPDATE SET ultima=excluded.ultima, minima=excluded.minima, notas=excluded.notas, atualizado=excluded.atualizado').bind(c, u, m, n, t));
      }
      await db.batch(st);
      await evento(db, 'versoes', null, 'versoes atualizadas');
      return ir('/admin/versoes', 'Versoes salvas. Os clientes veem o aviso em ate 5 minutos.');
    }
  }
  return ir('/admin', 'ERRO: acao desconhecida');
}

async function novaConta(db, cid, login, srv) {
  const ja = await db.prepare('SELECT cliente_id FROM contas WHERE login=? AND lower(trim(srv))=lower(trim(?))').bind(login, srv).first();
  if (ja && ja.cliente_id !== cid) return 'ERRO: essa conta MT5 ja esta cadastrada em outro cliente';
  if (ja) return 'Essa conta ja estava cadastrada.';
  await db.prepare('INSERT INTO contas(cliente_id,login,srv,criado) VALUES(?,?,?,?)').bind(cid, login, srv, agora()).run();
  await evento(db, 'conta_cadastrada', cid, `${login} @ ${srv}`);
  return 'Conta cadastrada.';
}

// ---------- roteador do /admin --------------------------------------------
export async function admin(req, env, url) {
  const db = env.DB;
  const ip = req.headers.get('CF-Connecting-IP') || '';
  if (url.pathname === '/admin/login') {
    if (req.method === 'POST') {
      const f = falhas.get(ip) || { n: 0, t: 0 };
      if (f.n >= 5 && agora() - f.t < 900) return pagLogin('Muitas tentativas. Espere 15 minutos.');
      const senha = String((await req.formData()).get('senha') || '');
      if (!env.ADMIN_SENHA || env.ADMIN_SENHA.length < 10) return pagLogin('Configure o segredo ADMIN_SENHA (minimo 10 caracteres) na Cloudflare.');
      if (!igual(senha, env.ADMIN_SENHA)) { falhas.set(ip, { n: f.n + 1, t: agora() }); return pagLogin('Senha incorreta.'); }
      falhas.delete(ip);
      const exp = agora() + 12 * 3600;
      const ck = await assinaSessao(db, exp);
      await evento(db, 'login_admin', null, ip);
      return new Response(null, { status: 303, headers: { Location: '/admin', 'Set-Cookie': `p2adm=${ck}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=43200` } });
    }
    return pagLogin('');
  }
  if (!(await sessaoOk(req, db))) return new Response(null, { status: 303, headers: { Location: '/admin/login' } });
  if (url.pathname === '/admin/sair') return new Response(null, { status: 303, headers: { Location: '/admin/login', 'Set-Cookie': 'p2adm=; Path=/admin; Max-Age=0' } });
  const msg = url.searchParams.get('m') || '';
  if (req.method === 'POST' && url.pathname === '/admin/acao') {
    try { return await acao(db, await req.formData(), url.hostname, env); } catch (e) { return ir('/admin', 'ERRO: ' + e.message); }
  }
  if (url.pathname === '/admin/cliente') return pgCliente(db, Number(url.searchParams.get('id')), msg);
  if (url.pathname === '/admin/versoes') return pgVersoes(db, msg);
  if (url.pathname === '/admin/eventos') return pgEventos(db, msg);
  if (url.pathname === '/admin/pedidos') return pgPedidos(db, msg);
  if (url.pathname === '/admin/precos') return pgPrecos(db, msg);
  if (url.pathname === '/admin/arquivos') return pgArquivos(db, msg);
  if (url.pathname === '/admin/lancamento') return pgLancamento(db, msg);
  if (url.pathname === '/admin/chave') return pgChave(db, msg, req.method === 'POST');
  return pgClientes(db, msg, url.searchParams.get('q'), url.searchParams.get('todos'));
}

function pagLogin(erro) {
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>P2 TRADER - painel</title><style>${CSS}
form{max-width:340px;margin:12vh auto}</style></head><body><form method="post" action="/admin/login" class="card"><h2>Painel P2 TRADER</h2>
${erro ? `<p class="bad">${esc(erro)}</p>` : ''}<input type="password" name="senha" placeholder="Senha" autofocus style="width:100%"><br><br><button style="width:100%">Entrar</button></form></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
