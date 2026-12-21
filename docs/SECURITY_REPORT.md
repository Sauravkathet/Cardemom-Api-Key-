# Security Implementation Report

## Controls Implemented & Verified

1. **API Key Security**
   - Cryptographically secure 24-byte random secret with explicit environment prefix (`cm_live_` / `cm_test_`).
   - Raw keys are displayed **once** at creation/rotation and never stored in PostgreSQL.
   - Only HMAC-SHA256 digests (`API_KEY_PEPPER`) and a short non-secret prefix are persisted.
   - Revocation (`revoked_at`) and expiration (`expires_at`) are enforced on every request (verified by E2E tests).

2. **Authentication, Password Storage & RBAC**
   - Passwords hashed with `scrypt` (`N=2^15, r=8, p=1`) and per-user 16-byte random salt; verified via `timingSafeEqual`.
   - Opaque 32-byte session tokens stored only as HMAC-SHA256 digests (`SESSION_SECRET`) with `HttpOnly`, `SameSite=Lax`, and `Secure` (production) cookies.
   - Strict RBAC separating `developer` and `admin` roles. Non-admin access to `/admin/api/*` returns `403 ADMIN_ONLY` (verified by E2E tests).

3. **Input Validation & Injection Protection**
   - All request bodies and query parameters validated via `zod`.
   - All database queries use Drizzle ORM parameterized builders (SQL injection attempt verified harmless in E2E tests).
   - JSON payload size capped at `1mb`.

4. **Rate Limiting, Quotas & Abuse Monitoring**
   - Per-key sliding-window rate limits returning `X-RateLimit-*` headers and `429 RATE_LIMIT_EXCEEDED` when exceeded (verified by E2E tests).
   - Monthly UTC quota checks returning `X-Quota-*` headers and `429 MONTHLY_QUOTA_EXCEEDED`.
   - IP-based rate limiting on auth endpoints (`/portal/api/auth/*`).
   - Admin suspicious traffic monitor flags IPs with ≥3 `401`/`403`/`429` responses in 24h.

5. **Headers, CORS & Error Sanitization**
   - `helmet` security headers and configurable `CORS_ORIGINS`.
   - Centralized error handler never leaks stack traces, database errors, or credentials to clients.
   - `pino` redacts `Authorization`, `X-API-Key`, `Cookie`, `passwordHash`, `keyHash`, and `apiKey`.

6. **Auditability & Data Authenticity**
   - Immutable append-only `price_history` with `supersedes_history_id` revisions.
   - `price_verification_logs` and `admin_audit_logs` record all verification and administrative mutations.
   - Unverified collector/partner submissions cannot leak into `/v1/prices/*` (verified by E2E tests).
