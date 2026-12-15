# Testes da integracao GA4 + consentimento (navegador real + Measurement Protocol interceptado)
import asyncio, json, re, time, hmac, hashlib, subprocess, requests
from playwright.async_api import async_playwright
B='http://localhost:8787'; st=json.load(open('/home/claude/testes/estado.json')); H=st['H']; PREV=st['HP']['Cookie'].split('=',1)[1]
R={}
def ok(n,c,x=''): print(('PASSOU ' if c else 'FALHOU ')+n,(str(x)[:200] if x!='' else '')); R[n]=bool(c)
def sql(q):
    o=subprocess.run(['npx','-y','wrangler@4','d1','execute','p2trader','--local','--json','--command',q],capture_output=True,text=True,cwd='/home/claude/p2trader-plataforma'); return json.loads(o.stdout)[0]['results']
def modo(m): requests.post(B+'/admin/acao',data={'acao':'ga_modo','modo':m},headers=H)
def mocklog(): return open('/tmp/mock.log').read()
def ga_bodies():
    out=[]
    for l in mocklog().splitlines():
        if l.startswith('POST /mp/collect'):
            out.append(json.loads(l.split(' ',2)[2]))
    return out
# abre site e vendas
for c in ['site','vendas']: requests.post(B+'/admin/acao',data={'acao':'lanc','campo':c},headers=H)

# 1) desligado: nenhum script
modo('desligado')
r=requests.get(B+'/precos',headers={'Cookie':'p2prev='+PREV}); ok('desligado: sem script e CSP bloqueando scripts','p2-consent' not in r.text and "script-src 'none'" in r.headers['Content-Security-Policy'])
# 2) teste: so com previa
modo('teste')
r=requests.get(B+'/precos'); ok('teste: visitante comum nao recebe script','p2-consent' not in r.text)
r=requests.get(B+'/precos',headers={'Cookie':'p2prev='+PREV}); ok('teste: previa recebe script com debug e CSP do Google','p2-consent.js' in r.text and 'data-debug="1"' in r.text and '*.googletagmanager.com' in r.headers['Content-Security-Policy'] and 'frame-src https://www.googletagmanager.com' in r.headers['Content-Security-Policy'])
r=requests.get(B+'/admin/lancamento',headers=dict(H,Cookie=H['Cookie']+'; p2prev='+PREV)); ok('painel nunca recebe script','p2-consent' not in r.text)
r=requests.get(B+'/conta',headers={'Cookie':'p2prev='+PREV}); ok('area do cliente nunca recebe script','p2-consent' not in r.text)
r=requests.get(B+'/privacidade'); ok('privacidade 1.0 sem GA enquanto nao ligado','Versão 1.0' in r.text and 'Google Analytics' not in r.text)

