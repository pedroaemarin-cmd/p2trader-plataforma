# Revogacao com falha de comunicacao: 1a tentativa falha (500 / rede), a proxima visita repete e o servidor desvincula o pedido
import asyncio, json, re, time, subprocess, requests
from playwright.async_api import async_playwright
B='http://localhost:8787'; st=json.load(open('/home/claude/testes/estado.json')); H=st['H']; PREV=st['HP']['Cookie'].split('=',1)[1]
R={}
def ok(n,c,x=''): print(('PASSOU ' if c else 'FALHOU ')+n,(str(x)[:200] if x!='' else '')); R[n]=bool(c)
def sql(q):
    o=subprocess.run(['npx','-y','wrangler@4','d1','execute','p2trader','--local','--json','--command',q],capture_output=True,text=True,cwd='/home/claude/p2trader-plataforma'); return json.loads(o.stdout)[0]['results']
for c in ['site','vendas']: requests.post(B+'/admin/acao',data={'acao':'lanc','campo':c},headers=H)
requests.post(B+'/admin/acao',data={'acao':'ga_modo','modo':'teste'},headers=H)
def pedido(login,cid):
    requests.post(B+'/v1/checkout',data={'nome':'Cliente Teste','email':f'r{login}@teste.com','cpf':'12345678909','login':login,'srv':'X-DEMO','plano':'FULL','periodo':'mensal','renova':'unico','aceite':'1'},
      headers={'Cookie':f'p2prev={PREV}; p2consent=v1:a; _ga=GA1.1.{cid}'},allow_redirects=False)
    return sql(f"SELECT id,ga FROM pedidos WHERE login='{login}'")[0]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
        for caso,falha in [('erro 500 do servidor','500'),('sem conexao','abort')]:
            cid=('8080.%d' % (1 if falha=='500' else 2)); login='60%d' % (1 if falha=='500' else 2)
            pd=pedido(login,cid); assert pd['ga']
            c=await b.new_context()
            await c.add_cookies([{'name':n,'value':v,'domain':'localhost','path':'/'} for n,v in [('p2prev',PREV),('p2consent','v1:a'),('_ga','GA1.1.'+cid)]])
            await c.route(re.compile(r'.*google.*'), lambda r: r.fulfill(status=204,body=''))
            tent=[]
            async def falhar(route):
                tent.append(1)
                if falha=='500': await route.fulfill(status=500,body='erro')
                else: await route.abort('internetdisconnected')
            await c.route('**/v1/consentimento', falhar)
            pg=await c.new_page(); await pg.goto(B+'/precos'); await pg.wait_for_timeout(500)
            await pg.click('#p2ck-link'); await pg.wait_for_timeout(200); await pg.uncheck('#p2ck-an'); await pg.click('#p2ck button[data-a="pref"]'); await pg.wait_for_timeout(1500)
            cks={x['name']:x['value'] for x in await c.cookies()}
            ok(f'{caso}: tentativa falhou, _ga apagado e revogacao pendente guardada (p2rev)', tent and '_ga' not in cks and cks.get('p2rev')==cid and cks.get('p2consent')=='v1:r', cks)
            ok(f'{caso}: servidor ainda nao sabia (pedido segue vinculado)', sql(f"SELECT ga FROM pedidos WHERE id={pd['id']}")[0]['ga']!='')
            await c.unroute('**/v1/consentimento')
            await pg.goto(B+'/boleta-gradiente-mt5'); await pg.wait_for_timeout(1500)
            cks={x['name']:x['value'] for x in await c.cookies()}
            ok(f'{caso}: proxima pagina repete o aviso, servidor desvincula e o p2rev some', sql(f"SELECT ga FROM pedidos WHERE id={pd['id']}")[0]['ga']=='' and 'p2rev' not in cks and len(sql(f"SELECT cid FROM ga_revogados WHERE cid='{cid}'"))==1, cks)
            await c.close()
        # cliente fechou a aba antes de responder: o servidor aceita o cookie p2rev em qualquer aviso
        pd=pedido('603','8080.3')
        r=requests.post(B+'/v1/consentimento',headers={'Cookie':'p2rev=8080.3','Content-Type':'application/json'},data='{}')
        ok('servidor aceita revogacao pendente pelo cookie p2rev', r.status_code==204 and sql(f"SELECT ga FROM pedidos WHERE id={pd['id']}")[0]['ga']=='')
        r=requests.post(B+'/v1/consentimento',headers={'Content-Type':'application/json'},data=json.dumps({'cid':"1'; DROP TABLE pedidos;--"}))
        ok('identificador invalido no corpo e ignorado', r.status_code==204 and len(sql('SELECT id FROM pedidos'))>0)
        await b.close()
asyncio.run(main())
print('RESUMO',sum(R.values()),'de',len(R))
