# Cardamom Market API Platform — Architecture Analysis Report

**Date:** 2026-12-20
**Workspace:** `/Users/keshavkathet/Desktop/Cardemom`
**Existing Application:** `Cardemom App/` (Elaichi Saathi / इलायची साथी)
**New API Platform:** `cardemom-api-key/` (`cardamom-market-api`)

---

## 1. Existing Architecture Analysis

The existing Cardamom application (`Cardemom App/`) is a **pnpm workspace monorepo** (`pnpm@11.5.2`, Node `>=20.19.0`, TypeScript `~5.9.3`) consisting of:

### 1.1 Frontend (`Cardemom App/artifacts/mobile`)
- **Framework:** React Native + Expo Router (`iOS`, `Android`, and Web PWA exported to `dist/` and deployed on Netlify via `netlify.toml`).
- **State & Caching:** `@tanstack/react-query`, `React Context` (`AppContext`, `AuthContext`, `LanguageContext`), and `AsyncStorage` offline-first persistence (`services/database.ts`, `services/syncQueue.ts`).
- **Localization & Design System:** Bilingual Nepali (`ne`) and English (`en`) via `constants/translations.ts`, theme tokens via `hooks/useColors.ts`, responsive layout wrapper `ResponsiveContainer.tsx`, custom SVG visuals (`CardamomSVGs.tsx`), and `PriceChart.tsx`.
- **Market UI (`app/(tabs)/market.tsx`, `app/(tabs)/index.tsx`):** Displays 4 terminals (`ilam`, `birtamod`, `taplejung`, `kathmandu`), spot sell/buy prices, Grade A & B prices, 7-day trend chart, wet-to-dry bhatti calculator (22% conversion ratio), seasonal selling advice, and a live trades list.

### 1.2 Backend (`Cardemom App/artifacts/api-server`)
- **Framework:** Express `5.2.1` bundled with `esbuild` (`build.mjs` → `dist/index.mjs`), deployed to Render (`render.yaml`).
- **Logging & Validation:** `pino` + `pino-http` (redacting `Authorization` and `Cookie` headers), `@workspace/api-zod` (`zod ^3.25.76`), centralized `error-handler.ts`, and `not-found.ts`.
- **Existing Routes (`src/routes/index.ts`):**
  - `/api/healthz` (`health.ts`)
  - `/api/upload` (`upload.ts`)
  - `/api/scan` (`scan.ts`)
  - `/api/market` & `/api/market/:location` & `/api/market/trades/live` (`market.ts`)
  - `/api/weather` (`weather.ts` — calls Open-Meteo with 3s timeout and calibrated fallback)
  - `/api/community` (`community.ts`)
  - `/api/records` (`records.ts`)
  - `/api/account` (`account.ts` — `scrypt` N=2^17 password hashing, SHA-256 hashed 32-byte Bearer tokens, `account_sessions` table, in-memory IP rate limiter)
  - `/api/voice` (`voice.ts`)
  - `/api/groupbuy` (`groupbuy.ts` — transactional reservations using `pg_advisory_xact_lock`)

### 1.3 Database & Shared Packages (`Cardemom App/lib/*`)
- **Database:** PostgreSQL (Neon in production, optional local JSON fallback in `src/lib/data-store.ts` when `DATABASE_URL` is unset).
- **ORM:** Drizzle ORM (`drizzle-orm ^0.45.2`, `drizzle-kit ^0.31.10`, `pg ^8.20.0`).
- **Existing Schema (`lib/db/src/schema/`):**
  - `community_posts`
  - `farm_records`
  - `accounts`
  - `account_sessions`
  - `buying_reservations`

---

## 2. Current System Limitations & Technical Debt

