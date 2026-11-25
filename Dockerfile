# Handshake server + companion web + browser preview, one container (docs/04 "Deployment").
FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@12.16.1 --activate
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/server/package.json apps/server/
COPY apps/glasses/package.json apps/glasses/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
# Public URL baked into the preview/glasses build (not a secret). The preview itself uses its own origin.
ARG VITE_API_BASE_URL=http://localhost:8787
ARG VITE_WS_URL=ws://localhost:8787/v1/live
RUN VITE_API_BASE_URL=$VITE_API_BASE_URL VITE_WS_URL=$VITE_WS_URL pnpm --filter @handshake/glasses build \
 && pnpm --filter @handshake/server typecheck

FROM base AS run
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/apps/server
EXPOSE 8787
# Migrations run on start (openDb). Required env: DATABASE_URL, PUBLIC_BASE_URL, SESSION_SECRET, TOKEN_ENC_KEY.
CMD ["pnpm", "start"]
