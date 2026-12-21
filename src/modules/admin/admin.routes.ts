import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  adminAuditLogs,
  apiDevelopers,
  apiKeys,
  apiPlans,
  apiUsageLogs,
  collectionRuns,
  commodities,
  dataSources,
  forecastEvaluations,
  forecasts,
  marketPrices,
  markets,
  priceHistory,
  priceSubmissions,
  priceVerificationLogs,
  systemSettings,
} from "../../database/schema";
import { getDb } from "../../database";
import { requireAdmin, type SessionUser } from "../../middleware/session-auth";
import { sendSuccess } from "../../utils/response";
import { conflict, notFound } from "../../utils/errors";
import {
  createPriceCorrection,
  ingestPriceObservation,
  priceObservationInputSchema,
  rejectSubmission,
  verifySubmission,
} from "../prices/price-ingestion.service";
import { runAllCollectors } from "../../../collectors/runner";
import { getCache } from "../../utils/cache";
import { runForecastJob } from "../../jobs/run-forecast";

const router = Router();

router.use(requireAdmin);

async function audit(
  res: Response,
  req: Request,
  action: string,
  entityType: string,
  entityId: string | null,
  detailsJson: Record<string, unknown>
) {
  const user = res.locals.sessionUser as SessionUser | undefined;
  const db = getDb();
  await db.insert(adminAuditLogs).values({
    actorId: user?.id ?? null,
    action,
    entityType,
    entityId,
    detailsJson,
    ipAddress: req.ip ?? null,
  });
}

// 1. Overview
router.get("/overview", async (_req: Request, res: Response) => {
  const db = getDb();
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  const [marketCounts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${markets.isActive})::int`,
    })
    .from(markets);

  const [submissionCounts] = await db
    .select({
      pending: sql<number>`count(*) filter (where ${priceSubmissions.verificationStatus} = 'pending')::int`,
      verified: sql<number>`count(*) filter (where ${priceSubmissions.verificationStatus} = 'verified')::int`,
      rejected: sql<number>`count(*) filter (where ${priceSubmissions.verificationStatus} = 'rejected')::int`,
    })
    .from(priceSubmissions);

  const [historyCount] = await db
    .select({
      total: sql<number>`count(*)::int`,
      latestPriceDate: sql<string | null>`max(${priceHistory.priceDate})`,
    })
    .from(priceHistory);

  const [devCounts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${apiDevelopers.status} = 'active')::int`,
    })
    .from(apiDevelopers);

  const [keyCounts] = await db
    .select({
      active: sql<number>`count(*) filter (where ${apiKeys.revokedAt} is null)::int`,
      revoked: sql<number>`count(*) filter (where ${apiKeys.revokedAt} is not null)::int`,
    })
    .from(apiKeys);

  const [usageCounts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      today: sql<number>`count(*) filter (where ${apiUsageLogs.createdAt} >= ${todayStart})::int`,
      errorsToday: sql<number>`count(*) filter (where ${apiUsageLogs.createdAt} >= ${todayStart} and ${apiUsageLogs.statusCode} >= 400)::int`,
    })
    .from(apiUsageLogs);

  const [forecastCounts] = await db
    .select({
      active: sql<number>`count(*) filter (where ${forecasts.status} = 'active')::int`,
      published: sql<number>`count(*) filter (where ${forecasts.status} = 'active' and ${forecasts.isPublished})::int`,
    })
    .from(forecasts);

  const sources = await db
    .select({
      code: dataSources.code,
      name: dataSources.name,
      isEnabled: dataSources.isEnabled,
      lastStatus: dataSources.lastStatus,
      lastRunAt: dataSources.lastRunAt,
      reliabilityScore: dataSources.reliabilityScore,
    })
    .from(dataSources)
    .orderBy(asc(dataSources.name));

  const latestPrices = await db
    .select({
      marketCode: markets.code,
      marketName: markets.name,
      commodityName: commodities.name,
      avgPrice: marketPrices.avgPrice,
      currency: marketPrices.currency,
      priceDate: marketPrices.priceDate,
      updatedAt: marketPrices.updatedAt,
    })
    .from(marketPrices)
    .innerJoin(markets, eq(marketPrices.marketId, markets.id))
    .innerJoin(commodities, eq(marketPrices.commodityId, commodities.id))
    .orderBy(desc(marketPrices.updatedAt))
    .limit(8);

  sendSuccess(res, {
    markets: marketCounts,
    prices: {
      totalHistoryRecords: historyCount?.total ?? 0,
      latestPriceDate: historyCount?.latestPriceDate ?? null,
      submissions: submissionCounts,
    },
    developers: devCounts,
    apiKeys: keyCounts,
    apiUsage: usageCounts,
    forecasts: forecastCounts,
    sources: sources.map((s) => ({ ...s, reliabilityScore: Number(s.reliabilityScore) })),
    latestPrices: latestPrices.map((p) => ({ ...p, avgPrice: Number(p.avgPrice) })),
  });
});

