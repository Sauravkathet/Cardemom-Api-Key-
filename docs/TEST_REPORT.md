# Test Execution Report

**Date:** 2026-12-20
**Environment:** Local macOS, Node v24.12.0, PostgreSQL 17.9 (`cardamom_market_api_test`), Python 3.13 (`.venv` with numpy, pandas, statsmodels, scikit-learn)

## Automated Test Suite Results (`pnpm test`)

| Suite | File | Tests | Result | Duration |
| --- | --- | --- | --- | --- |
| Unit Tests | `tests/unit/core.test.ts` | 7 | **7 passed** | 182 ms |
| E2E / Integration / Security | `tests/e2e/platform.test.ts` | 10 | **10 passed** | 2,542 ms |
| **Total** | **2 files** | **17** | **17 passed, 0 failed** | **3.80 s** |

## Verified Workflows
- `/v1/status`, `/v1/documentation`, and `/v1/openapi.json` (OpenAPI 3.1.0)
- Developer registration, login, and `cm_live_` API key creation (raw key absent from DB)
- RBAC privilege escalation block (`developer` → `/admin/api/overview` returns `403 ADMIN_ONLY`)
- Rejection of missing, malformed, and unknown API keys (`401`)
- Authenticated `/v1/markets` call, rate-limit/quota headers, and persisted usage logging
- SQL injection-like query parameter safety (`country=' OR '1'='1` → `200 []`)
- Admin market creation, pending price submission isolation, verification, and append-only history correction preserving prior observation
- Python forecasting engine (`HoltDampedTrend` / `ARIMA` / `RidgeAR`) walk-forward validation and `/v1/forecasts` retrieval across 20 verified historical observations
- Per-key rate-limit enforcement (`429`)
- Expired key rejection (`401 API_KEY_EXPIRED`), revoked key rejection (`401 API_KEY_REVOKED`), and admin plan assignment

## Build & Typecheck Verification
- `cardemom-api-key`: `tsc --noEmit` + `esbuild` server bundle (`dist/index.mjs`, `dist/worker.mjs`, `dist/database/migrate.mjs`, `dist/database/seed.mjs`) + `portal` Vite production build (`portal/dist/`) — **PASS**
- `Cardemom App`: `pnpm run typecheck` (all 7 workspace packages) + `pnpm run build:api` — **PASS**

## Collector Live Verification
- `kalimati-public-board`: Reached live endpoint (115 items returned for `2026-12-20`), cleanly logged `skipped` because no cardamom entries were present in that day's sheet.
- `un-comtrade-cardamom`: Reached official UN Comtrade public preview API for HS `090831` world aggregate export value and ingested verified-format pending observation without fabricating data.
- `custom-market-feed`: Cleanly skipped when `CUSTOM_MARKET_FEED_URL` is unconfigured.
