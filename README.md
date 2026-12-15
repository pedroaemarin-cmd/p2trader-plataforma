# P2 TRADER - plataforma de licencas

Servidor de licencas dos produtos MT5 P2 TRADER, rodando como Cloudflare Worker em `api.p2trader.com.br`.

- `POST /v1/passe` - consulta do servico **P2 Licenca** (MT5). Devolve o passe assinado (Ed25519) da conta.
- `/admin` - painel do Pedro: clientes, contas MT5, licencas, versoes, chave de assinatura.

## Segredos (painel da Cloudflare > Worker > Settings > Variables and Secrets)

| Nome | O que e |
|---|---|
| `ADMIN_SENHA` | senha do painel /admin (minimo 10 caracteres) |

A chave privada que assina os passes e criada dentro do Worker (pagina **Chave** do painel) e fica no banco D1.
O backup dela e mostrado so para o Pedro, no painel.

## Banco

D1 `p2trader`. As tabelas sao criadas sozinhas no primeiro acesso (`src/db.js`).