// 2. Market & Commodity Management
const marketUpsertSchema = z.object({
  code: z.string().trim().min(2).max(64).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(160),
  nameNe: z.string().trim().max(160).optional(),
  district: z.string().trim().min(2).max(100),
  province: z.string().trim().min(2).max(100),
  country: z.string().trim().min(2).max(80).default("Nepal"),
  marketType: z.enum(["wholesale", "export_hub", "auction", "retail", "international_benchmark"]).default("wholesale"),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  timezone: z.string().trim().min(2).max(64).default("Asia/Kathmandu"),
  currency: z.string().trim().min(3).max(8).default("NPR"),
  description: z.string().max(500).optional(),
  isActive: z.boolean().default(true),
});

router.get("/markets", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db.select().from(markets).orderBy(asc(markets.country), asc(markets.name));
  sendSuccess(res, rows);
});

router.post("/markets", async (req: Request, res: Response) => {
  const input = marketUpsertSchema.parse(req.body);
  const db = getDb();
  const [existing] = await db.select({ id: markets.id }).from(markets).where(eq(markets.code, input.code));
  if (existing) throw conflict(`Market code '${input.code}' already exists`, "MARKET_EXISTS");

  const [created] = await db
    .insert(markets)
    .values({
      ...input,
      latitude: input.latitude !== undefined ? input.latitude.toFixed(6) : null,
      longitude: input.longitude !== undefined ? input.longitude.toFixed(6) : null,
    })
    .returning();

  await audit(res, req, "market.create", "market", created.id, { code: created.code });
  await getCache().delPattern("prices:");
  sendSuccess(res, created, { statusCode: 201 });
});

router.patch("/markets/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = marketUpsertSchema.partial().omit({ code: true }).parse(req.body);
  const db = getDb();

  const [updated] = await db
    .update(markets)
    .set({
      ...input,
      latitude: input.latitude !== undefined ? input.latitude.toFixed(6) : undefined,
      longitude: input.longitude !== undefined ? input.longitude.toFixed(6) : undefined,
      updatedAt: new Date(),
    })
    .where(eq(markets.id, id))
    .returning();

  if (!updated) throw notFound("Market not found", "MARKET_NOT_FOUND");
  await audit(res, req, "market.update", "market", id, input as Record<string, unknown>);
  await getCache().delPattern("prices:");
  sendSuccess(res, updated);
});

const commoditySchema = z.object({
  code: z.string().trim().min(2).max(100).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(80).default("Large Cardamom"),
  variety: z.string().trim().min(2).max(80),
  grade: z.string().trim().min(1).max(64),
  unit: z.string().trim().min(1).max(32).default("kg"),
  description: z.string().max(500).optional(),
  isActive: z.boolean().default(true),
});

router.get("/commodities", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db.select().from(commodities).orderBy(asc(commodities.name));
  sendSuccess(res, rows);
});

router.post("/commodities", async (req: Request, res: Response) => {
  const input = commoditySchema.parse(req.body);
  const db = getDb();
  const [existing] = await db.select({ id: commodities.id }).from(commodities).where(eq(commodities.code, input.code));
  if (existing) throw conflict(`Commodity code '${input.code}' already exists`, "COMMODITY_EXISTS");

  const [created] = await db.insert(commodities).values(input).returning();
  await audit(res, req, "commodity.create", "commodity", created.id, { code: created.code });
  sendSuccess(res, created, { statusCode: 201 });
});

