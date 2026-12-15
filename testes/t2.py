import requests, re, json, time
exec(open('/home/claude/testes/t1.py').read().split("# fechado")[0])
st=json.load(open('/home/claude/testes/estado.json')); HP=st['HP']
def wh(tipo,did):
    import hmac,hashlib
    ts=str(int(time.time())); rid='req'+ts+did; man=f'id:{did.lower()};request-id:{rid};ts:{ts};'
    sig=hmac.new(b'whs',man.encode(),hashlib.sha256).hexdigest()
    return requests.post(f'{B}/v1/mp/webhook?data.id={did}&type={tipo}',json={},headers={'x-signature':f'ts={ts},v1={sig}','x-request-id':rid})
subs=sql("SELECT * FROM pedidos WHERE modo='assinatura' ORDER BY id")
for p in subs: wh('payment','PAY'+p['mp_id'])
time.sleep(3)
pac=[p for p in subs if p['plano']=='PAC:ORDERFLOW'][0]
l=sql(f"SELECT * FROM licencas WHERE ref='pedido:{pac['id']}'"); ok('assinatura anual paga: 365 dias + tolerancia, 3 produtos',l and abs(l[0]['expira']-time.time()-368*86400)<300 and l[0]['produtos']=='FLUXO,LIQUIDEZ,ABSORCAO',l)
# 2a compra da Maria (avulso Raio-X mensal)
cli={'nome':'Maria Teste','email':'maria@teste.com','cpf':'12345678909','login':'5551234','srv':'ClearInvestimentos-DEMO'}
r=requests.post(B+'/v1/checkout',data=dict(cli,plano='AVULSOS',p='RAIOX',periodo='mensal',renova='unico',aceite='1'),headers=HP,allow_redirects=False)
p2=sql('SELECT * FROM pedidos ORDER BY id DESC LIMIT 1')[0]; ok('Raio-X mensal 14,90',p2['valor']==14.9)
wh('order',p2['mp_id']); time.sleep(3)
# login na area do cliente
requests.post(B+'/conta/link',data={'email':'maria@teste.com'}); time.sleep(2)
tok=re.findall(r'/conta/entrar\?t=([0-9a-f]{48})',open('/tmp/dev.log').read())[-1]
r=requests.get(B+'/conta/entrar?t='+tok,allow_redirects=False); C={'Cookie':ck(r,'p2cli')}
r=requests.get(B+'/conta',headers=C); t=r.text
ok('area do cliente: reembolso disponivel nas 2 compras',t.count('Pedir reembolso')==2)
ok('area do cliente mostra pagamento unico anual','pagamento único, 12 meses' in t)
r=requests.post(B+'/conta/acao',data={'acao':'reembolso','pid':p2['id']},headers=C,allow_redirects=False)
l=sql(f"SELECT status FROM licencas WHERE ref='pedido:{p2['id']}'")[0]; l1=sql("SELECT status FROM licencas WHERE ref='pedido:1'")[0]
ok('reembolso da 2a compra encerra so ela',l['status']=='reembolsada' and l1['status']=='ativa')
ok('reembolso chamou o Mercado Pago',f"/v1/orders/{p2['mp_id']}/refund" in open('/tmp/mock.log').read())
sql(f"UPDATE pedidos SET pago_em=pago_em-8*86400 WHERE id=1")
r=requests.post(B+'/conta/acao',data={'acao':'reembolso','pid':1},headers=C,allow_redirects=False)
ok('reembolso depois de 7 dias recusado','7%20dias' in r.headers.get('Location','') or '7 dias' in requests.utils.unquote(r.headers.get('Location','')))
# fundador: vagas
fund=[p for p in subs if p['fundador']==1]
v=requests.get(B+'/admin/precos',headers=st['H']).text; ok('admin: 2 vagas ocupadas','<b>2</b> de 2' in v)
sql(f"UPDATE pedidos SET status='refunded' WHERE id={fund[1]['id']}")
r=requests.get(B+'/precos',headers=HP); ok('reembolso libera vaga de fundador','1 de 2 vagas' in r.text)
# rotina
sql(f"UPDATE licencas SET expira={int(time.time())+23*86400} WHERE ref='pedido:{pac['id']}'")
sql(f"UPDATE pedidos SET pago_em={int(time.time())-340*86400} WHERE id={fund[0]['id']}")
requests.get(B+'/__scheduled?cron=7+11+*+*+*'); time.sleep(4)
ev=[e['detalhe'] for e in sql("SELECT detalhe FROM eventos WHERE tipo IN ('email','email_nao_enviado','fundador_aviso')")]
ok('aviso de renovacao anual 30 dias antes',any('renova em 30 dias' in e for e in ev))
ok('aviso de fim da condicao de fundador',any('Cliente Fundador termina' in e for e in ev))
requests.get(B+'/__scheduled?cron=7+11+*+*+*'); time.sleep(3)
ok('nao repete avisos',sum('renova em 30 dias' in e['detalhe'] for e in sql("SELECT detalhe FROM eventos"))==1)
sql(f"UPDATE pedidos SET pago_em={int(time.time())-362*86400}, avisos='f30@{int(time.time())-31*86400},' WHERE id={fund[0]['id']}")
requests.get(B+'/__scheduled?cron=7+11+*+*+*'); time.sleep(3)
pf=sql(f"SELECT valor,avisos FROM pedidos WHERE id={fund[0]['id']}")[0]
ok('apos 12 meses: assinatura passa para 99,90',pf['valor']==99.9 and 'fput' in pf['avisos'] and '"transaction_amount":99.9' in open('/tmp/mock.log').read(),pf)
# seguranca
r=requests.get(B+'/precos',headers=HP); ok('cabecalhos de seguranca',"script-src 'none'" in r.headers.get('Content-Security-Policy','') and r.headers.get('X-Frame-Options')=='DENY')
r=requests.get(B+'/precos/revisar?plano=FULL&periodo=mensal'); ok('revisao sem previa com site fechado mostra "em breve" (sem formulario de compra)','quase' in r.text and 'p2-checkout' not in r.text)
r=requests.get(B+'/conta/baixar'); ok('download sem login pede login','Receber link' in r.text)
print('RESUMO',sum(R.values()),'de',len(R))
