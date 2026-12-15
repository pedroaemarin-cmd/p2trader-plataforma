# Volta do Mercado Pago para a área do cliente (rodar depois do t1.py)
import requests, re, json, hmac, hashlib, time, subprocess
B='http://localhost:8787'; st=json.load(open('/home/claude/testes/estado.json')); HP=st['HP']; R={}
def ok(n,c,x=''): print(('PASSOU ' if c else 'FALHOU ')+n,(str(x)[:200] if x!='' else '')); R[n]=bool(c)
def sql(q):
    o=subprocess.run(['npx','-y','wrangler@4','d1','execute','p2trader','--local','--json','--command',q],capture_output=True,text=True,cwd='/home/claude/p2trader-plataforma'); return json.loads(o.stdout)[0]['results']
def wh(did):
    ts=str(int(time.time())); rid='req'+ts; man=f'id:{did.lower()};request-id:{rid};ts:{ts};'
    sig=hmac.new(b'whs',man.encode(),hashlib.sha256).hexdigest()
    return requests.post(f'{B}/v1/mp/webhook?data.id={did}&type=order',json={'type':'order','data':{'id':did}},headers={'x-signature':f'ts={ts},v1={sig}','x-request-id':rid})
def compra(email,login):
    d={'nome':'Comprador Retorno','email':email,'cpf':'12345678909','login':login,'srv':'X-DEMO','aceite':'1','renova':'unico','periodo':'mensal','plano':'AVULSOS','p':['BOLETA']}
    r=requests.post(B+'/v1/checkout',data=d,headers=HP,allow_redirects=False); time.sleep(0.5)
    corpo=[l for l in open('/tmp/mock.log') if l.startswith('POST /v1/orders ')][-1]
    j=json.loads(corpo.split(' ',2)[2]); ped=sql(f"SELECT id,mp_id FROM pedidos WHERE login='{login}' ORDER BY id DESC LIMIT 1")[0]
    return r,j,ped
r,j,ped=compra('novo.retorno@teste.com','8801')
on=j.get('config',{}).get('online',{})
ok('order enviada com success_url/pending_url na área do cliente e auto_return approved', on.get('auto_return')=='approved' and on.get('success_url','').startswith('https://p2trader.com.br/conta/retorno?t=') and on.get('pending_url')==on.get('success_url'), on)
tok=on['success_url'].split('t=')[1]; ret=f'{B}/conta/retorno?t={tok}'
r=requests.get(ret,allow_redirects=False)
ok('antes da confirmação: página de espera que se atualiza sozinha', r.status_code==200 and 'Confirmando o pagamento' in r.text and r.headers.get('Refresh')=='5' and 'p2cli' not in r.headers.get('Set-Cookie',''))
wh(ped['mp_id']); time.sleep(2)
r=requests.get(ret,allow_redirects=False)
ok('depois do pagamento: entra direto na área do cliente', r.status_code==303 and r.headers['Location'].startswith('/conta?m=Pagamento') and 'p2cli=' in r.headers.get('Set-Cookie',''), r.headers)
ck=r.headers['Set-Cookie'].split(';')[0]
r2=requests.get(B+r.headers['Location'],headers={'Cookie':ck})
ok('área mostra a confirmação e a licença', 'confirmado' in r2.text and 'Boleta' in r2.text)
r=requests.get(ret,allow_redirects=False)
ok('link de uso único: segunda vez não cria sessão', 'p2cli=' not in r.headers.get('Set-Cookie','') and 'e-mail' in r.text)
# cliente que já existia (ex.: alguém usando o e-mail de outra pessoa) não entra direto
r,j,ped=compra('maria@teste.com','8802')
tok=j['config']['online']['success_url'].split('t=')[1]; wh(ped['mp_id']); time.sleep(2)
n0=len(sql("SELECT * FROM emails WHERE assunto LIKE '%acesso%'") if sql("SELECT name FROM sqlite_master WHERE name='emails'") else [])
r=requests.get(f'{B}/conta/retorno?t={tok}',allow_redirects=False)
ok('cliente já existente: não entra direto, recebe link por e-mail', r.status_code==200 and 'p2cli=' not in r.headers.get('Set-Cookie','') and 'link de acesso' in r.text)
ok('link de login criado para o cliente existente', len(sql("SELECT l.* FROM logins l JOIN clientes c ON c.id=l.cliente_id WHERE c.email='maria@teste.com'"))>=1)
r=requests.get(B+'/conta/retorno?t='+'0'*48,allow_redirects=False)
ok('token inválido: só a tela de login', r.status_code==200 and 'p2cli=' not in r.headers.get('Set-Cookie',''))
print('RESUMO',sum(R.values()),'de',len(R))
