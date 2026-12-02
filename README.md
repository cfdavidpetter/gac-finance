# gac-finance

Carteira digital: cadastro, login, depósito, transferência e estorno.

Stack: NestJS (API), Next.js + shadcn/ui (web, com BFF), Keycloak, Formance Ledger, Postgres e Redis.

## Requisitos

- Docker com Docker Compose
- `make`
- Node 22, só para o `make seed`

## Subindo

```bash
make up
```

Cria o `.env` a partir do `.env.example`, sobe tudo e espera ficar saudável. A API aplica as migrations ao subir.

- Web: http://localhost:3000
- API: http://localhost:3333
- Keycloak: http://localhost:8080 (admin/admin)

Para parar: `make down`. Para apagar os dados e começar do zero: `make reset && make up`.

## Dados de exemplo

```bash
make seed        # 10 pessoas
make seed n=30
```

Cria pessoas com depósitos e transferências entre si, todas com a senha `Senha123`. Os e-mails aparecem no terminal ao final. Cada execução cria pessoas novas.

## Estorno

- **Pelo usuário:** no extrato, o botão "Estornar" aparece nas operações que a pessoa fez. Funciona a qualquer momento, desde que o valor ainda esteja onde chegou; nunca deixa saldo negativo.
- **Por inconsistência:** um operador estorna qualquer operação, mesmo que o valor já tenha sido usado. A carteira fica negativa e o próximo depósito cobre.

```bash
# Dá o papel de operador a uma pessoa já cadastrada
make operator email=<e-mail do operador>

# Token do operador (o papel só vem num login feito depois do make operator)
curl -X POST http://localhost:3333/auth/signin -H "content-type: application/json" \
  -d '{"email":"<e-mail do operador>","password":"<senha>"}'

# Estorna. O id da operação está no GET /wallet/activity de quem a fez.
curl -X POST http://localhost:3333/admin/operations/<id da operação>/reversal \
  -H "authorization: Bearer <accessToken do operador>" -H "idempotency-key: $(uuidgen)" \
  -H "content-type: application/json" -d '{"reason":"Cobrança duplicada"}'
```

## Observabilidade (opcional)

```bash
make up-obs
```

Sobe o mesmo que o `make up` mais Grafana, Prometheus, Loki e Tempo.

- Grafana: http://localhost:3001 (sem login), dashboards na pasta `gac-finance`
- Prometheus: http://localhost:9090