1. **Synthetic / Hardcoded Market Data (Critical):**
   - `artifacts/api-server/src/routes/market.ts` computes prices deterministically using `Math.sin(dayIndex * 3.14 + ...)` around hardcoded `BASE_RATES` and serves static `trades/live`.
   - `artifacts/mobile/services/marketApi.ts` does **not** call `/api/market` at all — it runs its own client-side `Math.sin(...)` generator and writes simulated prices into `AsyncStorage`.
   - `AppContext.tsx` initializes `marketData` with `MOCK_MARKET_DATA` and `app/(tabs)/index.tsx` + `market.tsx` read `LIVE_TRADES` directly from `mockData.ts`.
2. **No Persistent Historical Market Data:** There are no database tables for markets, commodities, historical price observations, external sources, or audit/verification logs.
3. **No Data Authenticity or Verification Workflow:** Users cannot distinguish verified mandi observations from unverified/stale/estimated data, and there is no admin workflow to submit, verify, or reject market prices.
4. **No Public Developer API Infrastructure:** No API keys, cryptographic key hashing, developer accounts, subscription plans/quotas, per-key rate limiting, or usage analytics exist.
5. **No Forecasting Engine:** Only static seasonal advice text exists; no statistical/time-series forecasting or walk-forward validation exists.
6. **In-Memory Rate Limiting Only:** `account.ts` uses a process-local `Map` (`rateLimit()`), which does not share state across multiple instances (though acceptable for single-instance fallback when Redis is absent).

---

## 3. Proposed API Architecture

Build **Cardamom Market API Platform** as an independently deployable service inside `/Users/keshavkathet/Desktop/Cardemom/cardemom-api-key/` (package `cardamom-market-api`) using a compatible TypeScript + Node.js + Express 5 + PostgreSQL + Drizzle ORM + Zod stack, plus a Python forecasting engine (`forecasting/`) and React/Vite-free or lightweight static/SPA Developer & Admin Portals served cleanly with full API integration.

### Logical Components
1. **Public REST API (`/v1/*`):**
   - Versioned REST endpoints for markets, commodities, latest prices, Nepal & Birtamode prices, international benchmarks, historical time-series, forecasts, data sources, service status, and OpenAPI/Swagger documentation.
   - Standardized JSON envelope (`success`, `data`, `meta`, `pagination`, `timestamp`, `version`).
2. **Developer & API Key Subsystem (`/portal/api/*`):**
   - Developer registration, login/logout, profile management, `scrypt` password hashing, session JWT/cookie or bearer tokens.
   - Cryptographically random API keys (`cm_live_...`, `cm_test_...`), stored exclusively as HMAC/SHA-256 hashes + non-secret prefix, shown once on creation, supporting rotation, revocation, expiration, environment scoping, and quota enforcement.
3. **Market Data & Collection Subsystem (`collectors/` & `/admin/api/*`):**
   - Extensible collector framework (`BaseCollector` with retry, circuit/failure tracking, duplicate detection, provenance metadata, and scheduling).
   - Adapters for official/public Nepal and international agricultural/commodity sources (with strict compliance checks — no CAPTCHA/auth bypassing, no fabricated prices).
   - Manual submission & admin verification workflow (`pending` → `verified` / `rejected`) with immutable `price_history` and `price_verification_logs`.
4. **Forecasting Engine (`forecasting/`):**
   - Python statistical/ML service (`forecasting/engine.py`) analyzing historical series completeness, seasonality, volatility, and running backtested models (ARIMA/SARIMA/Holt-Winters/Ridge-lagged regression depending on sample size and installed libraries, strictly enforcing minimum data thresholds and walk-forward validation without future leakage).
   - Invoked cleanly via CLI/worker job from Node.js and stored in `forecasts` + `forecast_evaluations`.
5. **Developer Portal (`/developer`) & Admin Dashboard (`/admin`):**
   - Served by the standalone platform with real backend API calls (no mocked responses), live interactive API Playground, key management, usage charts/logs, market/price verification, source management, plan/quota assignment, forecast inspection, and system settings.
