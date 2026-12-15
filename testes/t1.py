import requests, re, json, hmac, hashlib, time, subprocess, sys
B='http://localhost:8787'; S=requests.Session()
def ck(r,name):
    for h in r.raw.headers.getlist('Set-Cookie'):
        if h.startswith(name+'='): return h.split(';')[0]
R={}
def ok(nome,cond,extra=''):
    print(('PASSOU ' if cond else 'FALHOU ')+nome+(' '+str(extra) if extra else '')); R[nome]=cond
def sql(q):
    out=subprocess.run(['npx','-y','wrangler@4','d1','execute','p2trader','--local','--json','--command',q],capture_output=True,text=True,cwd='/home/claude/p2trader-plataforma')
    return json.loads(out.stdout)[0]['results']
# fechado
r=requests.get(B+'/precos'); ok('site fechado mostra em breve','quase' in r.text)
r=requests.post(B+'/v1/checkout',data={'plano':'FULL'}); ok('checkout bloqueado com vendas fechadas','ainda não foi aberta' in r.text)
# admin
r=requests.post(B+'/admin/login',data={'senha':'teste123456'},allow_redirects=False); A=ck(r,'p2adm'); H={'Cookie':A}
r=requests.post(B+'/admin/acao',data={'acao':'precos_atlas'},headers=H,allow_redirects=False); ok('carregar proposta Atlas','precos' in r.headers.get('Location',''))
r=requests.get(B+'/admin/precos',headers=H); ok('admin mostra 39,90 da Boleta','value="39.9"' in r.text)
# ativa fundador com 2 vagas p/ teste
form={'acao':'precos'}
for m in re.finditer(r'<input name="([^"]+)" value="([^"]*)"',r.text): form[m.group(1)]=__import__('html').unescape(m.group(2))
form['f_ativo']='1'; form['f_vagas']='2'
requests.post(B+'/admin/acao',data=form,headers=H,allow_redirects=False)
r=requests.post(B+'/admin/acao',data={'acao':'previa'},headers=H,allow_redirects=False); P=ck(r,'p2prev') 
if not P:
    r=requests.get(B+'/admin/lancamento',headers=H); acs=re.findall(r'name="acao" value="([^"]+)"',r.text); print('acoes lancamento',acs)
    for a in acs:
        if 'prev' in a:
            r=requests.post(B+'/admin/acao',data={'acao':a},headers=H,allow_redirects=False); P=ck(r,'p2prev')
ok('cookie de previa',bool(P)); HP={'Cookie':P}
requests.post(B+'/admin/acao',data={'acao':'lanc','campo':'recorrente'},headers=H)  # renovacao no cartao ligada so no teste (padrao: desligada)
r=requests.get(B+'/precos',headers=HP); t=r.text
open('/home/claude/testes/precos.html','w').write(t)
ok('precos: Full 99,90 e economia anual','R$ 99,90' in t and 'economia de R$ 199,80' in t)
ok('precos: 4 pacotes',all(x in t for x in ['P2 Execution','P2 Order Flow','P2 Market Analysis','P2 Risk &amp; Performance']))
ok('precos: fundador 2 de 2 vagas','2 de 2 vagas' in t)
ok('precos: sem Painel de Ajuste','Ajuste' not in t)
ok('precos: teste 15 dias','15 dias' in t)
# revisar
r=requests.get(B+'/precos/revisar?plano=FULL&periodo=anual',headers=HP); ok('revisar Full anual = 999,00','R$ 999,00' in r.text and 'Li e aceito' in r.text)
r=requests.get(B+'/precos/revisar?plano=AVULSOS&periodo=mensal&p=FLUXO&p=RAIOX',headers=HP); ok('revisar avulsos Fluxo+RaioX = 44,80','R$ 44,80' in r.text)
r=requests.get(B+'/precos/revisar?plano=AVULSOS&periodo=mensal&'+'&'.join('p='+c for c in ['BOLETA','SUPERDOM','FLUXO','ABSORCAO','GUARDIAO','LIQUIDEZ','REGIOES','ANALISTA','RAIOX']),headers=HP)
ok('sugere Full quando avulsos passam do Full','id="sugestao-plano"' in r.text and 'Escolher P2 Trader Center Full' in r.text)
r=requests.get(B+'/precos/revisar?plano=PAC:XYZ&periodo=mensal',headers=HP); ok('pacote inexistente recusado','pacote não encontrado' in r.text)
r=requests.get(B+'/precos/revisar?plano=FUNDADOR&periodo=anual',headers=HP); ok('fundador anual recusado','só mensal' in r.text)
cli={'nome':'Maria Teste','email':'maria@teste.com','cpf':'12345678909','login':'5551234','srv':'ClearInvestimentos-DEMO'}
d=dict(cli,plano='FULL',periodo='anual',renova='unico')
r=requests.post(B+'/v1/checkout',data=d,headers=HP,allow_redirects=False); ok('sem aceite: recusa','marque que leu' in r.text)
d['aceite']='1'; d['valor']='1.00'
r=requests.post(B+'/v1/checkout',data=d,headers=dict(HP,**{'CF-Connecting-IP':'200.1.2.3'}),allow_redirects=False); ok('com aceite: vai ao Mercado Pago',r.status_code==303 and 'mp.test' in r.headers.get('Location',''),r.headers.get('Location'))
ped=sql('SELECT * FROM pedidos ORDER BY id DESC LIMIT 1')[0]; ok('valor do servidor 999 (ignora valor enviado)',ped['valor']==999 and ped['meses']==12 and ped['plano']=='FULL',ped)
ac=sql('SELECT * FROM aceites ORDER BY id DESC LIMIT 1')[0]; ok('aceite registrado v1.0 com IP e condicoes',ac['termos']=='1.0' and ac['ip']=='200.1.2.3' and 'R$ 999,00 por ano' in ac['resumo'])
def wh(tipo,did):
    ts=str(int(time.time())); rid='req'+ts; man=f'id:{did.lower()};request-id:{rid};ts:{ts};'
    sig=hmac.new(b'whs',man.encode(),hashlib.sha256).hexdigest()
    return requests.post(f'{B}/v1/mp/webhook?data.id={did}&type={tipo}',json={'type':tipo,'data':{'id':did}},headers={'x-signature':f'ts={ts},v1={sig}','x-request-id':rid})