router.patch("/commodities/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = commoditySchema.partial().omit({ code: true }).parse(req.body);
  const db = getDb();
  const [updated] = await db
    .update(commodities)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(commodities.id, id))
    .returning();
  if (!updated) throw notFound("Commodity not found", "COMMODITY_NOT_FOUND");
  await audit(res, req, "commodity.update", "commodity", id, input as Record<string, unknown>);
  sendSuccess(res, updated);
});

// 3. Price Management & Verification
router.get("/prices/submissions", async (req: Request, res: Response) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const db = getDb();

  const rows = await db
    .select({
      id: priceSubmissions.id,
      marketCode: markets.code,
      marketName: markets.name,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      sourceCode: dataSources.code,
      sourceName: dataSources.name,
      minPrice: priceSubmissions.minPrice,
      maxPrice: priceSubmissions.maxPrice,
      avgPrice: priceSubmissions.avgPrice,
      currency: priceSubmissions.currency,
      unit: priceSubmissions.unit,
      priceDate: priceSubmissions.priceDate,
      collectedAt: priceSubmissions.collectedAt,
      verificationStatus: priceSubmissions.verificationStatus,
      submissionChannel: priceSubmissions.submissionChannel,
      volumeKg: priceSubmissions.volumeKg,
      remarks: priceSubmissions.remarks,
      verifiedAt: priceSubmissions.verifiedAt,
      createdAt: priceSubmissions.createdAt,
    })
    .from(priceSubmissions)
    .innerJoin(markets, eq(priceSubmissions.marketId, markets.id))
    .innerJoin(commodities, eq(priceSubmissions.commodityId, commodities.id))
    .innerJoin(dataSources, eq(priceSubmissions.sourceId, dataSources.id))
    .where(status ? eq(priceSubmissions.verificationStatus, status) : undefined)
    .orderBy(desc(priceSubmissions.createdAt))
    .limit(150);

  sendSuccess(
    res,
    rows.map((r) => ({
      ...r,
      minPrice: Number(r.minPrice),
      maxPrice: Number(r.maxPrice),
      avgPrice: Number(r.avgPrice),
      volumeKg: r.volumeKg ? Number(r.volumeKg) : null,
    }))
  );
});

router.post("/prices/manual", async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const body = priceObservationInputSchema.parse({
    ...req.body,
    sourceCode: req.body?.sourceCode ?? "manual-admin",
    submissionChannel: "manual_admin",
  });
  const outcome = await ingestPriceObservation(body, user.id);
  await audit(res, req, "price.manual_submit", "price_submission", outcome.submissionId, body as unknown as Record<string, unknown>);
  sendSuccess(res, outcome, { statusCode: outcome.status === "inserted" ? 201 : 200 });
});

router.post("/prices/submissions/:id/verify", async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim() : "Verified by administrator";
  const outcome = await verifySubmission(String(req.params.id), user.id, reason);
  await audit(res, req, "price.verify", "price_submission", String(req.params.id), { reason });
  sendSuccess(res, outcome);
});

router.post("/prices/submissions/:id/reject", async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const reason = String(req.body?.reason ?? "");
  const updated = await rejectSubmission(String(req.params.id), user.id, reason);
  await audit(res, req, "price.reject", "price_submission", String(req.params.id), { reason });
  sendSuccess(res, updated);
});

