# gac-finance

Carteira digital: cadastro e login (Keycloak com telas próprias), depósito, transferência e reversão, com o ledger (Formance) atrás de uma porta para poder trocar por outro (ex.: Lerian Midaz).

## Infra local

Pré-requisitos: Docker com Compose v2 e `make`.

```bash
make up      # cria o .env (se faltar), sobe tudo e espera ficar saudável
make smoke   # verifica Postgres, Keycloak e Ledger de ponta a ponta
```

| Serviço | Endereço | Credenciais (dev) |
| --- | --- | --- |
| Postgres 17 | `localhost:5432` | ver `.env` (um usuário por banco) |
| Keycloak 26.8 | <http://localhost:8080> (console admin) | `admin` / `admin` |
| Formance Ledger v2.4 | <http://localhost:3068> | sem auth em dev |

### O que sobe

- **postgres**: um servidor com três bancos isolados, cada um com usuário próprio: `gac_finance` (API), `keycloak` e `ledger`. O usuário de um banco não conecta nos outros.
- **keycloak**: realm `gac-finance` importado de [infra/keycloak/realm/gac-finance-realm.json](infra/keycloak/realm/gac-finance-realm.json):
  - `gac-finance-api`: client confidencial só com *Direct Access Grants* (login pela tela própria). O access token sai com `aud=gac-finance-api`.
  - `gac-finance-admin`: service account com `manage-users`, `view-users` e `query-users`, usada pela API para criar e remover usuários na Admin REST API.
  - Login por e-mail, registro público desligado, access token de 5 min, refresh de 30 min, proteção contra força bruta.
- **ledger**: Formance Ledger com o worker embutido (`WORKER=true`) e migrations automáticas. O Formance v2 não cria ledgers sozinho, então o `make up` chama `make ledger-init`, que cria o ledger `gac-finance` se ele não existir.

### Comandos

| Comando | O que faz |
| --- | --- |
| `make up` | sobe e espera os healthchecks; cria o ledger |
| `make ledger-init` | cria o ledger `gac-finance` se faltar (já roda no `up`) |
| `make down` | para os containers e mantém os dados |
| `make reset` | para tudo e **apaga** o volume do Postgres |
| `make logs s=keycloak` | acompanha os logs de um serviço (sem `s`, todos) |
| `make ps` | estado dos containers |
| `make psql` | `psql` no banco da API |
| `make smoke` | teste de ponta a ponta da infra |

### Quando é preciso `make reset`

Dois arquivos só são aplicados com o banco vazio:

- [infra/postgres/init/01-create-databases.sh](infra/postgres/init/01-create-databases.sh): o Postgres só roda scripts de init num volume novo.
- [infra/keycloak/realm/gac-finance-realm.json](infra/keycloak/realm/gac-finance-realm.json): o Keycloak não reimporta um realm que já existe.

Mudou um deles? `make reset && make up`.

### Observações

- O issuer dos tokens é fixo em `http://localhost:8080/realms/gac-finance` (`KC_HOSTNAME`), mesmo quando o Keycloak é chamado de dentro da rede do compose (`http://keycloak:8080`). A API deve validar o `iss` com esse valor.
- No Keycloak 26.8 a Admin REST API exige o audience `.../admin/realms/<realm>`. O client `gac-finance-admin` recebe isso pelo client scope `kc-admin-api`. Sem ele, a Admin API responde 401.
- Para depurar o Keycloak: `KEYCLOAK_LOG_LEVEL='info,org.keycloak.services:debug' docker compose up -d keycloak`.
- Os valores do `.env.example` são só para desenvolvimento.

### O que o `make smoke` prova

- Isolamento entre os bancos.
- Keycloak: `client_credentials` do admin, criação e remoção de usuário pela Admin API, password grant com `aud` e `iss` corretos.
- Formance: depósito, idempotência pela `Idempotency-Key`, recusa por saldo insuficiente (`INSUFFICIENT_FUND`), reversão com overdraft via Numscript deixando o saldo negativo, e depósito somando ao saldo negativo.
