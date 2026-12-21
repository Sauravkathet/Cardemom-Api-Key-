# Cardamom Market API Platform

Independent, production-ready market data, developer API key, verification, and forecasting platform built to serve both the existing **Elaichi Saathi (`Cardemom App`)** ecosystem and external third-party developers.

## Architecture Overview

- **Public REST API (`/v1/*`)**: Versioned JSON API for Nepal & international cardamom markets, verified prices, immutable historical series, data provenance, backtested forecasts, and OpenAPI 3.1 docs (`/docs`, `/v1/openapi.json`).
- **Developer Portal (`/developer`)**: Registration, login, API key lifecycle (`cm_test_` / `cm_live_`, shown once, HMAC-SHA256 stored), rotation, revocation, usage analytics, request logs, subscription tiers, and live API Playground.
- **Admin Dashboard (`/admin`)**: Market & commodity management, manual price submission, verification queue (`pending` → `verified` / `rejected`), append-only history corrections, collector monitoring, developer/key management, suspicious traffic monitor, plan overview, forecast publication toggles, maintenance mode, and audit logs.
- **Market Data Collectors (`collectors/`)**: Retry-enabled collector framework with deduplication and reliability tracking for Kalimati public board, UN Comtrade (HS 090831), and configurable partner/external JSON feeds.
- **Python Forecasting Engine (`forecasting/engine.py`)**: Evaluates `HoltDampedTrend`, `ARIMA`, and `RidgeAR` using expanding-window walk-forward validation (MAE, RMSE, MAPE) across 7/15/30/60/90 day horizons. Enforces minimum observation thresholds and never publishes fake predictions on sparse data.
- **Existing App Integration**: `Cardemom App/artifacts/api-server/src/lib/market-api-client.ts` consumes `/v1/*` server-to-server using `CARDAMOM_MARKET_API_KEY`. The mobile app consumes its own backend `/api/market` with explicit `verified` / `stale` / `unavailable` status badges and offline caching.

## Quick Start (Local)

```bash
# 1. Copy environment template and configure secrets
cp .env.example .env

# 2. Install dependencies (root + portal)
pnpm install

# 3. Create PostgreSQL databases
createdb cardamom_market_api
createdb cardamom_market_api_test

# 4. Run migrations & seed reference metadata (markets, commodities, plans, sources)
pnpm run db:migrate
pnpm run db:seed

# 5. Build server + Developer/Admin portal
pnpm run build

# 6. Start API server (port 4000)
pnpm start

# 7. (Optional) Start background collector & forecast worker
pnpm run start:worker
```

## Key URLs (Local)

- Landing / Portal SPA: `http://localhost:4000/`
- Developer Dashboard: `http://localhost:4000/developer`
- Admin Dashboard: `http://localhost:4000/admin`
- Interactive Swagger UI: `http://localhost:4000/docs`
- OpenAPI 3.1 JSON: `http://localhost:4000/v1/openapi.json`
- Health / Status: `http://localhost:4000/v1/status`

## Testing

```bash
pnpm test
```

Runs unit, integration, security, and end-to-end tests against the isolated `cardamom_market_api_test` PostgreSQL database.
