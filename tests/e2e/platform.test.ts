import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { eq, sql } from "drizzle-orm";
import { resetEnvCache } from "../../src/config/env";
import { closeDb, getDb } from "../../src/database";
import { runMigrations } from "../../src/database/migrate";
import { seedReferenceData } from "../../src/database/seed";
import { apiDevelopers, apiKeys, apiPlans, priceHistory } from "../../src/database/schema";
import { createApp } from "../../src/app";
import { closeCache } from "../../src/utils/cache";
import { runForecastJob } from "../../src/jobs/run-forecast";
import type { Express } from "express";

const TEST_DB_URL = "postgresql://localhost:5432/cardamom_market_api_test";

let app: Express;
let adminToken = "";
let devToken = "";
let devApiKey = "";
let devApiKeyId = "";
let devId = "";

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.API_KEY_PEPPER = "e2e-test-pepper-at-least-32-characters-long";
  process.env.SESSION_SECRET = "e2e-test-session-secret-at-least-32-chars";
  process.env.BOOTSTRAP_ADMIN_EMAIL = "admin@test.local";
  process.env.BOOTSTRAP_ADMIN_PASSWORD = "AdminTestPassword#2026";
  process.env.FORECAST_MIN_OBSERVATIONS = "14";
  resetEnvCache();

  await runMigrations();

  // Clean transactional tables in isolated test DB before seeding
  const db = getDb();
  await db.execute(sql`
    TRUNCATE TABLE
      admin_audit_logs,
      api_usage_logs,
      price_verification_logs,
      price_history,
      market_prices,
      price_submissions,
      forecasts,
      forecast_evaluations,
      collection_runs,
      api_keys,
      developer_sessions,
      api_developers
    CASCADE;
  `);
  await db.execute(sql`DELETE FROM markets WHERE code = 'dhankuta-test';`);

  await seedReferenceData();
  app = createApp();
});

afterAll(async () => {
  await closeCache();
  await closeDb();
});