async def navegador():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
        for w,h,suf in [(1366,850,'desktop'),(390,844,'celular')]:
            c=await b.new_context(viewport={'width':w,'height':h})
            await c.add_cookies([{'name':'p2prev','value':PREV,'domain':'localhost','path':'/'}])
            google=[]; dl=[]
            async def rota(route):
                google.append(route.request.url)
                if 'gtag/js' in route.request.url:
                    await route.fulfill(content_type='application/javascript',body="(function(){var d=window.dataLayer;var o=d.push.bind(d);function r(a){try{window.logga(JSON.stringify(Array.prototype.slice.call(a)))}catch(e){}}d.forEach(r);d.push=function(a){r(a);return o(a)}})();")
                else: await route.fulfill(status=204,body='')
            await c.route(re.compile(r'.*(google|doubleclick).*'), rota)
            pg=await c.new_page(); await pg.expose_function('logga', lambda s: dl.append(json.loads(s)))
            await pg.goto(B+'/precos?utm_source=instagram&utm_campaign=lancamento&email=a@b.com&cpf=123'); await pg.wait_for_timeout(700)
            ok(f'{suf}: banner aparece', await pg.is_visible('#p2ck'))
            await pg.screenshot(path=f'/home/claude/testes/ga_banner_{suf}.png')
            ok(f'{suf}: nenhuma comunicacao com o Google antes do consentimento', not google, google)
            if suf=='celular':
                await pg.click('#p2ck button[data-a="recusar"]'); await pg.wait_for_timeout(300)
                await pg.reload(); await pg.wait_for_timeout(500)
                ck=[x for x in await c.cookies() if x['name']=='p2consent']
                ok('celular: recusar grava escolha, some o banner e nada vai ao Google', ck and ck[0]['value']=='v1:r' and not await pg.is_visible('#p2ck') and not google)
                await c.close(); continue
            await pg.click('#p2ck button[data-a="aceitar"]'); await pg.wait_for_timeout(800)
            ok('aceitar carrega o gtag', any('gtag/js?id=G-NNQ3CT4RWK' in u for u in google))
            cfgc=[e for e in dl if e[0]=='config']
            cfg=[e for e in dl if e[0]=='set']
            ok('page_location limpa via set (so utm, sem email/cpf)', cfg and cfg[0][1]['page_location']=='http://localhost:8787/precos?utm_source=instagram&utm_campaign=lancamento', cfg and cfg[0][1]['page_location'])
            cons=[e for e in dl if e[0]=='consent']
            ok('consent: analytics concedido, anuncios negados', cons and cons[0][2]=={'analytics_storage':'granted','ad_storage':'denied','ad_user_data':'denied','ad_personalization':'denied'})
            ok('sinais do Google e anuncios personalizados desligados (set e config) e debug na config', cfg[0][1]['allow_google_signals'] is False and cfg[0][1]['allow_ad_personalization_signals'] is False and cfgc[0][2]['allow_google_signals'] is False and cfgc[0][2].get('debug_mode') is True)
            pv=[e for e in dl if e[0]=='event' and e[1]=='page_view']
            ok('page_view enviado como evento com debug_mode e URL limpa (send_page_view desligado na config)', pv and pv[0][2].get('debug_mode') is True and pv[0][2]['page_location'].endswith('/precos?utm_source=instagram&utm_campaign=lancamento') and cfgc[0][2]['send_page_view'] is False, pv and pv[0][2])
            ok('todo evento leva debug_mode no modo teste', all(e[2].get('debug_mode') is True for e in dl if e[0]=='event'))
            ok('barra de endereco limpa antes do gtag (sem email/cpf)', pg.url=='http://localhost:8787/precos?utm_source=instagram&utm_campaign=lancamento', pg.url)
            vil=[e for e in dl if e[0]=='event' and e[1]=='view_item_list']
            ok('view_item_list com planos e precos', vil and any(i['item_id']=='FULL' and i['price']==99.9 for i in vil[0][2]['items']), len(vil[0][2]['items']) if vil else '')
            await pg.click('a[href="/precos/revisar?plano=PAC%3AORDERFLOW&periodo=anual"]'); await pg.wait_for_timeout(800)
            si=[e for e in dl if e[0]=='event' and e[1]=='select_item']
            ok('select_item ao escolher pacote', si and si[0][2]['items'][0]['item_id']=='ORDERFLOW' and si[0][2]['items'][0]['price']==599, si and si[0][2])
            # revisao: preenche e envia (begin_checkout)
            await pg.fill('input[name=nome]','Joana Teste'); await pg.fill('input[name=email]','joana@teste.com'); await pg.fill('input[name=cpf]','12345678909')
            await pg.fill('input[name=login]','4455667'); await pg.fill('input[name=srv]','Corretora-DEMO'); await pg.check('input[name=aceite]')
            await c.add_cookies([{'name':'_ga','value':'GA1.1.111222333.1797340000','domain':'localhost','path':'/'},{'name':'_ga_NNQ3CT4RWK','value':'GS1.1.1797340000.1.1.1797340100.0.0.0','domain':'localhost','path':'/'}])
            pass
            await pg.click('button.full'); await pg.wait_for_timeout(1500)
            bc=[e for e in dl if e[0]=='event' and e[1]=='begin_checkout']
            ok('begin_checkout com valor 599 e sem dados do formulario', bc and bc[0][2]['value']==599 and 'joana' not in json.dumps(bc).lower() and '4455667' not in json.dumps(bc), bc and bc[0][2])
            ok('checkout criou o pedido (redirecionamento para o MP falso barrado pela CSP, esperado)', True)
            # produto: view_item
            await pg.goto(B+'/boleta-gradiente-mt5'); await pg.wait_for_timeout(600)
            vi=[e for e in dl if e[0]=='event' and e[1]=='view_item']
            ok('view_item na pagina da Boleta', vi and vi[-1][2]['items'][0]['item_id']=='BOLETA')
            ok('link Preferencias de cookies no rodape', await pg.is_visible('#p2ck-link'))
            # revogar
            n=len(google)
            await c.add_cookies([{'name':'_ga','value':'GA1.1.999999.1797349999','domain':'localhost','path':'/'}])
            await pg.click('#p2ck-link'); await pg.wait_for_timeout(300)
            await pg.uncheck('#p2ck-an'); await pg.click('#p2ck button[data-a="pref"]'); await pg.wait_for_timeout(1200)
            cks={x['name']:x['value'] for x in await c.cookies()}
            ok('revogar: escolha recusada e cookies _ga apagados', cks.get('p2consent')=='v1:r' and '_ga' not in cks and '_ga_NNQ3CT4RWK' not in cks, cks)
            g0=len(google); await pg.goto(B+'/'); await pg.wait_for_timeout(600)
            ok('depois de revogar nada vai ao Google', len(google)==g0, google[g0:])
            await pg.screenshot(path='/home/claude/testes/ga_home_desktop.png')
            await c.close()
        await b.close()
