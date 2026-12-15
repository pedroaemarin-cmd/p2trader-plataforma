/* P2 Trader Center - consentimento de cookies + Google Analytics 4 (Consent Mode básico).
   O gtag.js só é carregado DEPOIS do "Aceitar". Sem consentimento, nenhuma comunicação com o Google.
   Nunca envia dados pessoais: URLs são limpas (só caminho + parâmetros utm_*), formulários não são lidos. */
(function () {
  'use strict';
  var me = document.currentScript;
  var GA = me && me.getAttribute('data-ga');
  var DEBUG = me && me.getAttribute('data-debug') === '1';
  if (!GA || !/^G-[A-Z0-9]+$/.test(GA)) return;
  var CK = 'p2consent', VER = 'v1', DIAS = 180;

  function lerConsent() {
    var m = document.cookie.match(/(?:^|;\s*)p2consent=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : '';
  }
  function gravarConsent(aceito) {
    var dom = location.hostname.endsWith('p2trader.com.br') ? '; Domain=p2trader.com.br' : '';
    document.cookie = CK + '=' + VER + ':' + (aceito ? 'a' : 'r') + '; Path=/; Max-Age=' + DIAS * 86400 + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '') + dom;
  }
  function apagarCookiesGA() {
    var nomes = document.cookie.split(';').map(function (c) { return c.split('=')[0].trim(); }).filter(function (n) { return n === '_ga' || n.indexOf('_ga_') === 0; });
    var host = location.hostname, doms = ['', host, '.' + host, 'p2trader.com.br', '.p2trader.com.br'];
    nomes.forEach(function (n) { doms.forEach(function (d) { document.cookie = n + '=; Path=/; Max-Age=0' + (d ? '; Domain=' + d : ''); }); });
  }

  // ---------- URL sem dados pessoais: só caminho + utm_* com valores seguros ------------------
  // Valor suspeito (e-mail, sequência longa de números como CPF/CNPJ/telefone/conta, token, palavras sensíveis) é descartado.
  function valorSeguro(v) {
    if (!v) return '';
    var t = String(v);
    try { t = decodeURIComponent(t); } catch (e) {}
    if (t.length > 100) return '';
    if (/@|%40/.test(t)) return '';                                  // e-mail
    if (/\d[\d.\-\/\s]{6,}\d/.test(t)) return '';                    // 8+ dígitos (CPF, CNPJ, telefone, conta)
    if (/[A-Za-z0-9_\-]{24,}/.test(t)) return '';                     // token/hash longo
    if (/(cpf|cnpj|e-?mail|senha|password|token|login|conta|telefone|whats)/i.test(t)) return '';
    if (!/^[\p{L}\p{N}\s\-.+:|()&_]+$/u.test(t)) return '';                       // só caracteres comuns de campanha
    return t;
  }
  function limparURL(u) {
    try {
      var x = new URL(u, location.href), q = new URLSearchParams();
      x.searchParams.forEach(function (v, k) { if (/^utm_(source|medium|campaign|term|content|id)$/.test(k)) { var s = valorSeguro(v); if (s) q.set(k, s); } });
      var s = q.toString();
      return x.origin + x.pathname + (s ? '?' + s : '');
    } catch (e) { return location.origin + location.pathname; }
  }
  function limparBarra() {
    try {
      var x = new URL(location.href), q = new URLSearchParams(), mudou = false;
      x.searchParams.forEach(function (v, k) {
        var manter = /^utm_(source|medium|campaign|term|content|id)$/.test(k) ? valorSeguro(v) : /^(plano|periodo|p)$/.test(k) && /^[A-Za-z0-9:_+\-]{1,40}$/.test(v) ? v : '';
        if (manter) q.append(k, manter); else mudou = true;
      });
      if (mudou && history.replaceState) { var s = q.toString(); history.replaceState(history.state, '', x.pathname + (s ? '?' + s : '') + x.hash); }
    } catch (e) {}
  }
  // referência: do próprio site, caminho limpo; de outro site, só o domínio (o caminho de terceiros pode ter dados pessoais)
  function limparReferrer() {
    if (!document.referrer) return '';
    try {
      var r = new URL(document.referrer);
      return r.origin === location.origin ? limparURL(document.referrer) : r.origin + '/';
    } catch (e) { return ''; }
  }
  function tituloSeguro() {
    var t = document.title || '';
    return valorSeguro(t.replace(/[|·–—]/g, '-')) ? t : 'P2 Trader Center';
  }
  // segunda camada: qualquer texto enviado nos eventos passa pela mesma checagem
  function limparItens(itens) {
    return (itens || []).map(function (i) {
      var o = {};
      Object.keys(i).forEach(function (k) { var v = i[k]; o[k] = typeof v === 'string' ? (valorSeguro(v) || '-') : v; });
      return o;
    });
  }

  // ---------- GA4 ---------------------------------------------------------------------------
  var iniciado = false;
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  function iniciarGA() {
    if (iniciado) return;
    iniciado = true;
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    gtag('js', new Date());
    // Verificado em produção: nesta propriedade os parâmetros do gtag('config') são ignorados (debug_mode, page_location,
    // send_page_view). Por isso a URL limpa e as travas de anúncios vão por gtag('set'), que vale para TODOS os envios,
    // inclusive o page_view automático; e o debug_mode vai em cada evento (é o que o DebugView reconhece).
    // A tag do Google também dispara um page_view automático lendo o endereço da barra (ignora config e set).
    // Por isso o endereço é limpo ANTES de carregar o gtag: ficam só utm_* seguros e os parâmetros que a página usa.
    limparBarra();
    var pagina = { page_location: limparURL(location.href), page_referrer: limparReferrer(), page_title: tituloSeguro() };
    gtag('set', { page_location: pagina.page_location, page_referrer: pagina.page_referrer, page_title: pagina.page_title, allow_google_signals: false, allow_ad_personalization_signals: false });
    var cfg = { send_page_view: !DEBUG, allow_google_signals: false, allow_ad_personalization_signals: false };
    if (DEBUG) cfg.debug_mode = true;
    gtag('config', GA, cfg);
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA);
    document.head.appendChild(s);
    // modo teste: page_view próprio com debug_mode para aparecer no DebugView (pode somar ao automático: só tráfego de teste)
    if (DEBUG) ev('page_view', pagina);
    eventosDaPagina();
  }
  function ev(nome, params) { if (!iniciado) return; params = params || {}; if (params.items) params.items = limparItens(params.items); if (DEBUG) params.debug_mode = true; gtag('event', nome, params); }

  var PRODUTOS = {
    '/boleta-gradiente-mt5': ['BOLETA', 'P2 Boleta Gradiente'], '/super-dom-mt5': ['SUPERDOM', 'P2 Super DOM'], '/guardiao-mt5': ['GUARDIAO', 'P2 Guardião'],
    '/footprint-mt5': ['FLUXO', 'P2 Fluxo (com Saldo de Agressão)'], '/mapa-de-liquidez-mt5': ['LIQUIDEZ', 'P2 Mapa de Liquidez'],
    '/absorcao-iceberg-mt5': ['ABSORCAO', 'P2 Absorção e Iceberg'], '/mapa-de-regioes-mt5': ['REGIOES', 'P2 Mapa de Regiões'],
    '/raio-x-do-dia-mt5': ['RAIOX', 'P2 Raio-X do Dia'], '/termometro-ibovespa-mt5': ['TERMOMETRO', 'P2 Termômetro'],
    '/analista-comportamental-mt5': ['ANALISTA', 'P2 Analista Comportamental']
  };
  function listaPrecos() {
    var el = document.getElementById('p2-ga-lista');
    if (!el) return [];
    try { return JSON.parse(el.getAttribute('data-itens') || '[]'); } catch (e) { return []; }
  }
  function eventosDaPagina() {
    var p = location.pathname.replace(/\/$/, '') || '/';
    if (PRODUTOS[p]) ev('view_item', { currency: 'BRL', items: [{ item_id: PRODUTOS[p][0], item_name: PRODUTOS[p][1], item_category: 'ferramenta' }] });
    var lista = listaPrecos();
    if (lista.length) ev('view_item_list', { item_list_id: 'planos', item_list_name: 'Planos e preços', items: lista.slice(0, 200) });
    // select_item: botões de plano que levam à revisão
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href*="/precos/revisar"]');
      if (!a) return;
      try {
        var u = new URL(a.href), pl = u.searchParams.get('plano') || '', per = u.searchParams.get('periodo') || 'mensal';
        var id = pl === 'FULL' ? 'FULL' : pl === 'FUNDADOR' ? 'FUNDADOR' : pl.replace('PAC:', '');
        var it = lista.filter(function (i) { return i.item_id === id && i.item_variant === per; })[0] || { item_id: id, item_variant: per };
        ev('select_item', { item_list_id: 'planos', item_list_name: 'Planos e preços', items: [it] });
      } catch (x) {}
    }, true);
    // begin_checkout: envio do formulário da revisão (os campos do formulário nunca são lidos)
    var f = document.getElementById('p2-checkout');
    if (f) f.addEventListener('submit', function () {
      try { var d = JSON.parse(f.getAttribute('data-ga') || '{}'); ev('begin_checkout', { currency: 'BRL', value: d.value, items: d.items, transport_type: 'beacon' }); } catch (x) {}
    });
  }

  // ---------- banner e preferências (visual P2) ---------------------------------------------
  var CSS = '#p2ck{position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:760px;margin:auto;background:linear-gradient(145deg,#191c24,#14171e);border:1px solid #292d37;border-top:3px solid #F5B800;border-radius:13px;padding:18px 20px;color:#f5f6f8;font:14px/1.5 Inter,system-ui,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.55)}' +
    '#p2ck h3{margin:0 0 6px;font:800 15px Montserrat,Inter,sans-serif;color:#F5B800;letter-spacing:.02em}#p2ck p{margin:0 0 12px;color:#aeb5c2}#p2ck a{color:#F5B800}' +
    '#p2ck .bts{display:flex;flex-wrap:wrap;gap:10px}#p2ck button{border:1px solid #3b404d;background:transparent;color:#f5f6f8;border-radius:9px;padding:10px 16px;font:700 14px Inter,sans-serif;cursor:pointer;min-height:42px}' +
    '#p2ck button.ok{background:#F5B800;border-color:#F5B800;color:#14120b}#p2ck button:hover{border-color:#F5B800}#p2ck .op{display:none;margin:4px 0 14px;border-top:1px solid #292d37;padding-top:12px}' +
    '#p2ck.pref .op{display:block}#p2ck label{display:flex;gap:10px;align-items:flex-start;margin:8px 0;color:#f5f6f8}#p2ck label small{display:block;color:#aeb5c2;font-size:12.5px}#p2ck input{width:18px;height:18px;accent-color:#F5B800;margin-top:2px;flex:none}';
  function banner(abrirPref) {
    var velho = document.getElementById('p2ck');
    if (velho) velho.remove();
    if (!document.getElementById('p2ck-css')) { var st = document.createElement('style'); st.id = 'p2ck-css'; st.textContent = CSS; document.head.appendChild(st); }
    var atual = lerConsent().indexOf(VER + ':a') === 0;
    var d = document.createElement('div');
    d.id = 'p2ck';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-label', 'Preferências de cookies');
    d.innerHTML = '<h3>Cookies e privacidade</h3><p>Usamos cookies essenciais para o site funcionar. Com a sua permissão, usamos também cookies analíticos (Google Analytics) para entender como o site é usado. Não usamos cookies de publicidade. Saiba mais na <a href="/privacidade">política de privacidade</a>.</p>' +
      '<div class="op"><label><input type="checkbox" checked disabled><span>Essenciais<small>Login, segurança e compra. Sempre ativos.</small></span></label>' +
      '<label><input type="checkbox" id="p2ck-an"' + (atual ? ' checked' : '') + '><span>Analíticos<small>Google Analytics 4: páginas visitadas e etapas da contratação, sem dados pessoais.</small></span></label>' +
      '<label><input type="checkbox" disabled><span>Publicidade<small>Não utilizamos.</small></span></label></div>' +
      '<div class="bts"><button type="button" class="ok" data-a="aceitar">Aceitar analíticos</button><button type="button" data-a="recusar">Recusar</button><button type="button" data-a="pref">Preferências</button></div>';
    document.body.appendChild(d);
    if (abrirPref) abrirPreferencias(d);
    d.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var a = b.getAttribute('data-a');
      if (a === 'aceitar') decidir(true);
      else if (a === 'recusar') decidir(false);
      else if (a === 'pref') {
        if (d.classList.contains('pref')) decidir(document.getElementById('p2ck-an').checked);
        else abrirPreferencias(d);
      }
    });
  }
  function abrirPreferencias(d) {
    d.classList.add('pref');
    var b = d.querySelector('button[data-a="pref"]');
    b.textContent = 'Salvar preferências';
  }
  // ---------- revogação no servidor, com nova tentativa se falhar -------------------------
  // O servidor precisa saber da revogação para não usar o consentimento antigo guardado nos pedidos.
  // Se o aviso falhar (sem internet, erro do servidor), o identificador fica num cookie próprio (p2rev, 200 dias)
  // e o aviso é repetido em toda página do site até o servidor confirmar (HTTP 204).
  function cidAtual() {
    var m = document.cookie.match(/(?:^|;\s*)_ga=GA\d\.\d\.(\d+\.\d+)/);
    return m ? m[1] : '';
  }
  function lerPendente() {
    var m = document.cookie.match(/(?:^|;\s*)p2rev=([0-9.]+)/);
    return m ? m[1] : '';
  }
  function gravarPendente(cid) {
    var dom = location.hostname.endsWith('p2trader.com.br') ? '; Domain=p2trader.com.br' : '';
    document.cookie = 'p2rev=' + (cid || '') + '; Path=/; Max-Age=' + (cid ? 200 * 86400 : 0) + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '') + dom;
  }
  function enviarRevogacao(cid) {
    try {
      return fetch('/v1/consentimento', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: cid }) })
        .then(function (r) { return r.status === 204; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function avisarServidor() {
    var cid = cidAtual() || lerPendente();
    if (!cid) return Promise.resolve();
    gravarPendente(cid);   // guarda ANTES de tentar: se a página fechar no meio, a próxima visita repete
    return enviarRevogacao(cid).then(function (ok) { if (ok) gravarPendente(''); });
  }
  function repetirPendente() {
    var cid = lerPendente();
    if (cid) enviarRevogacao(cid).then(function (ok) { if (ok) gravarPendente(''); });
  }
  function decidir(aceito) {
    var antes = lerConsent().indexOf(VER + ':a') === 0;
    gravarConsent(aceito);
    var d = document.getElementById('p2ck');
    if (d) d.remove();
    if (aceito) iniciarGA();
    else if (antes || iniciado) {
      // revogação: para de coletar, avisa o servidor, apaga os cookies do GA e recarrega sem o script
      gtag('consent', 'update', { analytics_storage: 'denied' });
      avisarServidor().then(function () { apagarCookiesGA(); location.reload(); });
    } else avisarServidor().then(apagarCookiesGA);
  }

  function linkRodape() {
    var nav = document.querySelector('.footerlinks');
    if (!nav || document.getElementById('p2ck-link')) return;
    var a = document.createElement('a');
    a.href = '#cookies';
    a.id = 'p2ck-link';
    a.textContent = 'Preferências de cookies';
    a.addEventListener('click', function (e) { e.preventDefault(); banner(true); });
    nav.appendChild(a);
  }

  function inicio() {
    linkRodape();
    repetirPendente();
    var c = lerConsent();
    if (c.indexOf(VER + ':a') === 0) iniciarGA();
    else if (c.indexOf(VER + ':r') !== 0) banner(false);
    if (location.hash === '#cookies') banner(true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicio); else inicio();
})();
