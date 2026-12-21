import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, gte, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  commodities,
  dataSources,
  marketPrices,
  markets,
  priceHistory,
} from "../../database/schema";
import { getDb } from "../../database";
import { requireApiKey, type ApiAuthContext } from "../../middleware/api-auth";
import { buildPagination, sendSuccess } from "../../utils/response";
import { getCache } from "../../utils/cache";
import { ingestPriceObservation } from "./price-ingestion.service";

const router = Router();

function computeAgeAndStale(priceDate: string, collectedAt: Date): { ageHours: number; isStale: boolean } {
  const ageHours = Math.max(0, Math.round((Date.now() - collectedAt.getTime()) / 3600_000));
  const dateMs = Date.parse(`${priceDate}T23:59:59Z`);
  const isStale = Number.isFinite(dateMs) ? Date.now() - dateMs > 72 * 3600_000 : ageHours > 72;
  return { ageHours, isStale };
}

const latestQuerySchema = z.object({
  market: z.string().trim().max(64).optional(),
  commodity: z.string().trim().max(100).optional(),
  country: z.string().trim().max(64).optional(),
  grade: z.string().trim().max(64).optional(),
});

async function queryLatestPrices(filters: {
  market?: string;
  commodity?: string;
  country?: string;
  excludeCountry?: string;
  grade?: string;
}) {
  const db = getDb();
  const conditions = [
    eq(marketPrices.verificationStatus, "verified"),
    eq(markets.isActive, true),
    eq(commodities.isActive, true),
  ];

  if (filters.market) conditions.push(sql`lower(${markets.code}) = lower(${filters.market})`);
  if (filters.commodity) conditions.push(sql`lower(${commodities.code}) = lower(${filters.commodity})`);
  if (filters.country) conditions.push(sql`lower(${markets.country}) = lower(${filters.country})`);
  if (filters.excludeCountry) conditions.push(ne(sql`lower(${markets.country})`, filters.excludeCountry.toLowerCase()));
  if (filters.grade) conditions.push(sql`lower(${commodities.grade}) = lower(${filters.grade})`);

  const rows = await db
    .select({
      id: marketPrices.id,
      priceDate: marketPrices.priceDate,
      collectedAt: marketPrices.collectedAt,
      updatedAt: marketPrices.updatedAt,
      minPrice: marketPrices.minPrice,
      maxPrice: marketPrices.maxPrice,
      avgPrice: marketPrices.avgPrice,
      currency: marketPrices.currency,
      unit: marketPrices.unit,
      volumeKg: marketPrices.volumeKg,
      verificationStatus: marketPrices.verificationStatus,
      remarks: marketPrices.remarks,
      marketCode: markets.code,
      marketName: markets.name,
      marketNameNe: markets.nameNe,
      district: markets.district,
      province: markets.province,
      country: markets.country,
      marketType: markets.marketType,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      variety: commodities.variety,
      grade: commodities.grade,
      sourceCode: dataSources.code,
      sourceName: dataSources.name,
      sourceReliability: dataSources.reliabilityScore,
    })
    .from(marketPrices)
    .innerJoin(markets, eq(marketPrices.marketId, markets.id))
    .innerJoin(commodities, eq(marketPrices.commodityId, commodities.id))
    .innerJoin(dataSources, eq(marketPrices.sourceId, dataSources.id))
    .where(and(...conditions))
    .orderBy(desc(marketPrices.priceDate), asc(markets.name), asc(commodities.grade));

  return rows.map((r) => {
    const { ageHours, isStale } = computeAgeAndStale(r.priceDate, r.collectedAt);
    return {
      id: r.id,
      market: {
        code: r.marketCode,
        name: r.marketName,
        nameNe: r.marketNameNe,
        district: r.district,
        province: r.province,
        country: r.country,
        marketType: r.marketType,
      },
      commodity: {
        code: r.commodityCode,
        name: r.commodityName,
        variety: r.variety,
        grade: r.grade,
      },
      price: {
        min: Number(r.minPrice),
        max: Number(r.maxPrice),
        avg: Number(r.avgPrice),
        currency: r.currency,
        unit: r.unit,
        volumeKg: r.volumeKg ? Number(r.volumeKg) : null,
      },
      priceDate: r.priceDate,
      collectedAt: r.collectedAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      verificationStatus: r.verificationStatus,
      isStale,
      ageHours,
      source: {
        code: r.sourceCode,
        name: r.sourceName,
        reliabilityScore: Number(r.sourceReliability),
      },
      remarks: r.remarks,
    };
  });
}