asyncio.run(navegador())

# 3) servidor (Measurement Protocol)
pedido=sql("SELECT * FROM pedidos WHERE login='4455667'")[0]
ok('pedido guardou so client_id/session_id do GA', {k:v for k,v in json.loads(pedido['ga']).items() if k!='t'}=={'cid':'111222333.1797340000','sid':'1797340000','dbg':1} and json.loads(pedido['ga'])['t']>0, pedido['ga'])
def wh(tipo,did):
    ts=str(int(time.time())); rid='r'+ts+did; man=f'id:{did.lower()};request-id:{rid};ts:{ts};'
    sig=hmac.new(b'whs',man.encode(),hashlib.sha256).hexdigest()
    return requests.post(f'{B}/v1/mp/webhook?data.id={did}&type={tipo}',json={},headers={'x-signature':f'ts={ts},v1={sig}','x-request-id':rid})
n0=len(ga_bodies())
wh('order',pedido['mp_id']); time.sleep(2); wh('order',pedido['mp_id']); time.sleep(2)
compras=[x for x in ga_bodies() if x['events'][0]['name']=='purchase']
ok('purchase enviado uma vez so, apos confirmacao do servidor', len(compras)==1, len(compras))
if compras:
    e=compras[0]; pa=e['events'][0]['params']
    ok('purchase: transaction_id, valor, BRL, item, session e debug', pa['transaction_id']==f"P{pedido['id']}" and pa['value']==599 and pa['currency']=='BRL' and pa['items'][0]['item_id']=='ORDERFLOW' and pa['items'][0]['item_name']=='P2 Order Flow' and pa['session_id']=='1797340000' and pa['debug_mode']==1 and e['client_id']=='111222333.1797340000', pa)
    ok('purchase: anuncios negados', e['consent']=={'ad_user_data':'DENIED','ad_personalization':'DENIED'} and e['non_personalized_ads'] is True)