router.get("/prices/history", async (req: Request, res: Response) => {
  const market = typeof req.query.market === "string" ? req.query.market : undefined;
  const db = getDb();
  const rows = await db
    .select({
      id: priceHistory.id,
      marketCode: markets.code,
      marketName: markets.name,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      sourceCode: dataSources.code,
      minPrice: priceHistory.minPrice,
      maxPrice: priceHistory.maxPrice,
      avgPrice: priceHistory.avgPrice,
      currency: priceHistory.currency,
      unit: priceHistory.unit,
      priceDate: priceHistory.priceDate,
      supersedesHistoryId: priceHistory.supersedesHistoryId,
      remarks: priceHistory.remarks,
      recordedAt: priceHistory.recordedAt,
    })
    .from(priceHistory)
    .innerJoin(markets, eq(priceHistory.marketId, markets.id))
    .innerJoin(commodities, eq(priceHistory.commodityId, commodities.id))
    .innerJoin(dataSources, eq(priceHistory.sourceId, dataSources.id))
    .where(market ? eq(markets.code, market) : undefined)
    .orderBy(desc(priceHistory.priceDate), desc(priceHistory.recordedAt))
    .limit(200);

  sendSuccess(
    res,
    rows.map((r) => ({
      ...r,
      minPrice: Number(r.minPrice),
      maxPrice: Number(r.maxPrice),
      avgPrice: Number(r.avgPrice),
    }))
  );
});

router.patch("/prices/history/:id", async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const input = z
    .object({
      minPrice: z.coerce.number().positive(),
      maxPrice: z.coerce.number().positive(),
      avgPrice: z.coerce.number().positive(),
      reason: z.string().trim().min(3).max(500),
    })
    .parse(req.body);

  const revised = await createPriceCorrection(String(req.params.id), user.id, input);
  await audit(res, req, "price.correct", "price_history", revised.id, input);
  sendSuccess(res, revised);
});

router.get("/prices/verification-logs", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: priceVerificationLogs.id,
      submissionId: priceVerificationLogs.submissionId,
      historyId: priceVerificationLogs.historyId,
      actorEmail: apiDevelopers.email,
      action: priceVerificationLogs.action,
      previousValuesJson: priceVerificationLogs.previousValuesJson,
      newValuesJson: priceVerificationLogs.newValuesJson,
      reason: priceVerificationLogs.reason,
      createdAt: priceVerificationLogs.createdAt,
    })
    .from(priceVerificationLogs)
    .leftJoin(apiDevelopers, eq(priceVerificationLogs.actorId, apiDevelopers.id))
    .orderBy(desc(priceVerificationLogs.createdAt))
    .limit(100);
  sendSuccess(res, rows);
});

router.get("/prices/compare", async (req: Request, res: Response) => {
  const commodityCode = typeof req.query.commodity === "string" ? req.query.commodity : undefined;
  const db = getDb();
  const rows = await db
    .select({
      marketCode: markets.code,
      marketName: markets.name,
      country: markets.country,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      avgPrice: marketPrices.avgPrice,
      currency: marketPrices.currency,
      priceDate: marketPrices.priceDate,
    })
    .from(marketPrices)
    .innerJoin(markets, eq(marketPrices.marketId, markets.id))
    .innerJoin(commodities, eq(marketPrices.commodityId, commodities.id))
    .where(commodityCode ? eq(commodities.code, commodityCode) : undefined)
    .orderBy(asc(commodities.code), desc(marketPrices.avgPrice));

  sendSuccess(res, rows.map((r) => ({ ...r, avgPrice: Number(r.avgPrice) })));
});

// 4. Data Source Management
const sourceCreateSchema = z.object({
  code: z.string().trim().min(2).max(64).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(160),
  sourceType: z.enum(["official_api", "public_feed", "permitted_scrape", "manual_admin", "partner"]),
  country: z.string().trim().min(2).max(64).default("Nepal"),
  baseUrl: z.string().url().nullable().optional(),
  accessPolicyNote: z.string().max(500).optional(),
  scheduleCron: z.string().trim().max(64).default("0 * * * *"),
  isEnabled: z.boolean().default(true),
});

router.get("/sources", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db.select().from(dataSources).orderBy(asc(dataSources.name));
  sendSuccess(res, rows.map((r) => ({ ...r, reliabilityScore: Number(r.reliabilityScore) })));
});

router.post("/sources", async (req: Request, res: Response) => {
  const input = sourceCreateSchema.parse(req.body);
  const db = getDb();
  const [created] = await db.insert(dataSources).values(input).returning();
  await audit(res, req, "source.create", "data_source", created.id, { code: created.code });
  sendSuccess(res, created, { statusCode: 201 });
});