router.get("/prices/latest", requireApiKey("prices:read"), async (req: Request, res: Response) => {
  const q = latestQuerySchema.parse(req.query);
  const cacheKey = `prices:latest:${JSON.stringify(q)}`;
  const cache = getCache();
  const cached = await cache.get(cacheKey);
  if (cached) {
    const parsed = JSON.parse(cached) as unknown[];
    sendSuccess(res, parsed, { meta: { count: parsed.length, cached: true, dataAuthenticity: "verified_only" } });
    return;
  }

  const rows = await queryLatestPrices(q);
  await cache.set(cacheKey, JSON.stringify(rows), 60);
  sendSuccess(res, rows, {
    meta: { count: rows.length, cached: false, dataAuthenticity: "verified_only" },
  });
});

router.get("/prices/birtamode", requireApiKey("prices:read"), async (_req: Request, res: Response) => {
  const rows = await queryLatestPrices({ market: "birtamode" });
  sendSuccess(res, rows, {
    meta: {
      marketCode: "birtamode",
      count: rows.length,
      dataAuthenticity: "verified_only",
      notice:
        rows.length === 0
          ? "No verified Birtamode market prices recorded yet. Submit and verify observations via Admin or Partner API."
          : undefined,
    },
  });
});

router.get("/prices/nepal", requireApiKey("prices:read"), async (req: Request, res: Response) => {
  const grade = typeof req.query.grade === "string" ? req.query.grade.trim() : undefined;
  const rows = await queryLatestPrices({ country: "Nepal", grade });
  sendSuccess(res, rows, {
    meta: { country: "Nepal", count: rows.length, dataAuthenticity: "verified_only" },
  });
});

router.get("/prices/international", requireApiKey("prices:read"), async (req: Request, res: Response) => {
  const country = typeof req.query.country === "string" ? req.query.country.trim() : undefined;
  const rows = await queryLatestPrices({
    country,
    excludeCountry: country ? undefined : "Nepal",
  });
  sendSuccess(res, rows, {
    meta: { scope: country ?? "international_ex_nepal", count: rows.length, dataAuthenticity: "verified_only" },
  });
});

