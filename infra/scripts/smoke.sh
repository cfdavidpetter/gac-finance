#!/usr/bin/env bash
# End-to-end check of the local infra. Run after `make up`.
set -euo pipefail

cd "$(dirname "$0")/../.."
set -a; source .env; set +a

KC="http://localhost:${KEYCLOAK_PORT}"
LEDGER="http://localhost:${LEDGER_PORT}/v2/${LEDGER_NAME}"
RUN_ID="smoke-$(date +%s)"
fail=0

ok()  { printf '  \033[32m✔\033[0m %s\n' "$1"; }
bad() { printf '  \033[31m✘\033[0m %s\n' "$1"; fail=1; }
json() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }

psql_as() { # user password database sql
  docker compose exec -T -e PGPASSWORD="$2" postgres psql -U "$1" -d "$3" -tAc "$4" 2>&1
}

echo "Postgres"
for spec in "$APP_DB_USER:$APP_DB_PASSWORD:$APP_DB_NAME" \
            "$KEYCLOAK_DB_USER:$KEYCLOAK_DB_PASSWORD:$KEYCLOAK_DB_NAME" \
            "$LEDGER_DB_USER:$LEDGER_DB_PASSWORD:$LEDGER_DB_NAME"; do
  IFS=: read -r u p d <<<"$spec"
  [[ "$(psql_as "$u" "$p" "$d" 'select 1')" == "1" ]] && ok "$u can access $d" || bad "$u cannot access $d"
done
cross_access=$(psql_as "$APP_DB_USER" "$APP_DB_PASSWORD" "$LEDGER_DB_NAME" 'select 1' || true)
if [[ "$cross_access" == *"permission denied"* ]]; then
  ok "$APP_DB_USER CANNOT access $LEDGER_DB_NAME"
else
  bad "$APP_DB_USER can access $LEDGER_DB_NAME (isolation broken)"
fi

echo "Keycloak"
admin_token=$(curl -fsS "$KC/realms/$KEYCLOAK_REALM/protocol/openid-connect/token" \
  -d grant_type=client_credentials -d client_id="$GAC_ADMIN_CLIENT_ID" -d client_secret="$GAC_ADMIN_CLIENT_SECRET" \
  | json 'd["access_token"]') && ok "client_credentials for $GAC_ADMIN_CLIENT_ID" || bad "client_credentials for $GAC_ADMIN_CLIENT_ID"

email="$RUN_ID@gac.dev"
password="Smoke12345"
code=$(curl -s -o /dev/null -w '%{http_code}' "$KC/admin/realms/$KEYCLOAK_REALM/users" \
  -H "Authorization: Bearer $admin_token" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$email\",\"email\":\"$email\",\"emailVerified\":true,\"enabled\":true,\"firstName\":\"Smoke\",\"lastName\":\"Test\",\"credentials\":[{\"type\":\"password\",\"value\":\"$password\",\"temporary\":false}]}")
[[ "$code" == "201" ]] && ok "admin API creates user" || bad "admin API creates user (HTTP $code)"

user_token=$(curl -fsS "$KC/realms/$KEYCLOAK_REALM/protocol/openid-connect/token" \
  -d grant_type=password -d client_id="$GAC_API_CLIENT_ID" -d client_secret="$GAC_API_CLIENT_SECRET" \
  -d username="$email" -d password="$password" | json 'd["access_token"]') \
  && ok "password grant on $GAC_API_CLIENT_ID" || bad "password grant on $GAC_API_CLIENT_ID"

claims=$(python3 -c "import base64,sys; p=sys.argv[1].split('.')[1]; print(base64.urlsafe_b64decode(p+'='*(-len(p)%4)).decode())" "$user_token")
aud=$(echo "$claims" | json 'd["aud"]')
iss=$(echo "$claims" | json 'd["iss"]')
[[ "$aud" == *"$GAC_API_CLIENT_ID"* ]] && ok "aud contains $GAC_API_CLIENT_ID" || bad "aud = $aud"
[[ "$iss" == "$KC/realms/$KEYCLOAK_REALM" ]] && ok "iss = $iss" || bad "iss = $iss"

user_id=$(curl -fsS "$KC/admin/realms/$KEYCLOAK_REALM/users?email=$email&exact=true" -H "Authorization: Bearer $admin_token" | json 'd[0]["id"]')
curl -fsS -X DELETE "$KC/admin/realms/$KEYCLOAK_REALM/users/$user_id" -H "Authorization: Bearer $admin_token" \
  && ok "admin API deletes user" || bad "admin API deletes user"

echo "Formance Ledger"
curl -fsS "$LEDGER" >/dev/null && ok "ledger $LEDGER_NAME exists" || bad "ledger $LEDGER_NAME does not exist"

wallet="users:$RUN_ID:wallet"
other="users:$RUN_ID-other:wallet"
deposit="{\"reference\":\"$RUN_ID:deposit\",\"postings\":[{\"source\":\"world\",\"destination\":\"$wallet\",\"amount\":1000,\"asset\":\"BRL/2\"}],\"metadata\":{\"operationId\":\"$RUN_ID\"}}"

tx1=$(curl -fsS -X POST "$LEDGER/transactions" -H 'Content-Type: application/json' -H "Idempotency-Key: $RUN_ID:deposit" -d "$deposit" | json 'd["data"]["id"]') \
  && ok "deposit world -> $wallet (tx $tx1)" || bad "deposit"