router.patch("/sources/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = sourceCreateSchema.partial().omit({ code: true }).parse(req.body);
  const db = getDb();
  const [updated] = await db
    .update(dataSources)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(dataSources.id, id))
    .returning();
  if (!updated) throw notFound("Data source not found", "SOURCE_NOT_FOUND");
  await audit(res, req, "source.update", "data_source", id, input as Record<string, unknown>);
  sendSuccess(res, updated);
});

router.post("/sources/:code/run", async (req: Request, res: Response) => {
  const code = String(req.params.code);
  const results = await runAllCollectors({ sourceCode: code === "all" ? undefined : code });
  await audit(res, req, "source.run", "data_source", code, { results });
  sendSuccess(res, results);
});

router.get("/sources/runs", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: collectionRuns.id,
      sourceCode: dataSources.code,
      sourceName: dataSources.name,
      status: collectionRuns.status,
      recordsFetched: collectionRuns.recordsFetched,
      recordsInserted: collectionRuns.recordsInserted,
      duplicatesSkipped: collectionRuns.duplicatesSkipped,
      errorMessage: collectionRuns.errorMessage,
      durationMs: collectionRuns.durationMs,
      startedAt: collectionRuns.startedAt,
      finishedAt: collectionRuns.finishedAt,
    })
    .from(collectionRuns)
    .innerJoin(dataSources, eq(collectionRuns.sourceId, dataSources.id))
    .orderBy(desc(collectionRuns.startedAt))
    .limit(50);
  sendSuccess(res, rows);
});

// 5. Developer & API Key Management
router.get("/developers", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: apiDevelopers.id,
      email: apiDevelopers.email,
      fullName: apiDevelopers.fullName,
      organization: apiDevelopers.organization,
      role: apiDevelopers.role,
      status: apiDevelopers.status,
      emailVerified: apiDevelopers.emailVerified,
      planId: apiDevelopers.planId,
      planCode: apiPlans.code,
      planName: apiPlans.name,
      createdAt: apiDevelopers.createdAt,
    })
    .from(apiDevelopers)
    .leftJoin(apiPlans, eq(apiDevelopers.planId, apiPlans.id))
    .orderBy(desc(apiDevelopers.createdAt));

  sendSuccess(res, rows);
});

router.patch("/developers/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = z
    .object({
      status: z.enum(["active", "suspended", "pending"]).optional(),
      role: z.enum(["developer", "admin"]).optional(),
      planId: z.string().uuid().optional(),
      emailVerified: z.boolean().optional(),
    })
    .parse(req.body);
  const db = getDb();
  const [updated] = await db
    .update(apiDevelopers)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(apiDevelopers.id, id))
    .returning({
      id: apiDevelopers.id,
      email: apiDevelopers.email,
      role: apiDevelopers.role,
      status: apiDevelopers.status,
      planId: apiDevelopers.planId,
    });
  if (!updated) throw notFound("Developer not found", "DEVELOPER_NOT_FOUND");
  await audit(res, req, "developer.update", "api_developer", id, input);
  sendSuccess(res, updated);
});

router.get("/keys", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      environment: apiKeys.environment,
      scopes: apiKeys.scopes,
      expiresAt: apiKeys.expiresAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
      revokeReason: apiKeys.revokeReason,
      createdAt: apiKeys.createdAt,
      developerId: apiDevelopers.id,
      developerEmail: apiDevelopers.email,
    })
    .from(apiKeys)
    .innerJoin(apiDevelopers, eq(apiKeys.developerId, apiDevelopers.id))
    .orderBy(desc(apiKeys.createdAt));
  sendSuccess(res, rows);
});

router.post("/keys/:id/revoke", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim() : "Revoked by administrator";
  const db = getDb();
  const [updated] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date(), revokeReason: reason })
    .where(eq(apiKeys.id, id))
    .returning({ id: apiKeys.id, revokedAt: apiKeys.revokedAt, revokeReason: apiKeys.revokeReason });
  if (!updated) throw notFound("API key not found", "KEY_NOT_FOUND");
  await audit(res, req, "api_key.admin_revoke", "api_key", id, { reason });
  sendSuccess(res, updated);
});