r=wh('order',ped['mp_id']); time.sleep(2); r=wh('order',ped['mp_id']); time.sleep(2)
lic=sql(f"SELECT * FROM licencas WHERE ref='pedido:{ped['id']}'"); ok('pagamento libera licenca uma vez (aviso duplicado ignorado)',len(lic)==1 and abs(lic[0]['expira']-time.time()-368*86400)<300 and lic[0]['produtos'].count(',')==9,lic)
r=requests.post(f'{B}/v1/mp/webhook?data.id=x&type=order',json={},headers={'x-signature':'ts=1,v1=00'}); ok('webhook com assinatura falsa recusado',r.status_code==401)
# assinatura mensal pacote
d2=dict(cli,email='joao@teste.com',login='5559999',plano='PAC:ORDERFLOW',periodo='anual',renova='auto',aceite='1')
r=requests.post(B+'/v1/checkout',data=d2,headers=HP,allow_redirects=False); ok('pacote anual com renovacao: preapproval',r.status_code==303)
log=open('/tmp/mock.log').read(); ok('preapproval a cada 12 meses de R$ 599','"frequency":12' in log and '"transaction_amount":599' in log)
# fundador
fs=[]
for i in range(3):
    d3=dict(cli,email=f'f{i}@teste.com',login=f'770{i}',plano='FUNDADOR',periodo='mensal',renova='unico',aceite='1')
    fs.append(requests.post(B+'/v1/checkout',data=d3,headers=HP,allow_redirects=False))
ok('fundador: 2 vagas aceitas, 3a recusada',fs[0].status_code==303 and fs[1].status_code==303 and 'esgotadas' in fs[2].text)
pf=sql('SELECT modo,valor,fundador FROM pedidos WHERE fundador=1'); ok('fundador forca cartao com renovacao a 69,90',all(p['modo']=='assinatura' and p['valor']==69.9 for p in pf),pf)
r=requests.get(B+'/precos',headers=HP); ok('pagina mostra vagas esgotadas (reservas)','Vagas esgotadas' in r.text)
# teste gratis
t1=dict(cli,email='teste@teste.com',login='8881')
r=requests.post(B+'/v1/teste',data=t1,headers=HP); ok('teste sem aceite recusado','marque que leu' in r.text)
t1['aceite']='1'; r=requests.post(B+'/v1/teste',data=t1,headers=HP); ok('teste liberado','15 dias' in r.text)
lt=sql("SELECT l.* FROM licencas l JOIN clientes c ON c.id=l.cliente_id WHERE c.email='teste@teste.com'")[0]
ok('teste: so demo, 15 dias, 10 produtos',lt['so_demo']==1 and abs(lt['expira']-time.time()-15*86400)<300 and lt['produtos'].count(',')==9)
r=requests.post(B+'/v1/teste',data=dict(t1,email='outro@teste.com'),headers=HP); ok('segundo teste na mesma conta recusado','já foi usado' in r.text)
json.dump({'ped':ped,'HP':HP,'H':H},open('/home/claude/testes/estado.json','w'))
print('RESUMO',sum(R.values()),'de',len(R))
