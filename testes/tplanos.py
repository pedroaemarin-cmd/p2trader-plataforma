# Criterios de aceite do Atlas (auditoria 15/12, item 2): sugestao de plano mais barato na revisao de avulsos
import requests, json, re, html, subprocess
B='http://localhost:8787'; st=json.load(open('/home/claude/testes/estado.json')); HP=st['HP']; R={}
def ok(n,c,x=''): print(('PASSOU ' if c else 'FALHOU ')+n,(str(x)[:160] if x!='' else '')); R[n]=bool(c)
def sql(q):
    o=subprocess.run(['npx','-y','wrangler@4','d1','execute','p2trader','--local','--json','--command',q],capture_output=True,text=True,cwd='/home/claude/p2trader-plataforma'); return json.loads(o.stdout)[0]['results']
def rev(prods, per):
    return requests.get(B+'/precos/revisar?plano=AVULSOS&'+'&'.join('p='+x for x in prods)+'&periodo='+per, headers=HP).text
def sug(t):
    m=re.search(r'<div class="msg" id="sugestao-plano">(.*?)</div></div>', t, re.S)
    return html.unescape(re.sub(r'<[^>]+>','',m.group(1))) if m else None
casos=[(['BOLETA','SUPERDOM'],'PAC:EXECUTION','P2 Execution',{'mensal':('59,90','9,90'),'anual':('599,00','99,00')}),
       (['FLUXO','LIQUIDEZ','ABSORCAO'],'PAC:ORDERFLOW','P2 Order Flow',{'mensal':('59,90','24,80'),'anual':('599,00','248,00')}),
       (['REGIOES','RAIOX','TERMOMETRO'],'PAC:ANALYSIS','P2 Market Analysis',{'mensal':('39,90','9,80'),'anual':('399,00','98,00')}),
       (['GUARDIAO','ANALISTA'],'PAC:RISK','P2 Risk & Performance',{'mensal':('34,90','9,90'),'anual':('349,00','99,00')})]
for prods,plano,nome,v in casos:
    for per in ['mensal','anual']:
        t=rev(prods,per); s=sug(t); un='mês' if per=='mensal' else 'ano'
        link=f'/precos/revisar?plano={requests.utils.quote(plano,safe='')}&periodo={per}'
        ok(f'{nome} {per}: sugere, preço e economia', s and nome in s and f'R$ {v[per][0]} por {un}' in s and f'economiza R$ {v[per][1]} por {un}' in s and link in t and 'Manter avulsos' in s, s)
        t2=requests.get(B+f'/precos/revisar?plano={requests.utils.quote(plano)}&periodo={per}',headers=HP).text
        ok(f'{nome} {per}: após a troca o resumo mostra R$ {v[per][0]}', f'R$ {v[per][0]}' in t2 and 'id="sugestao-plano"' not in t2)
t=rev(['FLUXO','ABSORCAO'],'mensal'); ok('Fluxo + Absorção (R$ 59,80) não sugere Order Flow (R$ 59,90)', sug(t) is None and 'R$ 59,80' in t)
t=rev(['FLUXO','LIQUIDEZ'],'mensal'); ok('Fluxo + Liquidez (R$ 54,80) sem sugestão', sug(t) is None)
todos=['BOLETA','SUPERDOM','FLUXO','ABSORCAO','GUARDIAO','LIQUIDEZ','REGIOES','ANALISTA','RAIOX','TERMOMETRO']
s=sug(rev(todos,'mensal')); ok('10 avulsos (R$ 249) sugerem Full R$ 99,90, economia R$ 149,10', s and 'P2 Trader Center Full' in s and 'R$ 99,90 por mês' in s and 'R$ 149,10' in s, s)
s=sug(rev(todos[:9],'mensal')); ok('9 avulsos: Full com a ferramenta a mais informada', s and 'Inclui também: P2 Termômetro.' in s, s)
s=sug(rev(['BOLETA'],'mensal')); ok('1 avulso (Boleta R$ 39,90): sem sugestão', s is None)
# continuar como avulso: pedido, valor e licença batem com a escolha original
cli={'nome':'Cliente Planos','email':'planos@teste.com','cpf':'12345678909','login':'7700','srv':'X-DEMO','aceite':'1','renova':'unico','periodo':'mensal'}
d=dict(cli,plano='AVULSOS'); d['p']=['BOLETA','SUPERDOM']
r=requests.post(B+'/v1/checkout',data=d,headers=HP,allow_redirects=False)
pd=sql("SELECT plano,produtos,valor FROM pedidos WHERE login='7700' ORDER BY id DESC LIMIT 1")[0]
ok('manter avulsos: pedido AVULSOS Boleta+Super DOM a R$ 69,80', r.status_code==303 and pd=={'plano':'AVULSOS','produtos':'BOLETA,SUPERDOM','valor':69.8}, pd)
ac=sql("SELECT resumo FROM aceites ORDER BY id DESC LIMIT 1")[0]['resumo']; ok('condições aceitas mostram R$ 69,80 por mês', 'R$ 69,80 por mês' in ac)
r=requests.post(B+'/v1/checkout',data=dict(cli,login='7701',plano='PAC:EXECUTION'),headers=HP,allow_redirects=False)
pd=sql("SELECT plano,produtos,valor FROM pedidos WHERE login='7701' ORDER BY id DESC LIMIT 1")[0]
ok('após trocar: pedido Execution a R$ 59,90 com as duas ferramentas', pd=={'plano':'PAC:EXECUTION','produtos':'BOLETA,SUPERDOM','valor':59.9}, pd)
print('RESUMO',sum(R.values()),'de',len(R))