describe("End-to-End Platform Workflows & Security Verification", () => {
  it("exposes healthy /v1/status and OpenAPI documentation", async () => {
    const statusRes = await request(app).get("/v1/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.success).toBe(true);
    expect(statusRes.body.data.status).toBe("operational");
    expect(statusRes.body.data.metrics.activeMarkets).toBeGreaterThanOrEqual(9);

    const docsRes = await request(app).get("/v1/documentation");
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.data.examples.curl).toBeTruthy();

    const specRes = await request(app).get("/v1/openapi.json");
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe("3.1.0");
  });

  it("1-3. developer registers, logs in, and generates an API key", async () => {
    const reg = await request(app).post("/portal/api/auth/register").send({
      email: "dev@example.com",
      password: "DevStrongPassword#2026",
      fullName: "Test Developer",
      organization: "Cardamom Labs",
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.role).toBe("developer");
    devId = reg.body.data.user.id;

    const login = await request(app).post("/portal/api/auth/login").send({
      email: "dev@example.com",
      password: "DevStrongPassword#2026",
    });
    expect(login.status).toBe(200);
    devToken = login.body.data.token;

    const keyRes = await request(app)
      .post("/portal/api/keys")
      .set("Authorization", `Bearer ${devToken}`)
      .send({ name: "Primary Test Key", environment: "production", expiresInDays: 30 });

    expect(keyRes.status).toBe(201);
    expect(keyRes.body.data.rawKey).toMatch(/^cm_live_[a-f0-9]{48}$/);
    devApiKey = keyRes.body.data.rawKey;
    devApiKeyId = keyRes.body.data.id;

    // Verify raw key is NOT stored in DB
    const db = getDb();
    const [stored] = await db.select().from(apiKeys).where(eq(apiKeys.id, devApiKeyId));
    expect(stored.keyHash).not.toBe(devApiKey);
    expect(stored.keyHash).not.toContain("cm_live_");
  });

  it("blocks privilege escalation (developer cannot access /admin/api/*)", async () => {
    const res = await request(app)
      .get("/admin/api/overview")
      .set("Authorization", `Bearer ${devToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ADMIN_ONLY");
  });

  it("rejects missing, malformed, and unknown API keys", async () => {
    const missing = await request(app).get("/v1/markets");
    expect(missing.status).toBe(401);

    const badFormat = await request(app)
      .get("/v1/markets")
      .set("X-API-Key", "invalid_key_123");
    expect(badFormat.status).toBe(401);

    const unknown = await request(app)
      .get("/v1/markets")
      .set("Authorization", `Bearer cm_live_${"a".repeat(48)}`);
    expect(unknown.status).toBe(401);
  });

  it("4-6. authenticates request, returns market data, and records usage", async () => {
    const res = await request(app)
      .get("/v1/markets")
      .set("Authorization", `Bearer ${devApiKey}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.some((m: { code: string }) => m.code === "birtamode")).toBe(true);
    expect(res.headers["x-ratelimit-limit"]).toBeDefined();
    expect(res.headers["x-quota-remaining"]).toBeDefined();

    // Give async usage logger a brief moment to persist
    await new Promise((r) => setTimeout(r, 150));

    const usageRes = await request(app)
      .get("/portal/api/usage")
      .set("Authorization", `Bearer ${devToken}`);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.data.totalRequests).toBeGreaterThanOrEqual(1);
  });

  it("handles SQL injection-like query strings safely", async () => {
    const res = await request(app)
      .get("/v1/markets?country=' OR '1'='1")
      .set("X-API-Key", devApiKey);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it("10-14. admin creates market, submits & verifies prices, and preserves immutable history", async () => {
    const adminLogin = await request(app).post("/portal/api/auth/login").send({
      email: "admin@test.local",
      password: "AdminTestPassword#2026",
    });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.data.token;

    const newMarket = await request(app)
      .post("/admin/api/markets")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        code: "dhankuta-test",
        name: "Dhankuta Test Mandi",
        district: "Dhankuta",
        province: "Koshi Province",
        country: "Nepal",
        currency: "NPR",
        marketType: "wholesale",
      });
    expect(newMarket.status).toBe(201);

    // Submit pending (unverified) price — must NOT appear on public API yet
    const pendingSub = await request(app)
      .post("/admin/api/prices/manual")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        marketCode: "birtamode",
        commodityCode: "large-cardamom-ramsey-grade-a",
        minPrice: 2560,
        maxPrice: 2640,
        avgPrice: 2600,
        currency: "NPR",
        unit: "kg",
        priceDate: "2026-12-20",
        autoVerify: false,
      });
    expect(pendingSub.status).toBe(201);

    const beforeVerify = await request(app)
      .get("/v1/prices/birtamode")
      .set("X-API-Key", devApiKey);
    expect(beforeVerify.status).toBe(200);
    expect(beforeVerify.body.data).toHaveLength(0);

    // Admin verifies submission
    const verifyRes = await request(app)
      .post(`/admin/api/prices/submissions/${pendingSub.body.data.submissionId}/verify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Confirmed with mandi desk" });
    expect(verifyRes.status).toBe(200);

    const afterVerify = await request(app)
      .get("/v1/prices/birtamode")
      .set("X-API-Key", devApiKey);
    expect(afterVerify.status).toBe(200);
    expect(afterVerify.body.data).toHaveLength(1);
    expect(afterVerify.body.data[0].price.avg).toBe(2600);
    expect(afterVerify.body.data[0].verificationStatus).toBe("verified");

    // Append-only correction preserves original row
    const originalHistoryId = verifyRes.body.data.historyRow.id;
    const correctionRes = await request(app)
      .patch(`/admin/api/prices/history/${originalHistoryId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        minPrice: 2570,
        maxPrice: 2650,
        avgPrice: 2610,
        reason: "Corrected afternoon closing rate",
      });
    expect(correctionRes.status).toBe(200);

    const db = getDb();
    const allHist = await db.select().from(priceHistory);
    expect(allHist.length).toBe(2);
    expect(allHist.some((h) => Number(h.avgPrice) === 2600)).toBe(true);
    expect(allHist.some((h) => Number(h.avgPrice) === 2610 && h.supersedesHistoryId === originalHistoryId)).toBe(true);
  });

  it("15. forecasting engine produces valid backtested forecasts once sufficient history exists", async () => {
    // Seed 20 verified historical days in test DB for birtamode
    for (let d = 1; d <= 20; d += 1) {
      const dateStr = `2026-11-${String(d).padStart(2, "0")}`;
      const price = 2500 + d * 4 + (d % 3) * 5;
      const res = await request(app)
        .post("/admin/api/prices/manual")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          marketCode: "birtamode",
          commodityCode: "large-cardamom-ramsey-grade-a",
          minPrice: price - 20,
          maxPrice: price + 20,
          avgPrice: price,
          currency: "NPR",
          unit: "kg",
          priceDate: dateStr,
          autoVerify: true,
        });
      expect(res.status).toBe(201);
    }

    const summary = await runForecastJob();
    expect(summary.seriesForecasted).toBeGreaterThanOrEqual(1);
    expect(summary.forecastsCreated).toBeGreaterThanOrEqual(5);

    const fcRes = await request(app)
      .get("/v1/forecasts?market=birtamode&horizon=30")
      .set("X-API-Key", devApiKey);
    expect(fcRes.status).toBe(200);
    expect(fcRes.body.data.length).toBeGreaterThanOrEqual(1);
    const fc = fcRes.body.data[0];
    expect(fc.isModelForecast).toBe(true);
    expect(fc.horizonDays).toBe(30);
    expect(fc.confidenceInterval.upperBound).toBeGreaterThanOrEqual(fc.predictedPrice);
  });

  it("7. enforces per-key rate limits cleanly", async () => {
    const db = getDb();
    await db.update(apiKeys).set({ rateLimitPerMinOverride: 2 }).where(eq(apiKeys.id, devApiKeyId));

    const r1 = await request(app).get("/v1/commodities").set("X-API-Key", devApiKey);
    const r2 = await request(app).get("/v1/commodities").set("X-API-Key", devApiKey);
    const r3 = await request(app).get("/v1/commodities").set("X-API-Key", devApiKey);

    expect([r1.status, r2.status, r3.status]).toContain(429);
    await db.update(apiKeys).set({ rateLimitPerMinOverride: null }).where(eq(apiKeys.id, devApiKeyId));
  });

  it("8-9. rejects expired and revoked API keys", async () => {
    // Test expired key
    const expiredCreate = await request(app)
      .post("/portal/api/keys")
      .set("Authorization", `Bearer ${devToken}`)
      .send({ name: "Soon Expired Key", environment: "development", expiresInDays: 1 });
    expect(expiredCreate.status).toBe(201);
    const expiredRaw = expiredCreate.body.data.rawKey;
    const expiredId = expiredCreate.body.data.id;

    const db = getDb();
    await db
      .update(apiKeys)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(apiKeys.id, expiredId));

    const expiredRes = await request(app).get("/v1/markets").set("X-API-Key", expiredRaw);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe("API_KEY_EXPIRED");

    // Revoke primary key and verify immediate rejection
    const revokeRes = await request(app)
      .post(`/portal/api/keys/${devApiKeyId}/revoke`)
      .set("Authorization", `Bearer ${devToken}`)
      .send({ reason: "End of test" });
    expect(revokeRes.status).toBe(200);

    const revokedUse = await request(app).get("/v1/markets").set("X-API-Key", devApiKey);
    expect(revokedUse.status).toBe(401);
    expect(revokedUse.body.error.code).toBe("API_KEY_REVOKED");

    // Verify admin can assign plans to developers cleanly
    const [starterPlan] = await db.select().from(apiPlans).where(eq(apiPlans.code, "starter"));
    const assignRes = await request(app)
      .patch(`/admin/api/developers/${devId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ planId: starterPlan.id });
    expect(assignRes.status).toBe(200);
    const [updatedDev] = await db.select().from(apiDevelopers).where(eq(apiDevelopers.id, devId));
    expect(updatedDev.planId).toBe(starterPlan.id);
  });
});
