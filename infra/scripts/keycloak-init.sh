#!/usr/bin/env bash
# Brings an existing realm up to date with what the realm file declares for roles.
# The realm file is imported only once, when the realm does not exist yet. Idempotent.
set -euo pipefail

cd "$(dirname "$0")/../.."
set -a; source .env; set +a

ROLE=wallet-operator
kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/kcadm.config; }

kc config credentials --server http://localhost:8080 --realm master \
  --user "$KEYCLOAK_ADMIN_USER" --password "$KEYCLOAK_ADMIN_PASSWORD" >/dev/null 2>&1

if kc get "roles/$ROLE" -r "$KEYCLOAK_REALM" >/dev/null 2>&1; then
  echo "role '$ROLE' already exists"
else
  kc create roles -r "$KEYCLOAK_REALM" -s name="$ROLE" \
    -s 'description=Reverses any operation, even when it leaves a wallet negative' >/dev/null 2>&1
  echo "role '$ROLE' created"
fi

# The API client does not get every realm role in its tokens (fullScopeAllowed is off).
client_id=$(kc get clients -r "$KEYCLOAK_REALM" -q clientId="$GAC_API_CLIENT_ID" --fields id --format csv --noquotes)
if kc get "clients/$client_id/scope-mappings/realm" -r "$KEYCLOAK_REALM" --fields name --format csv --noquotes | grep -qx "$ROLE"; then
  echo "'$ROLE' already in $GAC_API_CLIENT_ID tokens"
else
  kc create "clients/$client_id/scope-mappings/realm" -r "$KEYCLOAK_REALM" -b "[$(kc get "roles/$ROLE" -r "$KEYCLOAK_REALM")]" >/dev/null
  echo "'$ROLE' added to $GAC_API_CLIENT_ID tokens"
fi
