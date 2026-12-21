import { beforeAll, describe, expect, it } from "vitest";
import {
  generateApiKey,
  generateSessionToken,
  hashApiKey,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "../../src/utils/crypto";
import { priceObservationInputSchema } from "../../src/modules/prices/price-ingestion.service";
import { buildPagination } from "../../src/utils/response";
import { resetEnvCache } from "../../src/config/env";

beforeAll(() => {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = "postgresql://localhost:5432/cardamom_market_api_test";
  process.env.API_KEY_PEPPER = "unit-test-pepper-at-least-32-characters-long";
  process.env.SESSION_SECRET = "unit-test-session-secret-at-least-32-chars";
  resetEnvCache();
});

describe("API key & crypto utilities", () => {
  it("generates distinct production and development keys with HMAC hashes", () => {
    const prod = generateApiKey("production");
    const dev = generateApiKey("development");

    expect(prod.rawKey).toMatch(/^cm_live_[a-f0-9]{48}$/);
    expect(dev.rawKey).toMatch(/^cm_test_[a-f0-9]{48}$/);
    expect(prod.keyPrefix).toBe(prod.rawKey.slice(0, 16));
    expect(prod.keyHash).not.toBe(prod.rawKey);
    expect(prod.keyHash).toBe(hashApiKey(prod.rawKey));
    expect(prod.keyHash).not.toBe(dev.keyHash);
  });

  it("hashes and verifies passwords with scrypt timing-safe comparison", async () => {
    const hash = await hashPassword("StrongCardamom#2026");
    expect(hash).not.toContain("StrongCardamom");
    expect(await verifyPassword("StrongCardamom#2026", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword#2026", hash)).toBe(false);
    expect(await verifyPassword("anything", "malformed")).toBe(false);
  });

  it("generates and digests session tokens deterministically", () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSessionToken(token)).toBe(hashSessionToken(token));
    expect(hashSessionToken(token)).not.toBe(token);
  });
});

describe("Price observation validation", () => {
  it("accepts valid price observations", () => {
    const parsed = priceObservationInputSchema.safeParse({
      marketCode: "birtamode",
      commodityCode: "large-cardamom-ramsey-grade-a",
      minPrice: 2550,
      maxPrice: 2650,
      avgPrice: 2600,
      currency: "NPR",
      unit: "kg",
      priceDate: "2026-12-20",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects observations where minPrice > maxPrice or avgPrice out of bounds", () => {
    const badBounds = priceObservationInputSchema.safeParse({
      marketCode: "birtamode",
      commodityCode: "large-cardamom-ramsey-grade-a",
      minPrice: 2700,
      maxPrice: 2600,
      avgPrice: 2650,
      priceDate: "2026-12-20",
    });
    expect(badBounds.success).toBe(false);

    const badAvg = priceObservationInputSchema.safeParse({
      marketCode: "birtamode",
      commodityCode: "large-cardamom-ramsey-grade-a",
      minPrice: 2500,
      maxPrice: 2600,
      avgPrice: 2800,
      priceDate: "2026-12-20",
    });
    expect(badAvg.success).toBe(false);
  });

  it("rejects invalid date formats and missing market/commodity identifiers", () => {
    const res = priceObservationInputSchema.safeParse({
      minPrice: 2500,
      maxPrice: 2600,
      avgPrice: 2550,
      priceDate: "20-12-2026",
    });
    expect(res.success).toBe(false);
  });
});

describe("Pagination helper", () => {
  it("computes accurate page metadata", () => {
    const p = buildPagination(2, 10, 25);
    expect(p).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNext: true,
      hasPrev: true,
    });
  });
});