router.get("/traffic", async (_req: Request, res: Response) => {
  const db = getDb();
  const last24h = new Date(Date.now() - 24 * 3600_000);

  const recentLogs = await db
    .select({
      id: apiUsageLogs.id,
      method: apiUsageLogs.method,
      path: apiUsageLogs.path,
      statusCode: apiUsageLogs.statusCode,
      latencyMs: apiUsageLogs.latencyMs,
      ipAddress: apiUsageLogs.ipAddress,
      errorCode: apiUsageLogs.errorCode,
      developerEmail: apiDevelopers.email,
      createdAt: apiUsageLogs.createdAt,
    })
    .from(apiUsageLogs)
    .leftJoin(apiDevelopers, eq(apiUsageLogs.developerId, apiDevelopers.id))
    .orderBy(desc(apiUsageLogs.createdAt))
    .limit(100);

  const suspiciousIps = await db
    .select({
      ipAddress: apiUsageLogs.ipAddress,
      totalRequests: sql<number>`count(*)::int`,
      failedRequests: sql<number>`count(*) filter (where ${apiUsageLogs.statusCode} in (401, 403, 429))::int`,
    })
    .from(apiUsageLogs)
    .where(gte(apiUsageLogs.createdAt, last24h))
    .groupBy(apiUsageLogs.ipAddress)
    .having(sql`count(*) filter (where ${apiUsageLogs.statusCode} in (401, 403, 429)) >= 3`)
    .orderBy(desc(sql`count(*) filter (where ${apiUsageLogs.statusCode} in (401, 403, 429))`))
    .limit(20);

  sendSuccess(res, { recentLogs, suspiciousIps });
});

// 6. Subscription Plan Management
const planSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().max(400).optional(),
  rateLimitPerMinute: z.coerce.number().int().positive(),
  monthlyQuota: z.coerce.number().int().positive(),
  maxKeys: z.coerce.number().int().positive(),
  allowedEnvironments: z.array(z.enum(["development", "production"])).min(1),
  priceMonthlyUsd: z.coerce.number().nonnegative(),
  isActive: z.boolean().default(true),
});

router.get("/plans", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db.select().from(apiPlans).orderBy(asc(apiPlans.monthlyQuota));
  sendSuccess(res, rows.map((p) => ({ ...p, priceMonthlyUsd: Number(p.priceMonthlyUsd) })));
});

router.post("/plans", async (req: Request, res: Response) => {
  const input = planSchema.parse(req.body);
  const db = getDb();
  const [created] = await db
    .insert(apiPlans)
    .values({ ...input, priceMonthlyUsd: input.priceMonthlyUsd.toFixed(2) })
    .returning();
  await audit(res, req, "plan.create", "api_plan", created.id, { code: created.code });
  sendSuccess(res, created, { statusCode: 201 });
});

router.patch("/plans/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = planSchema.partial().omit({ code: true }).parse(req.body);
  const db = getDb();
  const [updated] = await db
    .update(apiPlans)
    .set({
      ...input,
      priceMonthlyUsd: input.priceMonthlyUsd !== undefined ? input.priceMonthlyUsd.toFixed(2) : undefined,
      updatedAt: new Date(),
    })
    .where(eq(apiPlans.id, id))
    .returning();
  if (!updated) throw notFound("Plan not found", "PLAN_NOT_FOUND");
  await audit(res, req, "plan.update", "api_plan", id, input as Record<string, unknown>);
  sendSuccess(res, updated);
});