tx2=$(curl -fsS -X POST "$LEDGER/transactions" -H 'Content-Type: application/json' -H "Idempotency-Key: $RUN_ID:deposit" -d "$deposit" | json 'd["data"]["id"]') || tx2="error"
[[ "$tx1" == "$tx2" ]] && ok "same Idempotency-Key returns the same tx ($tx2)" || bad "idempotency: $tx1 vs $tx2"

balance=$(curl -fsS "$LEDGER/accounts/$wallet?expand=volumes" | json 'd["data"]["volumes"]["BRL/2"]["balance"]')
[[ "$balance" == "1000" ]] && ok "balance = 1000 cents" || bad "balance = $balance"

resp=$(curl -s -X POST "$LEDGER/transactions" -H 'Content-Type: application/json' \
  -d "{\"postings\":[{\"source\":\"$wallet\",\"destination\":\"$other\",\"amount\":5000,\"asset\":\"BRL/2\"}]}")
[[ "$resp" == *"INSUFFICIENT_FUND"* ]] && ok "transfer without funds rejected (INSUFFICIENT_FUND)" || bad "without funds: $resp"

overdraft="{\"script\":{\"plain\":\"vars {\\n monetary \$amount\\n account \$from\\n account \$to\\n}\\nsend \$amount (\\n source = \$from allowing unbounded overdraft\\n destination = \$to\\n)\",\"vars\":{\"amount\":\"BRL/2 1500\",\"from\":\"$wallet\",\"to\":\"world\"}},\"reference\":\"$RUN_ID:reversal\"}"
curl -fsS -X POST "$LEDGER/transactions" -H 'Content-Type: application/json' -d "$overdraft" >/dev/null \
  && ok "reversal with overdraft (Numscript)" || bad "reversal with overdraft"
balance=$(curl -fsS "$LEDGER/accounts/$wallet?expand=volumes" | json 'd["data"]["volumes"]["BRL/2"]["balance"]')
[[ "$balance" == "-500" ]] && ok "negative balance = -500" || bad "balance = $balance (expected -500)"

curl -fsS -X POST "$LEDGER/transactions" -H 'Content-Type: application/json' \
  -d "{\"postings\":[{\"source\":\"world\",\"destination\":\"$wallet\",\"amount\":2000,\"asset\":\"BRL/2\"}]}" >/dev/null
balance=$(curl -fsS "$LEDGER/accounts/$wallet?expand=volumes" | json 'd["data"]["volumes"]["BRL/2"]["balance"]')
[[ "$balance" == "1500" ]] && ok "deposit adds to negative: -500 + 2000 = 1500" || bad "balance = $balance (expected 1500)"

echo "API and web"
API="http://localhost:${API_PORT:-3333}"
WEB="http://localhost:${WEB_PORT:-3000}"
ready=$(curl -fsS "$API/health/ready" | json 'd["checks"]["database"]') && [[ "$ready" == "up" ]] \
  && ok "API ready (database up)" || bad "API not ready at $API"
code=$(curl -s -o /dev/null -w '%{http_code}' "$WEB/signin")
[[ "$code" == "200" ]] && ok "web serves /signin" || bad "web /signin (HTTP $code)"
location=$(curl -s -o /dev/null -w '%{redirect_url}' "$WEB/home")
[[ "$location" == *"/signin?next=%2Fhome" ]] && ok "web sends /home without session to /signin" || bad "web /home redirect: $location"

# Only when the stack was started with make up-obs.
if [[ -n "$(docker compose ps -q grafana 2>/dev/null)" ]]; then
  echo "Observability"
  GRAFANA="http://localhost:${GRAFANA_PORT:-3001}"
  PROM="http://localhost:${PROMETHEUS_PORT:-9090}"
  curl -fsS "$GRAFANA/api/health" >/dev/null && ok "Grafana up at $GRAFANA" || bad "Grafana at $GRAFANA"
  dashboards=$(curl -fsS "$GRAFANA/api/search?tag=gac-finance" | json 'len(d)')
  [[ "$dashboards" == "4" ]] && ok "4 dashboards provisioned" || bad "dashboards provisioned: $dashboards"
  down=$(curl -fsS "$PROM/api/v1/targets" | json '",".join(t["labels"]["job"] for t in d["data"]["activeTargets"] if t["health"] != "up")')
  [[ -z "$down" ]] && ok "Prometheus scrapes every target" || bad "Prometheus targets down: $down"
  usecases=$(curl -fsS "$PROM/api/v1/query" --data-urlencode 'query=count(usecase_duration_seconds_count)' | json 'd["data"]["result"][0]["value"][1] if d["data"]["result"] else 0')
  [[ "$usecases" != "0" ]] && ok "use case metrics present ($usecases series)" || bad "no use case metrics yet (make a request first)"
  curl -fsS "$GRAFANA/api/datasources/proxy/uid/loki/ready" >/dev/null && ok "Loki ready" || bad "Loki not ready"
  curl -fsS "$GRAFANA/api/datasources/proxy/uid/tempo/ready" >/dev/null && ok "Tempo ready" || bad "Tempo not ready"
  traces=$(curl -fsS -G "$GRAFANA/api/datasources/proxy/uid/tempo/api/search" --data-urlencode 'q={resource.service.name="gac-finance-api"}' --data-urlencode 'limit=1' | json 'len(d.get("traces") or [])')
  [[ "$traces" != "0" ]] && ok "API traces in Tempo" || bad "no API traces in Tempo yet (make a request first)"
fi

echo
if [[ $fail == 0 ]]; then echo "All good."; else echo "There were failures."; exit 1; fi
