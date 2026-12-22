# Multi-stage production Dockerfile for Cardamom Market API Platform
FROM node:22-bookworm-slim AS builder

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.5.2 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json build.mjs ./
COPY portal/package.json ./portal/package.json
RUN pnpm install --frozen-lockfile --prod=false

COPY src ./src
COPY collectors ./collectors
COPY forecasting ./forecasting
COPY portal ./portal
RUN pnpm run build

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PYTHON_BIN=/opt/venv/bin/python

# Install Python 3 runtime & isolated forecasting venv
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv python3-pip ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && python3 -m venv /opt/venv

COPY forecasting/requirements.txt ./forecasting/requirements.txt
RUN /opt/venv/bin/pip install --no-cache-dir -r ./forecasting/requirements.txt

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/src/database/migrations ./src/database/migrations
COPY --from=builder /app/forecasting ./forecasting
COPY --from=builder /app/portal/dist ./portal/dist
COPY --from=builder /app/node_modules ./node_modules

RUN useradd -r -u 1001 -m cardamom && chown -R cardamom:cardamom /app
USER cardamom

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/v1/status').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "node dist/database/migrate.mjs && node dist/database/seed.mjs && node dist/index.mjs"]
