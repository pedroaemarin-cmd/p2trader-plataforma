# Testes dos 4 pontos do Atlas: revogacao no servidor, sanitizacao de valores, politica, validacao oficial
import asyncio, json, re, time, hmac, hashlib, subprocess, requests
from playwright.async_api import async_playwright
B='http://localhost:8787'; M='http://127.0.0.1:9999'; st=json.load(open('/home/claude/testes/estado.json')); H=st['H']; PREV=st['HP']['Cookie'].split('=',1)[1]
R={}
def ok(n,c,x=''): print(('PASSOU ' if c else 'FALHOU ')+n,(str(x)[:220] if x!='' else '')); R[n]=bool(c)
def sql(q):
    o=subprocess.run(['npx','-y','wrangler@4','d1','execute','p2trader','--local','--json','--command',q],capture_output=True,text=True,cwd='/home/claude/p2trader-plataforma'); return json.loads(o.stdout)[0]['results']
def modo(m): requests.post(B+'/admin/acao',data={'acao':'ga_modo','modo':m},headers=H)
def bodies(kind='/mp/collect'):
    out=[]
    for l in open('/tmp/mock.log').read().splitlines():
        if l.startswith('POST '+kind): out.append(json.loads(l.split(' ',2)[2]))
    return out
def nomes(): return [b['events'][0]['name'] for b in bodies()]
def wh(tipo,did):
    ts=str(int(time.time())); rid='r'+ts+did; man=f'id:{did.lower()};request-id:{rid};ts:{ts};'
    sig=hmac.new(b'whs',man.encode(),hashlib.sha256).hexdigest()
    return requests.post(f'{B}/v1/mp/webhook?data.id={did}&type={tipo}',json={},headers={'x-signature':f'ts={ts},v1={sig}','x-request-id':rid})
def checkout(login, cid, extra=None, cookies=None):
    ck=cookies or f'p2prev={PREV}; p2consent=v1:a; _ga=GA1.1.{cid}; _ga_NNQ3CT4RWK=GS1.1.1797340000.1.0.1797340000.0.0.0'
    d={'nome':'Cliente Teste','email':f'c{login}@teste.com','cpf':'12345678909','login':login,'srv':'X-DEMO','plano':'FULL','periodo':'mensal','renova':'unico','aceite':'1'}
    if extra: d.update(extra)
    requests.post(B+'/v1/checkout',data=d,headers={'Cookie':ck},allow_redirects=False)
    return sql(f"SELECT * FROM pedidos WHERE login='{login}' ORDER BY id DESC LIMIT 1")[0]
for c in ['site','vendas']: requests.post(B+'/admin/acao',data={'acao':'lanc','campo':c},headers=H)
modo('teste')

# ---------- 1. revogacao ----------
p1=checkout('5001','111.222')
ok('pedido guardou consentimento com data', json.loads(p1['ga']).get('t',0)>0, p1['ga'])
r=requests.post(B+'/v1/consentimento',headers={'Cookie':f'_ga=GA1.1.111.222; p2consent=v1:r'}); ok('endpoint de revogacao responde 204', r.status_code==204)
ok('revogacao apaga o vinculo do pedido em aberto', sql(f"SELECT ga FROM pedidos WHERE id={p1['id']}")[0]['ga']=='')
n0=nomes().count('purchase'); wh('order',p1['mp_id']); time.sleep(2)
ok('pagamento apos revogacao NAO gera purchase', nomes().count('purchase')==n0 and sql(f"SELECT status FROM pedidos WHERE id={p1['id']}")[0]['status']=='pago')
# reembolso apos revogacao (pedido pago COM consentimento; depois revoga; depois reembolsa)
def logar(email):
    requests.post(B+'/conta/link',data={'email':email}); time.sleep(2)
    tok=re.findall(r'/conta/entrar\?t=([0-9a-f]{48})',open('/tmp/dev.log').read())[-1]
    r=requests.get(B+'/conta/entrar?t='+tok,allow_redirects=False)
    return {'Cookie':[h for h in r.raw.headers.getlist('Set-Cookie') if h.startswith('p2cli')][0].split(';')[0]}
