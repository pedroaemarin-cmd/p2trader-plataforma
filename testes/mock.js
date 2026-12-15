const http=require('http');let invalido=false;const ords={},pre={},pays={};let n=0;
global.pays=pays;
http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{const u=q.url;let o={};console.log(q.method,u,b.slice(0,4000));
 const j=b?JSON.parse(b):{};
 if(q.method==='POST'&&u==='/v1/orders'){const id='ORD'+(++n);o={id,checkout_url:'https://mp.test/'+id};ords[id]={id,status:'processed',status_detail:'accredited',external_reference:j.external_reference,total_paid_amount:j.total_amount};}
 else if(u.startsWith('/v1/orders/')&&u.endsWith('/refund')){o={ok:1};}
 else if(u.startsWith('/v1/orders/')){o=ords[u.split('/').pop()]||{};}
 else if(q.method==='POST'&&u==='/preapproval'){const id='PRE'+(++n);pre[id]={id,...j,status:'authorized'};o={id,init_point:'https://mp.test/'+id};
   pays['PAY'+id]={id:'PAY'+id,status:'approved',external_reference:j.external_reference,transaction_amount:j.auto_recurring.transaction_amount};}
 else if(q.method==='PUT'&&u.startsWith('/preapproval/')){const id=u.split('/').pop();Object.assign(pre[id]||{},j);o=pre[id]||{};}
 else if(u.startsWith('/preapproval/')){o=pre[u.split('/').pop()]||{};}
 else if(u.startsWith('/__pre/')){o=pre[u.split('/').pop()]||{};}
 else if(u.endsWith('/refunds')){o={ok:1};}
 else if(u.startsWith('/mp/collect')){r.statusCode=204;r.end();return;}
 else if(u.startsWith('/debug/mp/collect')){o={validationMessages: invalido?[{fieldPath:'events[0].params.items',validationCode:'VALUE_INVALID',description:'teste de erro de validacao'}]:[]};}
 else if(u==='/__invalido/on'){invalido=true;} else if(u==='/__invalido/off'){invalido=false;}
 else if(u.startsWith('/__addpay/')){const q=new URL('http://x'+u);const id=u.split('/')[2].split('?')[0];pays[id]={id,status:'approved',external_reference:q.searchParams.get('ref'),transaction_amount:Number(q.searchParams.get('amt'))};o=pays[id];}
 else if(u.startsWith('/v1/payments/')){o=pays[u.split('/').pop()]||{};}
 r.setHeader('Content-Type','application/json');r.end(JSON.stringify(o));});}).listen(9999);
