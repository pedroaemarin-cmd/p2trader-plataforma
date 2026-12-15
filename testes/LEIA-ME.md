# Suítes de teste (ambiente local)

Rodam contra `wrangler dev --local --test-scheduled` (porta 8787) com um Mercado Pago/GA simulado (`mock.js` na porta 9999).
Credenciais de teste usadas só localmente (arquivo `.dev.vars`, fora do git): ADMIN_SENHA, MP_WEBHOOK_SECRET=whs, GA_API_SECRET de teste, MP_API/GA_MP_URL/GA_MP_DEBUG_URL apontando para o mock.
Ordem: `t1.py` sempre primeiro (cria preços, prévia e o arquivo estado.json), depois qualquer outra.

| Suíte | O que cobre |
|---|---|
| t1.py | preços, pacotes, Full, Fundador, checkout, aceite, webhook, teste grátis |
| t2.py | renovação, área do cliente, reembolso, rotina diária, segurança |
| tga.py | GA4: modos, banner, consentimento, eventos do navegador e do servidor, PII |
| tga2.py | GA4: revogação no servidor, UTM/referência/título, política, validação oficial |
| trev.py | GA4: revogação com falha de comunicação (erro 500 e sem rede) |
| tseo.py | SEO: noindex, títulos, descrição, canonical, H1-H3, sitemap, robots |

Resultados simulados não comprovam funcionamento em produção.