// 7. Forecast Management
router.get("/forecasts", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: forecasts.id,
      marketCode: markets.code,
      marketName: markets.name,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      horizonDays: forecasts.horizonDays,
      forecastDate: forecasts.forecastDate,
      targetDate: forecasts.targetDate,
      predictedPrice: forecasts.predictedPrice,
      lowerBound: forecasts.lowerBound,
      upperBound: forecasts.upperBound,
      modelName: forecasts.modelName,
      modelVersion: forecasts.modelVersion,
      isPublished: forecasts.isPublished,
      status: forecasts.status,
      metricsJson: forecasts.metricsJson,
      createdAt: forecasts.createdAt,
    })
    .from(forecasts)
    .innerJoin(markets, eq(forecasts.marketId, markets.id))
    .innerJoin(commodities, eq(forecasts.commodityId, commodities.id))
    .where(eq(forecasts.status, "active"))
    .orderBy(desc(forecasts.createdAt), asc(forecasts.horizonDays))
    .limit(200);

  const evaluations = await db
    .select({
      id: forecastEvaluations.id,
      marketCode: markets.code,
      commodityCode: commodities.code,
      horizonDays: forecastEvaluations.horizonDays,
      modelName: forecastEvaluations.modelName,
      modelVersion: forecastEvaluations.modelVersion,
      mae: forecastEvaluations.mae,
      rmse: forecastEvaluations.rmse,
      mape: forecastEvaluations.mape,
      sampleSize: forecastEvaluations.sampleSize,
      backtestFolds: forecastEvaluations.backtestFolds,
      evaluatedAt: forecastEvaluations.evaluatedAt,
    })
    .from(forecastEvaluations)
    .innerJoin(markets, eq(forecastEvaluations.marketId, markets.id))
    .innerJoin(commodities, eq(forecastEvaluations.commodityId, commodities.id))
    .orderBy(desc(forecastEvaluations.evaluatedAt))
    .limit(100);

  sendSuccess(res, {
    forecasts: rows.map((r) => ({
      ...r,
      predictedPrice: Number(r.predictedPrice),
      lowerBound: Number(r.lowerBound),
      upperBound: Number(r.upperBound),
    })),
    evaluations: evaluations.map((e) => ({
      ...e,
      mae: e.mae ? Number(e.mae) : null,
      rmse: e.rmse ? Number(e.rmse) : null,
      mape: e.mape ? Number(e.mape) : null,
    })),
  });
});

router.patch("/forecasts/:id/publish", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const isPublished = Boolean(req.body?.isPublished);
  const db = getDb();
  const [updated] = await db
    .update(forecasts)
    .set({ isPublished })
    .where(eq(forecasts.id, id))
    .returning();
  if (!updated) throw notFound("Forecast not found", "FORECAST_NOT_FOUND");
  await audit(res, req, "forecast.publish_toggle", "forecast", id, { isPublished });
  sendSuccess(res, updated);
});

router.post("/forecasts/run", async (req: Request, res: Response) => {
  const summary = await runForecastJob();
  await audit(res, req, "forecast.run", "forecast_job", null, summary as Record<string, unknown>);
  sendSuccess(res, summary);
});

// 8. System Settings & Audit Logs
router.get("/settings", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db.select().from(systemSettings).orderBy(asc(systemSettings.key));
  sendSuccess(res, rows);
});

router.put("/settings/:key", async (req: Request, res: Response) => {
  const key = String(req.params.key);
  const user = res.locals.sessionUser as SessionUser;
  const input = z
    .object({
      valueJson: z.unknown(),
      description: z.string().max(400).optional(),
    })
    .parse(req.body);
  const db = getDb();

  const [updated] = await db
    .insert(systemSettings)
    .values({
      key,
      valueJson: input.valueJson,
      description: input.description,
      updatedBy: user.id,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        valueJson: input.valueJson,
        description: input.description ?? undefined,
        updatedBy: user.id,
        updatedAt: new Date(),
      },
    })
    .returning();

  await getCache().delPattern("sys:");
  await audit(res, req, "settings.update", "system_setting", key, { valueJson: input.valueJson });
  sendSuccess(res, updated);
});

router.get("/audit-logs", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: adminAuditLogs.id,
      actorEmail: apiDevelopers.email,
      action: adminAuditLogs.action,
      entityType: adminAuditLogs.entityType,
      entityId: adminAuditLogs.entityId,
      detailsJson: adminAuditLogs.detailsJson,
      ipAddress: adminAuditLogs.ipAddress,
      createdAt: adminAuditLogs.createdAt,
    })
    .from(adminAuditLogs)
    .leftJoin(apiDevelopers, eq(adminAuditLogs.actorId, apiDevelopers.id))
    .orderBy(desc(adminAuditLogs.createdAt))
    .limit(100);
  sendSuccess(res, rows);
});

export default router;