p2=checkout('5002','333.444'); wh('order',p2['mp_id']); time.sleep(2)
ok('com consentimento: purchase enviado', nomes().count('purchase')==n0+1)
requests.post(B+'/v1/consentimento',headers={'Cookie':'_ga=GA1.1.333.444'})
n1=nomes().count('refund')
requests.post(B+'/conta/acao',data={'acao':'reembolso','pid':p2['id']},headers=logar('c5002@teste.com')); time.sleep(2)
ok('reembolso apos revogacao NAO gera refund', nomes().count('refund')==n1 and sql(f"SELECT status FROM pedidos WHERE id={p2['id']}")[0]['status']=='refunded')
# controle: reembolso sem revogacao gera refund
p3=checkout('5003','555.666'); wh('order',p3['mp_id']); time.sleep(2)
requests.post(B+'/conta/acao',data={'acao':'reembolso','pid':p3['id']},headers=logar('c5003@teste.com')); time.sleep(2)
ok('controle: reembolso sem revogacao gera refund', nomes().count('refund')==n1+1)
# renovacao apos revogacao (assinatura no cartao ligada so para o teste)
ren_antes='LIGADO' in re.search(r'Cartao com renovacao automatica.*?</td><td>(.*?)</td>', requests.get(B+'/admin/lancamento',headers=H).text, re.S).group(1)
if not ren_antes: requests.post(B+'/admin/acao',data={'acao':'lanc','campo':'recorrente'},headers=H)
p4=checkout('5004','777.888',{'renova':'auto'})
wh('payment','PAY'+p4['mp_id']); time.sleep(2)
np=nomes().count('purchase'); nr=nomes().count('subscription_renewal')
requests.post(B+'/v1/consentimento',headers={'Cookie':'_ga=GA1.1.777.888'})
requests.get(f"{M}/__addpay/PAYREN1?ref=P{p4['id']}&amt=99.9"); wh('payment','PAYREN1'); time.sleep(2)
lic=sql(f"SELECT expira FROM licencas WHERE ref='pedido:{p4['id']}'")[0]['expira']
ok('renovacao apos revogacao: licenca renovada, sem purchase/renewal no GA', nomes().count('purchase')==np and nomes().count('subscription_renewal')==nr and lic-time.time()>55*86400, (np,nr))
# renovacao com consentimento valido (controle) gera purchase + renewal, uma vez cada
p5=checkout('5005','999.000',{'renova':'auto'}); wh('payment','PAY'+p5['mp_id']); time.sleep(2)
np=nomes().count('purchase'); nr=nomes().count('subscription_renewal')
requests.get(f"{M}/__addpay/PAYREN2?ref=P{p5['id']}&amt=99.9"); wh('payment','PAYREN2'); time.sleep(2); wh('payment','PAYREN2'); time.sleep(2)
ren=[b for b in bodies() if b['events'][0]['name']=='purchase' and b['events'][0]['params']['transaction_id']==f"P{p5['id']}-PAYREN2"]
ok('controle: renovacao gera 1 purchase (P<id>-<pag>) + 1 subscription_renewal, mesmo com webhook repetido', nomes().count('purchase')==np+1 and nomes().count('subscription_renewal')==nr+1 and len(ren)==1)
if not ren_antes: requests.post(B+'/admin/acao',data={'acao':'lanc','campo':'recorrente'},headers=H)
# consentimento vencido (mais de 180 dias)
p6=checkout('5006','121.212'); ga=json.loads(p6['ga']); ga['t']-=181*86400
sql(f"UPDATE pedidos SET ga='{json.dumps(ga)}' WHERE id={p6['id']}")
np=nomes().count('purchase'); wh('order',p6['mp_id']); time.sleep(2)
ok('consentimento vencido (181 dias): nao envia', nomes().count('purchase')==np and any('vencido' in e['detalhe'] for e in sql("SELECT detalhe FROM eventos WHERE tipo='ga_bloqueado'")))
# limpeza automatica
p7=checkout('5007','131.313'); ga=json.loads(p7['ga']); ga['t']-=181*86400; sql(f"UPDATE pedidos SET ga='{json.dumps(ga)}' WHERE id={p7['id']}")
requests.get(B+'/__scheduled?cron=7+11+*+*+*'); time.sleep(3)
ok('rotina apaga identificadores do GA com mais de 180 dias', sql(f"SELECT ga FROM pedidos WHERE id={p7['id']}")[0]['ga']=='')

