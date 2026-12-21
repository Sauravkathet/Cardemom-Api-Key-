# Production Deployment Guide

## 1. Prerequisites
- Docker & Docker Compose (or Node.js 22+, PostgreSQL 17+, Python 3.11+, optional Redis 7+)
- TLS-terminating reverse proxy (Nginx, Caddy, Cloudflare, Render, or Fly.io)

## 2. Environment Configuration
Copy `.env.example` to `.env` (or configure secrets in your hosting provider). Required production variables:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Optional Redis URL for shared cache & rate limiting |
| `API_KEY_PEPPER` | Random secret (min 32 chars) used for HMAC-SHA256 API key hashing |
| `SESSION_SECRET` | Random secret (min 32 chars) used for HMAC-SHA256 session token hashing |
| `BOOTSTRAP_ADMIN_EMAIL` | Initial admin email created during seed |
| `BOOTSTRAP_ADMIN_PASSWORD` | Initial admin password (min 12 chars) |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `APP_BASE_URL` | Public URL of portal host (e.g. `https://api.yourdomain.com`) |
| `PUBLIC_API_BASE_URL` | Public v1 base URL (e.g. `https://api.yourdomain.com/v1`) |

## 3. Docker Compose Deployment
```bash
docker compose up -d --build
```
The API container automatically runs `migrate.mjs` and `seed.mjs` on startup and exposes a healthcheck on `/v1/status`.

## 4. Existing Cardamom App Wiring
1. Sign in to the Admin Console or Developer Portal on the deployed Market API platform.
2. Generate a dedicated `production` API key (`cm_live_...`) for the existing `Cardemom App` backend.
3. Configure **server-side only** environment variables in `Cardemom App/artifacts/api-server`:
   - `CARDAMOM_MARKET_API_URL=https://api.yourdomain.com`
   - `CARDAMOM_MARKET_API_KEY=cm_live_...`
4. Never place `CARDAMOM_MARKET_API_KEY` in `artifacts/mobile/.env` or any `EXPO_PUBLIC_*` variable.

## 5. Database Backups & Restore
```bash
# Backup
DATABASE_URL="postgresql://..." ./scripts/backup-db.sh

# Restore
DATABASE_URL="postgresql://..." ./scripts/restore-db.sh ./backups/cardamom_market_api_YYYYMMDDTHHMMSSZ.sql.gz
```

## 6. Monitoring & Graceful Shutdown
- Liveness/Readiness endpoint: `GET /v1/status` (checks PostgreSQL connectivity, reports cache backend & data freshness).
- Structured JSON logs via `pino` with redaction of `Authorization`, `X-API-Key`, `Cookie`, and password fields.
- Graceful `SIGTERM`/`SIGINT` handlers drain HTTP connections and close PostgreSQL/Redis pools cleanly.
