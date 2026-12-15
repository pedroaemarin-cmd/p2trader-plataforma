import requests,json,re
B='http://localhost:8787'; st=json.load(open('estado.json')); H=st['H']; R={}
def ok(n,c,x=''): print(('PASSOU ' if c else 'FALHOU ')+n,x); R[n]=c
for c in ['site','vendas']: requests.post(B+'/admin/acao',data={'acao':'lanc','campo':c},headers=H)
r=requests.get(B+'/precos'); t=r.text
ok('precos sem noindex (meta e cabecalho)','name="robots"' not in t and 'X-Robots-Tag' not in r.headers)
ok('precos titulo/descricao/canonical','<title>Planos e preços MT5 | P2 Trader Center</title>' in t and 'Compare ferramentas individuais, quatro pacotes' in t and 'rel="canonical" href="https://p2trader.com.br/precos"' in t)
hs=[int(x) for x in re.findall(r'<h([1-6])[ >]',t[t.index('<main'):t.index('</main>')])]
ok('hierarquia H1-H3 sem saltos', hs[0]==1 and all(b<=a+1 for a,b in zip(hs,hs[1:])))
r=requests.get(B+'/precos/revisar?plano=FULL&periodo=mensal'); ok('revisao noindex', r.headers.get('X-Robots-Tag')=='noindex')
r=requests.get(B+'/conta'); ok('conta noindex', r.headers.get('X-Robots-Tag')=='noindex')
for pth,ti in [('/boleta-gradiente-mt5','Boleta Gradiente MT5'),('/absorcao-iceberg-mt5','Absorção e Iceberg MT5'),('/analista-comportamental-mt5','Analista Comportamental MT5'),('/mapa-de-regioes-mt5','Mapa de Regiões MT5')]:
    ok('titulo '+pth, f'<title>{ti} | P2 Trader Center</title>' in requests.get(B+pth).text)
r=requests.get(B+'/sitemap.xml'); ok('sitemap 14 URLs com /precos, sem revisao', r.text.count('<loc>')==14 and '/precos<' in r.text and 'revisar' not in r.text)
r=requests.get(B+'/robots.txt'); ok('robots bloqueia admin/conta/v1 e aponta sitemap', all(x in r.text for x in ['Disallow: /admin','Disallow: /conta','Disallow: /v1','Sitemap:']))
print('RESUMO',sum(R.values()),'de',len(R))