6. **Existing App Integration (`Cardemom App`):**
   - `Cardemom App/artifacts/api-server` gains a server-to-server `MarketApiClient` (`src/lib/market-api-client.ts`) authenticating with a dedicated server-side `CARDAMOM_MARKET_API_KEY` (never exposed to browser/mobile bundles).
   - Existing `/api/market`, `/api/market/:location`, and `/api/market/trades/live` preserve backward-compatible response shapes while enriching with real `verificationStatus`, `isStale`, `sourceName`, `lastUpdated`, and `forecast` summary, plus explicit fallback/unavailable handling rather than silent fake prices.
   - `Cardemom App/artifacts/mobile/services/marketApi.ts` is updated to call the backend `/api/market` endpoint with offline SQLite/AsyncStorage cache fallback and clear staleness/source indicators in the UI.

---

## 4. Required Database Changes

Create a dedicated PostgreSQL database (`cardamom_market_api`) and separate Drizzle schema & migrations inside `cardemom-api-key/src/database/` so existing `Cardemom App` tables (`accounts`, `account_sessions`, `community_posts`, `farm_records`, `buying_reservations`) remain completely untouched.

### Core Tables (14+ normalized tables)
1. `markets` — market code/slug, name, district, province, country, market_type, latitude/longitude, timezone, is_active.
2. `commodities` — slug, name, category, variety, grade, unit, description, is_active.
3. `market_prices` — latest verified/submitted snapshot references, commodity_id, market_id, min_price, max_price, avg_price, currency, unit, price_date, collected_at, source_id, verification_status, remarks, metadata.
4. `price_history` — **append-only** immutable time-series ledger (never overwritten; unique constraint on `(market_id, commodity_id, price_date, source_id, recorded_hash)` or observation timestamp+source+grade).
5. `data_sources` — source slug, name, type (`official_api`, `public_feed`, `permitted_scrape`, `manual_admin`, `partner`), base_url, country, reliability_score, schedule_cron, is_enabled, last_run_at, last_status.
6. `collection_runs` — execution audit log per collector run (status, records_fetched, records_inserted, duplicates_skipped, error_message, duration_ms).
7. `price_submissions` — incoming unverified/pending submissions from collectors, partners, or admins before verification/promotion.
8. `price_verification_logs` — audit trail of verify/reject/edit actions with admin_id, previous/new values, reason, timestamp.
9. `forecasts` — market_id, commodity_id, horizon_days (`7|15|30|60|90`), target_date, generated_at, predicted_price, lower_bound, upper_bound, confidence_level, model_name, model_version, is_published, metrics_json.
10. `forecast_evaluations` — walk-forward validation metrics (`mae`, `rmse`, `mape`, `sample_size`, `evaluated_at`, `backtest_window`).
11. `api_plans` — slug (`free`, `starter`, `growth`, `enterprise`, `internal`), name, rate_limit_per_min, monthly_quota, allowed_environments, price_monthly_usd, is_active.
12. `api_developers` — id, email, full_name, organization, password_hash, role (`developer`, `admin`, `super_admin`), status (`active`, `suspended`, `pending`), email_verified, plan_id, created_at.
13. `api_keys` — id, developer_id, name, key_prefix, key_hash, environment (`development`, `production`), scopes, rate_limit_override, expires_at, last_used_at, revoked_at, created_at.
14. `api_usage_logs` — request_id, api_key_id, developer_id, method, endpoint, status_code, latency_ms, ip_address, user_agent, created_at.
15. `system_settings` — key, value_json, description, updated_by, updated_at (maintenance mode, default rate limits, cache TTLs, collection intervals).
16. `admin_audit_logs` — actor_id, action, entity_type, entity_id, details_json, ip_address, created_at.

---

## 5. Integration Strategy

