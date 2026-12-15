# P2 TRADER - plataforma de licencas

Servidor de licencas dos produtos MT5 P2 TRADER, rodando como Cloudflare Worker em `api.p2trader.com.br`.

- `POST /v1/passe` - consulta do servico **P2 Licenca** (MT5). Devolve o passe assinado (Ed25519) da conta.
- `POST /v1/checkout` - cria o pedido e manda o comprador ao Mercado Pago (assinatura no cartao ou pagamento avulso).
- `POST /v1/teste` - teste gratis (so conta demo).
- `POST /v1/mp/webhook` - avisos do Mercado Pago (valida x-signature e consulta a API antes de mudar qualquer coisa).
- `/comprar` - pagina de compra provisoria.
- `/admin` - painel do Pedro: clientes, contas MT5, licencas, versoes, chave de assinatura.

## Segredos (painel da Cloudflare > Worker > Settings > Variables and Secrets)

| Nome | O que e |
|---|---|
| `ADMIN_SENHA` | senha do painel /admin (minimo 10 caracteres) |
| `MP_ACCESS_TOKEN` | Access Token da aplicacao no Mercado Pago (comeca com TEST- no teste, APP_USR- em producao) |
| `MP_WEBHOOK_SECRET` | assinatura secreta dos webhooks (Suas integracoes > aplicacao > Webhooks) |

A chave privada que assina os passes e criada dentro do Worker (pagina **Chave** do painel) e fica no banco D1.
O backup dela e mostrado so para o Pedro, no painel.

## Banco

D1 `p2trader`. As tabelas sao criadas sozinhas no primeiro acesso (`src/db.js`).

## Google Analytics 4 (preparado, NÃO ativado)

O site não carrega nenhum script de rastreamento. A CSP bloqueia scripts (`script-src 'none'`) nas páginas públicas.
Antes de ativar:
1. Atualizar a política de privacidade (finalidade, base legal, Google como operador, transferência internacional, retenção).
2. Banner de consentimento: o GA4 só carrega depois do "aceito" (Consent Mode), com a opção de recusar tão fácil quanto aceitar.
3. Liberar na CSP só `https://www.googletagmanager.com` e `https://*.google-analytics.com`, e só quando houver consentimento.

Eventos de funil planejados (sem CPF, e-mail, nome, número da conta MT5 ou qualquer identificador pessoal):
- `ver_precos`: abriu /precos
- `revisar_pedido`: abriu /precos/revisar (plano e período, sem dados pessoais)
- `iniciar_checkout`: enviou o formulário e foi para o Mercado Pago
- `teste_ativado`: teste grátis liberado
- `pagamento_confirmado`: enviado pelo servidor (Measurement Protocol) quando o webhook aprova o pedido, com `transaction_id` = número do pedido para não duplicar
