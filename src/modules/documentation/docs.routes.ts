import { Router, type Request, type Response } from "express";
import { eq, sql } from "drizzle-orm";
import { marketPrices, markets, priceHistory } from "../../database/schema";
import { getDb } from "../../database";
import { getCache } from "../../utils/cache";
import { sendSuccess } from "../../utils/response";
import { buildOpenApiSpec } from "./openapi";
import { getEnv } from "../../config/env";

const router = Router();

router.get("/status", async (_req: Request, res: Response) => {
  const db = getDb();
  const cache = getCache();
  let dbHealthy = false;
  let activeMarkets = 0;
  let verifiedPrices = 0;
  let historyRecords = 0;
  let latestPriceDate: string | null = null;

  try {
    await db.execute(sql`SELECT 1`);
    dbHealthy = true;
    const [mCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(markets)
      .where(eq(markets.isActive, true));
    const [pCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(marketPrices)
      .where(eq(marketPrices.verificationStatus, "verified"));
    const [hCount] = await db
      .select({
        count: sql<number>`count(*)::int`,
        latestDate: sql<string | null>`max(${priceHistory.priceDate})`,
      })
      .from(priceHistory);
    activeMarkets = mCount?.count ?? 0;
    verifiedPrices = pCount?.count ?? 0;
    historyRecords = hCount?.count ?? 0;
    latestPriceDate = hCount?.latestDate ?? null;
  } catch {
    dbHealthy = false;
  }

  sendSuccess(
    res,
    {
      service: "cardamom-market-api",
      status: dbHealthy ? "operational" : "degraded",
      database: dbHealthy ? "connected" : "disconnected",
      cacheBackend: cache.isRedisConnected() ? "redis" : "memory",
      metrics: {
        activeMarkets,
        verifiedLatestPrices: verifiedPrices,
        historicalObservations: historyRecords,
        latestVerifiedPriceDate: latestPriceDate,
      },
      uptimeSeconds: Math.round(process.uptime()),
    },
    { statusCode: dbHealthy ? 200 : 503 }
  );
});

router.get("/openapi.json", (_req: Request, res: Response) => {
  res.json(buildOpenApiSpec());
});

router.get("/documentation", (_req: Request, res: Response) => {
  const env = getEnv();
  const baseUrl = env.PUBLIC_API_BASE_URL;
  sendSuccess(res, {
    title: "Cardamom Market API v1 Documentation",
    baseUrl,
    swaggerUiUrl: `${env.APP_BASE_URL}/docs`,
    openApiSpecUrl: `${baseUrl}/openapi.json`,
    authentication: {
      methods: [
        "Authorization: Bearer cm_live_<key>",
        "X-API-Key: cm_live_<key>",
      ],
      environments: ["development (cm_test_...)", "production (cm_live_...)"],
    },
    rateLimiting: {
      headers: ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "X-Quota-Limit", "X-Quota-Remaining"],
    },
    examples: {
      curl: `curl -H "Authorization: Bearer YOUR_API_KEY" "${baseUrl}/prices/birtamode"`,
      javascript: `const res = await fetch("${baseUrl}/prices/latest?country=Nepal", {\n  headers: { "X-API-Key": process.env.CARDAMOM_API_KEY }\n});\nconst payload = await res.json();`,
      python: `import os, requests\nres = requests.get(\n    "${baseUrl}/prices/history",\n    params={"market": "birtamode", "limit": 30},\n    headers={"Authorization": f"Bearer {os.environ['CARDAMOM_API_KEY']}"},\n    timeout=10,\n)\nprint(res.json())`,
    },
  });
});

export default router;