const historyQuerySchema = z.object({
  market: z.string().trim().max(64).optional(),
  commodity: z.string().trim().max(100).optional(),
  country: z.string().trim().max(64).optional(),
  district: z.string().trim().max(64).optional(),
  grade: z.string().trim().max(64).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sortBy: z.enum(["priceDate", "avgPrice", "collectedAt"]).default("priceDate"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

router.get("/prices/history", requireApiKey("prices:read"), async (req: Request, res: Response) => {
  const q = historyQuerySchema.parse(req.query);
  const db = getDb();

  const conditions = [eq(priceHistory.verificationStatus, "verified")];
  if (q.market) conditions.push(sql`lower(${markets.code}) = lower(${q.market})`);
  if (q.commodity) conditions.push(sql`lower(${commodities.code}) = lower(${q.commodity})`);
  if (q.country) conditions.push(sql`lower(${markets.country}) = lower(${q.country})`);
  if (q.district) conditions.push(sql`lower(${markets.district}) = lower(${q.district})`);
  if (q.grade) conditions.push(sql`lower(${commodities.grade}) = lower(${q.grade})`);
  if (q.startDate) conditions.push(gte(priceHistory.priceDate, q.startDate));
  if (q.endDate) conditions.push(lte(priceHistory.priceDate, q.endDate));

  const whereClause = and(...conditions);
  const offset = (q.page - 1) * q.limit;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(priceHistory)
    .innerJoin(markets, eq(priceHistory.marketId, markets.id))
    .innerJoin(commodities, eq(priceHistory.commodityId, commodities.id))
    .where(whereClause);

  const sortCol =
    q.sortBy === "avgPrice"
      ? priceHistory.avgPrice
      : q.sortBy === "collectedAt"
      ? priceHistory.collectedAt
      : priceHistory.priceDate;
  const orderExpr = q.sortOrder === "asc" ? asc(sortCol) : desc(sortCol);

  const rows = await db
    .select({
      id: priceHistory.id,
      priceDate: priceHistory.priceDate,
      collectedAt: priceHistory.collectedAt,
      recordedAt: priceHistory.recordedAt,
      minPrice: priceHistory.minPrice,
      maxPrice: priceHistory.maxPrice,
      avgPrice: priceHistory.avgPrice,
      currency: priceHistory.currency,
      unit: priceHistory.unit,
      volumeKg: priceHistory.volumeKg,
      verificationStatus: priceHistory.verificationStatus,
      supersedesHistoryId: priceHistory.supersedesHistoryId,
      remarks: priceHistory.remarks,
      marketCode: markets.code,
      marketName: markets.name,
      district: markets.district,
      country: markets.country,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      variety: commodities.variety,
      grade: commodities.grade,
      sourceCode: dataSources.code,
      sourceName: dataSources.name,
    })
    .from(priceHistory)
    .innerJoin(markets, eq(priceHistory.marketId, markets.id))
    .innerJoin(commodities, eq(priceHistory.commodityId, commodities.id))
    .innerJoin(dataSources, eq(priceHistory.sourceId, dataSources.id))
    .where(whereClause)
    .orderBy(orderExpr, desc(priceHistory.recordedAt))
    .limit(q.limit)
    .offset(offset);

  const formatted = rows.map((r) => ({
    id: r.id,
    marketCode: r.marketCode,
    marketName: r.marketName,
    district: r.district,
    country: r.country,
    commodityCode: r.commodityCode,
    commodityName: r.commodityName,
    variety: r.variety,
    grade: r.grade,
    minPrice: Number(r.minPrice),
    maxPrice: Number(r.maxPrice),
    avgPrice: Number(r.avgPrice),
    currency: r.currency,
    unit: r.unit,
    volumeKg: r.volumeKg ? Number(r.volumeKg) : null,
    priceDate: r.priceDate,
    collectedAt: r.collectedAt.toISOString(),
    recordedAt: r.recordedAt.toISOString(),
    verificationStatus: r.verificationStatus,
    isRevision: Boolean(r.supersedesHistoryId),
    sourceCode: r.sourceCode,
    sourceName: r.sourceName,
    remarks: r.remarks,
  }));

  sendSuccess(res, formatted, {
    pagination: buildPagination(q.page, q.limit, countRow?.count ?? 0),
    meta: { dataAuthenticity: "verified_immutable_history" },
  });
});

const partnerSubmissionSchema = z.object({
  marketCode: z.string().min(1).max(64),
  commodityCode: z.string().min(1).max(100),
  minPrice: z.coerce.number().positive().max(1_000_000),
  maxPrice: z.coerce.number().positive().max(1_000_000),
  avgPrice: z.coerce.number().positive().max(1_000_000),
  currency: z.string().trim().min(3).max(8).default("NPR"),
  unit: z.string().trim().min(1).max(32).default("kg"),
  priceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  volumeKg: z.coerce.number().nonnegative().max(1_000_000_000).optional(),
  remarks: z.string().max(500).optional(),
});

router.post("/submissions", requireApiKey("partner:write"), async (req: Request, res: Response) => {
  const input = partnerSubmissionSchema.parse(req.body);
  const auth = res.locals.apiAuthContext as ApiAuthContext;

  const outcome = await ingestPriceObservation(
    {
      ...input,
      sourceCode: "partner-submission",
      submissionChannel: "partner_api",
      autoVerify: false,
    },
    auth.developerId
  );

  sendSuccess(res, outcome, {
    statusCode: outcome.status === "inserted" ? 201 : 200,
    meta: {
      note: "Partner submissions enter the verification queue as 'pending' and require admin approval before public publication.",
    },
  });
});

export default router;
