# gac-finance

Carteira digital: cadastro, login, depósito, transferência e reversão.

Stack: NestJS (API), Next.js + shadcn/ui (web, com BFF), Keycloak, Formance Ledger e Postgres.

## Rodando local

Com Docker, sobe tudo (infra, API e web):

```bash
make up
```

- web: http://localhost:3000
- API: http://localhost:3333
- Keycloak: http://localhost:8080 (admin/admin)
- Formance: http://localhost:3068
- Redis: localhost:6379

A API aplica as migrations ao subir.

Para ter dados de exemplo (pessoas aleatórias com depósitos e transferências entre si, senha `Senha123`):

```bash
make seed        # 10 pessoas
make seed n=30
```

Cada execução cria pessoas novas. A última de cada leva fica sem saldo.

Para desenvolver com hot reload (Node 22 e pnpm), suba só a infra e rode API e web fora do Docker:

```bash
make infra
pnpm install

cp apps/api/.env.example apps/api/.env
pnpm --filter @gac/api db:migrate
pnpm --filter @gac/api dev

cp apps/web/.env.example apps/web/.env.local
pnpm --filter @gac/web dev
```

Se os containers da API e do web estiverem rodando, pare antes com `docker compose stop api web` (mesmas portas).

## Observabilidade

```bash
make up-obs
```

Sobe tudo do `make up` mais Grafana, Prometheus, Loki, Tempo e Alloy, com tracing ligado na API.

- Grafana: http://localhost:3001 (sem login), pasta `gac-finance`: API, Use cases, Carteira e Explorar
- Prometheus: http://localhost:9090

A API escreve logs em JSON com `trace_id` e `user_id`; o Alloy lê os logs do container e manda ao Loki, e recebe os traces (OTLP) para o Tempo. Do log se chega ao trace e vice-versa. O `x-trace-id` que a API devolve (também no corpo dos erros) é o id do trace.

Todo use case é registrado com `instrumentedUseCase()` no módulo: cada execução vira span, linha de log (entrada sem senhas e tokens, e-mail mascarado) e métrica `usecase_duration_seconds`. Um e2e falha se algum ficar de fora.

As métricas ficam em `GET /metrics` numa porta separada (`METRICS_PORT`), fora da porta pública. Sem `OTEL_EXPORTER_OTLP_ENDPOINT` não há tracing; no `pnpm dev` com `make up-obs` rodando, use `http://localhost:4318`.

## Testes

```bash
pnpm test        # unitários
pnpm test:e2e    # e2e da API e do web (precisa do make up)
pnpm pr          # lint + typecheck + unitários + e2e
```

Os e2e sobem um Postgres próprio via Testcontainers e usam o Keycloak do compose. O do web usa Playwright e roda a API e o web nas portas 3334 e 3100.

## Estrutura

```
apps/api            API (módulos com domain, app e infra)
apps/web            Next.js; as rotas em src/app/api são o BFF
packages/core       classes base de domínio, sem framework
packages/contracts  tipos HTTP e códigos de erro usados pela API e pelo web
infra/              postgres, keycloak (realm) e scripts
```

## Banco

Prisma só para migrations; as queries usam Kysely. Depois de mudar o `schema.prisma`:

```bash
pnpm --filter @gac/api db:migration:new nome_da_mudanca
```

e atualize `apps/api/src/shared/infra/database/types.ts`.

## Infra

`make up`, `make up-obs`, `make infra`, `make seed`, `make down`, `make logs s=api`, `make psql`, `make smoke`.

O script de init do Postgres e o realm do Keycloak só são aplicados com o volume vazio. Se mudar algum deles, rode `make reset && make up` (apaga os dados).

O issuer dos tokens é fixo em `http://localhost:8080/realms/gac-finance`, então a API valida o `iss` com esse valor mesmo rodando dentro do Docker.