1. **Server-to-Server Boundary:** `Cardemom App/artifacts/api-server` acts as a BFF/consumer of `cardamom-market-api` using a dedicated internal `production` API key (`CARDAMOM_MARKET_API_KEY`) configured via server environment variables (`CARDAMOM_MARKET_API_URL`, `CARDAMOM_MARKET_API_KEY`).
2. **Zero Secret Leakage:** Mobile/Web frontend (`Cardemom App/artifacts/mobile`) continues calling `EXPO_PUBLIC_API_BASE_URL/api/market/*` on its own backend — never holding any Market API key.
3. **Resilience & Honesty:**
   - `MarketApiClient` implements timeout (`AbortSignal.timeout`), exponential backoff retry on 5xx/network errors, and short-TTL response cache.
   - If the upstream Market API is unreachable or has no verified records for a terminal, the API and UI explicitly surface `dataStatus: "stale" | "unavailable" | "unverified"` rather than silently presenting synthetic numbers as live prices.

---

## 6. Security Considerations

- **API Key Security:** 256-bit random tokens (`cm_live_<hex>` / `cm_test_<hex>`), stored only as HMAC-SHA256 digests (`API_KEY_PEPPER` + token). Constant-time checks, prefix lookup, revocation & expiry enforcement.
- **Password & Session Security:** `scrypt` (`N=131072, r=8, p=1`) per-user random salt + timing-safe comparison; signed HTTP-only/Bearer JWT or opaque hashed sessions for Developer & Admin authentication; strict RBAC separating `developer` from `admin`.
- **Input & Transport Hardening:** `helmet` security headers, strict CORS allowlists, `1mb` JSON payload limits, Zod schema validation on all inputs, parameterized Drizzle queries (SQL injection safe), sanitized error responses (no stack traces or secrets in production), rate limiting (Redis-backed when configured, sliding-window fallback locally), and immutable audit logging.

---

## 7. Deployment Requirements

- **Independent Runtime:** Standalone Node.js service (`port 4000` default) + background worker (`worker.ts`) + Python forecasting runner.
- **Containers:** Multi-stage `Dockerfile` (Node 22 + Python 3 forecasting environment) and `docker-compose.yml` (PostgreSQL 17, Redis 7, API server, background worker).
- **Environment Templates:** `.env.example` documenting all required secrets and optional integrations.
- **Database Safety:** Versioned SQL migrations + idempotent seed script for initial Nepal & International cardamom markets, commodities, and API plans (without fabricating price observations).

---

## 8. Potential Technical Risks & External Blockers

1. **External Live Price Feeds:** Nepal's cardamom trading hubs (e.g., Birtamode / Nepal Cardamom Entrepreneurs Association / Kalimati FVMDB / MoALD) do not expose a guaranteed public unauthenticated real-time cardamom JSON API. Our architecture must:
   - Inspect real public endpoints (e.g., Kalimati daily price board / World Bank / FAO / Comtrade public endpoints) respectfully without bypassing protections.
   - Clearly log unreachable or unavailable sources and rely on verified manual/partner submissions rather than fabricating fake live prices.
2. **Local Infrastructure Constraints:** `docker` and `redis-server` are not installed in this local macOS environment (`psql` and PostgreSQL 17.9, `node` v24.12.0, `pnpm` 11.5.2, `python3` 3.9.6, and `uv` ARE available). Therefore:
   - Redis caching & rate limiting will use an adapter interface (`RedisCacheStore` + `MemoryCacheStore` fallback) so all features work natively locally AND scale with Redis in Docker/production.
   - Python forecasting dependencies (`numpy`, `pandas`, `statsmodels`, `scikit-learn`) will be managed cleanly in an isolated `.venv` using `uv` / `pip`.
3. **Forecasting Data Sufficiency:** Statistical models cannot produce trustworthy 90-day forecasts on 2 data points. The forecasting engine must enforce minimum observation counts and clearly report `insufficient_data` status when historical observations are sparse, while backtesting reliably once sufficient verified historical data is present.
