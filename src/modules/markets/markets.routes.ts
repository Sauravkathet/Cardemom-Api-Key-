import { Router, type Request, type Response } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { commodities, dataSources, markets } from "../../database/schema";
import { getDb } from "../../database";
import { buildPagination, sendSuccess } from "../../utils/response";
import { notFound } from "../../utils/errors";
import { requireApiKey } from "../../middleware/api-auth";

const router = Router();

const listMarketsQuerySchema = z.object({
  country: z.string().trim().max(64).optional(),
  district: z.string().trim().max(64).optional(),
  marketType: z.string().trim().max(64).optional(),
  active: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

router.get("/markets", requireApiKey("market:read"), async (req: Request, res: Response) => {
  const q = listMarketsQuerySchema.parse(req.query);
  const db = getDb();

  const conditions = [];
  if (q.country) conditions.push(sql`lower(${markets.country}) = lower(${q.country})`);
  if (q.district) conditions.push(sql`lower(${markets.district}) = lower(${q.district})`);
  if (q.marketType) conditions.push(eq(markets.marketType, q.marketType));
  if (q.active !== undefined) conditions.push(eq(markets.isActive, q.active === "true"));

  const whereClause = conditions.length ? and(...conditions) : undefined;
  const offset = (q.page - 1) * q.limit;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(markets)
    .where(whereClause);

  const rows = await db
    .select({
      id: markets.id,
      code: markets.code,
      name: markets.name,
      nameNe: markets.nameNe,
      district: markets.district,
      province: markets.province,
      country: markets.country,
      marketType: markets.marketType,
      latitude: markets.latitude,
      longitude: markets.longitude,
      timezone: markets.timezone,
      currency: markets.currency,
      description: markets.description,
      isActive: markets.isActive,
    })
    .from(markets)
    .where(whereClause)
    .orderBy(asc(markets.country), asc(markets.name))
    .limit(q.limit)
    .offset(offset);

  sendSuccess(res, rows, {
    pagination: buildPagination(q.page, q.limit, countRow?.count ?? 0),
  });
});

router.get("/markets/:id", requireApiKey("market:read"), async (req: Request, res: Response) => {
  const param = String(req.params.id);
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(param);
  const db = getDb();

  const [market] = await db
    .select({
      id: markets.id,
      code: markets.code,
      name: markets.name,
      nameNe: markets.nameNe,
      district: markets.district,
      province: markets.province,
      country: markets.country,
      marketType: markets.marketType,
      latitude: markets.latitude,
      longitude: markets.longitude,
      timezone: markets.timezone,
      currency: markets.currency,
      description: markets.description,
      isActive: markets.isActive,
      createdAt: markets.createdAt,
      updatedAt: markets.updatedAt,
    })
    .from(markets)
    .where(isUuid ? eq(markets.id, param) : eq(markets.code, param.toLowerCase()));

  if (!market) throw notFound(`Market '${param}' not found`, "MARKET_NOT_FOUND");
  sendSuccess(res, market);
});

const listCommoditiesQuerySchema = z.object({
  variety: z.string().trim().max(64).optional(),
  grade: z.string().trim().max(64).optional(),
  category: z.string().trim().max(64).optional(),
  active: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

router.get("/commodities", requireApiKey("market:read"), async (req: Request, res: Response) => {
  const q = listCommoditiesQuerySchema.parse(req.query);
  const db = getDb();

  const conditions = [];
  if (q.variety) conditions.push(sql`lower(${commodities.variety}) = lower(${q.variety})`);
  if (q.grade) conditions.push(sql`lower(${commodities.grade}) = lower(${q.grade})`);
  if (q.category) conditions.push(sql`lower(${commodities.category}) = lower(${q.category})`);
  if (q.active !== undefined) conditions.push(eq(commodities.isActive, q.active === "true"));

  const whereClause = conditions.length ? and(...conditions) : undefined;
  const offset = (q.page - 1) * q.limit;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(commodities)
    .where(whereClause);

  const rows = await db
    .select({
      id: commodities.id,
      code: commodities.code,
      name: commodities.name,
      category: commodities.category,
      variety: commodities.variety,
      grade: commodities.grade,
      unit: commodities.unit,
      description: commodities.description,
      isActive: commodities.isActive,
    })
    .from(commodities)
    .where(whereClause)
    .orderBy(asc(commodities.name))
    .limit(q.limit)
    .offset(offset);

  sendSuccess(res, rows, {
    pagination: buildPagination(q.page, q.limit, countRow?.count ?? 0),
  });
});

router.get("/commodities/:id", requireApiKey("market:read"), async (req: Request, res: Response) => {
  const param = String(req.params.id);
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(param);
  const db = getDb();

  const [commodity] = await db
    .select({
      id: commodities.id,
      code: commodities.code,
      name: commodities.name,
      category: commodities.category,
      variety: commodities.variety,
      grade: commodities.grade,
      unit: commodities.unit,
      description: commodities.description,
      isActive: commodities.isActive,
      createdAt: commodities.createdAt,
      updatedAt: commodities.updatedAt,
    })
    .from(commodities)
    .where(isUuid ? eq(commodities.id, param) : eq(commodities.code, param.toLowerCase()));

  if (!commodity) throw notFound(`Commodity '${param}' not found`, "COMMODITY_NOT_FOUND");
  sendSuccess(res, commodity);
});

router.get("/sources", requireApiKey("market:read"), async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: dataSources.id,
      code: dataSources.code,
      name: dataSources.name,
      sourceType: dataSources.sourceType,
      country: dataSources.country,
      accessPolicyNote: dataSources.accessPolicyNote,
      reliabilityScore: dataSources.reliabilityScore,
      isEnabled: dataSources.isEnabled,
      lastRunAt: dataSources.lastRunAt,
      lastStatus: dataSources.lastStatus,
    })
    .from(dataSources)
    .orderBy(asc(dataSources.name));

  sendSuccess(res, rows.map((r) => ({ ...r, reliabilityScore: Number(r.reliabilityScore) })));
});

export default router;
