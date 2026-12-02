# Build context: repository root (docker compose sets it).
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
# Manifests first, so dependency layers stay cached while the source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --filter "@gac/api..."

COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN pnpm --filter "@gac/api..." build
# Production dependencies only, with the workspace packages copied in (no symlinks to the repo).
RUN pnpm --filter @gac/api deploy --prod --legacy /out

FROM node:22-alpine AS runtime
# Prisma's schema engine needs OpenSSL to apply migrations.
RUN apk add --no-cache openssl
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3333
# Migrations are idempotent: applied on every start, before the server listens.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node --import ./dist/instrumentation.js dist/main.js"]