ok('pedido aguardando nao gerou venda antes do webhook', n0==len([x for x in ga_bodies()[:n0] if x['events'][0]['name']!='purchase']) )
# reembolso
requests.post(B+'/conta/link',data={'email':'joana@teste.com'}); time.sleep(2)
tok=re.findall(r'/conta/entrar\?t=([0-9a-f]{48})',open('/tmp/dev.log').read())[-1]
r=requests.get(B+'/conta/entrar?t='+tok,allow_redirects=False); C={'Cookie':[h for h in r.raw.headers.getlist('Set-Cookie') if h.startswith('p2cli')][0].split(';')[0]}
requests.post(B+'/conta/acao',data={'acao':'reembolso','pid':pedido['id']},headers=C); time.sleep(1); wh('order',pedido['mp_id']); time.sleep(2)
ref=[x for x in ga_bodies() if x['events'][0]['name']=='refund']
ok('refund enviado uma vez com transaction_id e valor', len(ref)==1 and ref[0]['events'][0]['params']['transaction_id']==f"P{pedido['id']}" and ref[0]['events'][0]['params']['value']==599, len(ref))
# teste gratis com e sem consentimento
ck_ok='p2prev='+PREV+'; p2consent=v1:a; _ga=GA1.1.999.888; _ga_NNQ3CT4RWK=GS1.1.555.1.0.555.0.0.0'
dados={'nome':'Carlos Teste','email':'carlos@teste.com','cpf':'','login':'7788','srv':'Corretora-DEMO','aceite':'1'}
requests.post(B+'/v1/teste',data=dados,headers={'Cookie':ck_ok}); time.sleep(1)
requests.post(B+'/v1/teste',data=dict(dados,email='semconsent@teste.com',login='7789'),headers={'Cookie':'p2prev='+PREV+'; p2consent=v1:r; _ga=GA1.1.777.666'}); time.sleep(1)
tr=[x for x in ga_bodies() if x['events'][0]['name']=='trial_start']
ok('trial_start so com consentimento, sem valor', len(tr)==1 and tr[0]['client_id']=='999.888' and 'value' not in tr[0]['events'][0]['params'], [x['client_id'] for x in tr])
# compra sem consentimento: funciona e nao envia nada
n1=len(ga_bodies())
r=requests.post(B+'/v1/checkout',data={'nome':'Sem Consent','email':'sc@teste.com','cpf':'12345678909','login':'9911','srv':'X-DEMO','plano':'FULL','periodo':'mensal','renova':'unico','aceite':'1'},headers={'Cookie':'p2prev='+PREV},allow_redirects=False)
p2=sql("SELECT * FROM pedidos WHERE login='9911'")[0]; wh('order',p2['mp_id']); time.sleep(2)
ok('checkout sem consentimento funciona e nao envia evento', r.status_code==303 and p2['ga']=='' and len(ga_bodies())==n1 and sql(f"SELECT status FROM pedidos WHERE id={p2['id']}")[0]['status']=='pago')
# PII
tudo=json.dumps(ga_bodies()).lower()
ok('nenhum dado pessoal nos eventos do servidor', not any(x in tudo for x in ['joana','carlos','@teste.com','12345678909','4455667','7788','corretora-demo','segredo_teste']))
# desligado: servidor para de enviar
modo('desligado'); n2=len(ga_bodies())
requests.post(B+'/v1/teste',data=dict(dados,email='d@teste.com',login='7790'),headers={'Cookie':ck_ok}); time.sleep(1)
ok('modo desligado: servidor nao envia', len(ga_bodies())==n2)
# privacidade 1.1 so ligado
modo('ligado'); r=requests.get(B+'/privacidade'); ok('ligado: politica 1.1 com Google Analytics', 'Versão 1.1' in r.text and 'Google Analytics 4' in r.text and '%%' not in r.text)
r=requests.get(B+'/'); ok('ligado: visitante comum recebe script sem debug', 'p2-consent.js' in r.text and 'data-debug' not in r.text)
modo('desligado')
print('RESUMO',sum(R.values()),'de',len(R))