# ---------- 2. sanitizacao no navegador ----------
async def nav():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
        c=await b.new_context(); await c.add_cookies([{'name':'p2prev','value':PREV,'domain':'localhost','path':'/'},{'name':'p2consent','value':'v1:a','domain':'localhost','path':'/'}])
        dl=[]; chamadas=[]
        async def rota(route):
            if 'gtag/js' in route.request.url:
                await route.fulfill(content_type='application/javascript',body="(function(){var d=window.dataLayer;var o=d.push.bind(d);function r(a){try{window.logga(JSON.stringify(Array.prototype.slice.call(a)))}catch(e){}}d.forEach(r);d.push=function(a){r(a);return o(a)}})();")
            else: await route.fulfill(status=204,body='')
        await c.route(re.compile(r'.*google.*'), rota)
        pg=await c.new_page(); await pg.expose_function('logga', lambda s: dl.append(json.loads(s)))
        pg.on('request', lambda rq: chamadas.append(rq.url) if '/v1/consentimento' in rq.url else None)
        await pg.goto(B+'/precos?utm_source=joao%40gmail.com&utm_medium=social&utm_campaign=lancamento_dez&utm_term=12345678909&utm_content=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9&utm_id=cpf_123', referer='https://outro-site.com/perfil/joao@gmail.com?token=abc'); await pg.wait_for_timeout(800)
        cfg=[e for e in dl if e[0]=='config'][0][2]
        ok('UTM: valores com e-mail/CPF/token/palavra sensivel descartados, os bons mantidos', cfg['page_location']=='http://localhost:8787/precos?utm_medium=social&utm_campaign=lancamento_dez', cfg['page_location'])
        ok('referencia externa: so o dominio', cfg['page_referrer']=='https://outro-site.com/', cfg['page_referrer'])
        ok('titulo da pagina limpo enviado', cfg['page_title']=='Planos e preços MT5 | P2 Trader Center', cfg['page_title'])
        tudo=json.dumps(dl)
        ok('nenhum e-mail/CPF/token em nada que foi ao gtag', not any(x in tudo for x in ['joao','12345678909','eyJhbGci','cpf_123','token=abc']))
        # referencia interna
        await pg.goto(B+'/boleta-gradiente-mt5?utm_source=whatsapp'); await pg.wait_for_timeout(300)
        await pg.click('a[href="/precos"]'); await pg.wait_for_timeout(700)
        cfgs=[e for e in dl if e[0]=='config']
        ok('referencia interna: caminho limpo do proprio site', cfgs[-1][2]['page_referrer'] in ('http://localhost:8787/boleta-gradiente-mt5?utm_source=whatsapp','http://localhost:8787/boleta-gradiente-mt5'), cfgs[-1][2]['page_referrer'])
        # revogacao pelo banner avisa o servidor
        await c.add_cookies([{'name':'_ga','value':'GA1.1.424242.1797340000','domain':'localhost','path':'/'}])
        p8=checkout('5008','424242.1797340000')
        await pg.click('#p2ck-link'); await pg.wait_for_timeout(300); await pg.uncheck('#p2ck-an'); await pg.click('#p2ck button[data-a="pref"]'); await pg.wait_for_timeout(1500)
        ok('revogar no banner chama /v1/consentimento com o _ga antes de apagar', len(chamadas)>=1 and sql(f"SELECT ga FROM pedidos WHERE id={p8['id']}")[0]['ga']=='' and len(sql("SELECT cid FROM ga_revogados WHERE cid='424242.1797340000'"))==1)
        await b.close()
asyncio.run(nav())

# ---------- 3. politica ----------
modo('ligado'); r=requests.get(B+'/privacidade')
ok('politica: 14 meses para dados nao agregados e agregados podem ficar mais', 'não agregados' in r.text and 'agregados, que não identificam pessoas, podem continuar' in r.text)
ok('politica: retencao no nosso banco (6 meses / revogacao)', 'apagado automaticamente em até 6 meses' in r.text and 'revoga o consentimento' in r.text)
modo('teste')

# ---------- 4. validacao oficial ----------
ev=[e['detalhe'] for e in sql("SELECT detalhe FROM eventos WHERE tipo='ga_validado'")]
ok('modo teste: cada evento passa pelo debug/mp/collect antes do envio', len(bodies('/debug/mp/collect'))>=len(bodies()) and len(ev)==len(bodies()), (len(bodies('/debug/mp/collect')),len(bodies())))
requests.get(M+'/__invalido/on'); n=len(bodies())
p9=checkout('5009','515.151'); wh('order',p9['mp_id']); time.sleep(2)
inv=sql("SELECT detalhe FROM eventos WHERE tipo='ga_invalido'")
ok('evento reprovado na validacao NAO e enviado e fica registrado', len(bodies())==n and inv and 'VALUE_INVALID' in inv[-1]['detalhe'], inv and inv[-1]['detalhe'])
requests.get(M+'/__invalido/off')
r=requests.post(B+'/admin/acao',data={'acao':'ga_validar'},headers=H,allow_redirects=False)
ok('botao do painel valida os 5 eventos do servidor', '5 de 5' in requests.utils.unquote(r.headers.get('Location','')), requests.utils.unquote(r.headers.get('Location','')))
pg=requests.get(B+'/admin/lancamento',headers=H).text
ok('painel mostra o resultado da validacao', 'Ultima validacao no Google' in pg and pg.count('>valido<')==5)
ok('envio registrado como "enviado; confirmar no DebugView", nao como confirmado', any('confirmar no DebugView' in e['detalhe'] for e in sql("SELECT detalhe FROM eventos WHERE tipo='ga_enviado'")))
modo('desligado')
print('RESUMO',sum(R.values()),'de',len(R))
