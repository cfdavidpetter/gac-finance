SHELL := /bin/bash
COMPOSE := docker compose

.PHONY: help env up up-obs infra ledger-init keycloak-init operator down reset logs ps psql smoke seed

help: ## List the commands
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-12s %s\n", $$1, $$2}'

env: ## Create .env from .env.example (never overwrites)
	@test -f .env && echo ".env already exists" || (cp .env.example .env && echo ".env created")

up: env ## Build and start everything (infra, API and web) and wait until healthy
	$(COMPOSE) up -d --wait ledger
	@$(MAKE) --no-print-directory ledger-init
	$(COMPOSE) up -d --build --wait
	@$(MAKE) --no-print-directory keycloak-init

up-obs: export COMPOSE_PROFILES := observability
up-obs: export OTEL_EXPORTER_OTLP_ENDPOINT := http://alloy:4318
up-obs: up ## Like up, plus Grafana (http://localhost:3001), Prometheus, Loki, Tempo and Alloy, with tracing on

infra: env ## Start only Postgres, Keycloak, Ledger and Redis (to run API and web with pnpm dev)
	$(COMPOSE) up -d --wait postgres keycloak ledger redis
	@$(MAKE) --no-print-directory ledger-init
	@$(MAKE) --no-print-directory keycloak-init

# Formance v2 does not create ledgers on its own: without this, POST /v2/<ledger>/transactions returns 404.
ledger-init: ## Create the ledger in Formance if it does not exist (idempotent)
	@set -a; source .env; set +a; \
	url="http://localhost:$$LEDGER_PORT/v2/$$LEDGER_NAME"; \
	if [[ $$(curl -s -o /dev/null -w '%{http_code}' "$$url") == 200 ]]; then \
		echo "ledger '$$LEDGER_NAME' already exists"; \
	elif curl -fsS -o /dev/null -X POST -H 'Content-Type: application/json' -d '{}' "$$url"; then \
		echo "ledger '$$LEDGER_NAME' created"; \
	else \
		echo "failed to create ledger '$$LEDGER_NAME' at $$url"; exit 1; \
	fi

keycloak-init: ## Add the realm roles to a Keycloak whose realm was imported before them (idempotent)
	@./infra/scripts/keycloak-init.sh

operator: ## Let a registered user reverse any operation (e.g. make operator email=ana@gac.dev)
	@test -n "$(email)" || (echo "usage: make operator email=<registered email>"; exit 1)
	@./infra/scripts/keycloak-init.sh >/dev/null
	@set -a; source .env; set +a; \
	kc() { $(COMPOSE) exec -T keycloak /opt/keycloak/bin/kcadm.sh "$$@" --config /tmp/kcadm.config; }; \
	kc add-roles -r "$$KEYCLOAK_REALM" --uusername "$(email)" --rolename wallet-operator \
	  && echo "$(email) is now a wallet-operator (sign in again to get the role in the token)"

down: ## Stop the containers (keeps the data)
	$(COMPOSE) --profile observability down

reset: ## Stop everything and DELETE the data (Postgres, Loki, Tempo and Prometheus volumes)
	$(COMPOSE) --profile observability down -v --remove-orphans

logs: ## Follow the logs (e.g. make logs s=keycloak)
	$(COMPOSE) logs -f $(s)

ps: ## Container status
	$(COMPOSE) ps

psql: ## Open psql on the API database
	@set -a; source .env; set +a; \
	$(COMPOSE) exec -e PGPASSWORD="$$APP_DB_PASSWORD" postgres psql -U "$$APP_DB_USER" -d "$$APP_DB_NAME"

seed: ## Create new random people, deposits and transfers through the API (e.g. make seed n=30)
	@set -a; source .env; set +a; \
	major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }; \
	nvm_sh="$${NVM_DIR:-$$HOME/.nvm}/nvm.sh"; \
	if (( $$(major) < 22 )) && [[ -s "$$nvm_sh" ]]; then source "$$nvm_sh" && nvm use --silent >/dev/null; fi; \
	if (( $$(major) < 22 )); then echo "Node 22 or newer is needed (found $$(node -v 2>/dev/null || echo none)). Run: nvm install"; exit 1; fi; \
	cd apps/api && node scripts/seed.ts $(n)

smoke: ## End-to-end check of Postgres, Keycloak and Ledger
	@./infra/scripts/smoke.sh
