import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  commodities,
  forecastEvaluations,
  forecasts,
  markets,
} from "../../database/schema";
import { getDb } from "../../database";
import { requireApiKey } from "../../middleware/api-auth";
import { buildPagination, sendSuccess } from "../../utils/response";
import { notFound } from "../../utils/errors";

const router = Router();

const listForecastsQuerySchema = z.object({
  market: z.string().trim().max(64).optional(),
  commodity: z.string().trim().max(100).optional(),
  horizon: z.coerce.number().int().refine((v) => [7, 15, 30, 60, 90].includes(v), {
    message: "horizon must be one of 7, 15, 30, 60, 90",
  }).optional(),
  forecastDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  modelVersion: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

router.get("/forecasts", requireApiKey("forecasts:read"), async (req: Request, res: Response) => {
  const q = listForecastsQuerySchema.parse(req.query);
  const db = getDb();

  const conditions = [eq(forecasts.isPublished, true), eq(forecasts.status, "active")];
  if (q.market) conditions.push(sql`lower(${markets.code}) = lower(${q.market})`);
  if (q.commodity) conditions.push(sql`lower(${commodities.code}) = lower(${q.commodity})`);
  if (q.horizon) conditions.push(eq(forecasts.horizonDays, q.horizon));
  if (q.forecastDate) conditions.push(eq(forecasts.forecastDate, q.forecastDate));
  if (q.modelVersion) conditions.push(eq(forecasts.modelVersion, q.modelVersion));

  const whereClause = and(...conditions);
  const offset = (q.page - 1) * q.limit;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(forecasts)
    .innerJoin(markets, eq(forecasts.marketId, markets.id))
    .innerJoin(commodities, eq(forecasts.commodityId, commodities.id))
    .where(whereClause);

  const rows = await db
    .select({
      id: forecasts.id,
      marketId: forecasts.marketId,
      marketCode: markets.code,
      marketName: markets.name,
      commodityId: forecasts.commodityId,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      variety: commodities.variety,
      grade: commodities.grade,
      horizonDays: forecasts.horizonDays,
      forecastDate: forecasts.forecastDate,
      targetDate: forecasts.targetDate,
      predictedPrice: forecasts.predictedPrice,
      lowerBound: forecasts.lowerBound,
      upperBound: forecasts.upperBound,
      confidenceLevel: forecasts.confidenceLevel,
      currency: forecasts.currency,
      unit: forecasts.unit,
      modelName: forecasts.modelName,
      modelVersion: forecasts.modelVersion,
      metricsJson: forecasts.metricsJson,
      createdAt: forecasts.createdAt,
    })
    .from(forecasts)
    .innerJoin(markets, eq(forecasts.marketId, markets.id))
    .innerJoin(commodities, eq(forecasts.commodityId, commodities.id))
    .where(whereClause)
    .orderBy(asc(forecasts.horizonDays), desc(forecasts.forecastDate), asc(markets.name))
    .limit(q.limit)
    .offset(offset);

  const formatted = rows.map((r) => ({
    id: r.id,
    isModelForecast: true,
    market: { code: r.marketCode, name: r.marketName },
    commodity: { code: r.commodityCode, name: r.commodityName, variety: r.variety, grade: r.grade },
    horizonDays: r.horizonDays,
    forecastDate: r.forecastDate,
    targetDate: r.targetDate,
    predictedPrice: Number(r.predictedPrice),
    confidenceInterval: {
      level: Number(r.confidenceLevel),
      lowerBound: Number(r.lowerBound),
      upperBound: Number(r.upperBound),
    },
    currency: r.currency,
    unit: r.unit,
    model: {
      name: r.modelName,
      version: r.modelVersion,
    },
    validationMetrics: r.metricsJson,
    generatedAt: r.createdAt.toISOString(),
  }));

  sendSuccess(res, formatted, {
    pagination: buildPagination(q.page, q.limit, countRow?.count ?? 0),
    meta: {
      disclaimer: "Model-generated statistical forecasts are distinct from actual observed mandi prices.",
    },
  });
});

router.get("/forecasts/:id", requireApiKey("forecasts:read"), async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw notFound("Forecast not found", "FORECAST_NOT_FOUND");
  }
  const db = getDb();

  const [row] = await db
    .select({
      id: forecasts.id,
      marketId: forecasts.marketId,
      marketCode: markets.code,
      marketName: markets.name,
      commodityId: forecasts.commodityId,
      commodityCode: commodities.code,
      commodityName: commodities.name,
      horizonDays: forecasts.horizonDays,
      forecastDate: forecasts.forecastDate,
      targetDate: forecasts.targetDate,
      predictedPrice: forecasts.predictedPrice,
      lowerBound: forecasts.lowerBound,
      upperBound: forecasts.upperBound,
      confidenceLevel: forecasts.confidenceLevel,
      currency: forecasts.currency,
      unit: forecasts.unit,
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
    .where(and(eq(forecasts.id, id), eq(forecasts.isPublished, true)));

  if (!row) throw notFound("Forecast not found", "FORECAST_NOT_FOUND");

  const [evalRow] = await db
    .select()
    .from(forecastEvaluations)
    .where(
      and(
        eq(forecastEvaluations.marketId, row.marketId),
        eq(forecastEvaluations.commodityId, row.commodityId),
        eq(forecastEvaluations.horizonDays, row.horizonDays),
        eq(forecastEvaluations.modelVersion, row.modelVersion)
      )
    )
    .orderBy(desc(forecastEvaluations.evaluatedAt))
    .limit(1);

  sendSuccess(res, {
    id: row.id,
    isModelForecast: true,
    market: { code: row.marketCode, name: row.marketName },
    commodity: { code: row.commodityCode, name: row.commodityName },
    horizonDays: row.horizonDays,
    forecastDate: row.forecastDate,
    targetDate: row.targetDate,
    predictedPrice: Number(row.predictedPrice),
    confidenceInterval: {
      level: Number(row.confidenceLevel),
      lowerBound: Number(row.lowerBound),
      upperBound: Number(row.upperBound),
    },
    currency: row.currency,
    unit: row.unit,
    model: { name: row.modelName, version: row.modelVersion },
    validationMetrics: row.metricsJson,
    evaluation: evalRow
      ? {
          mae: evalRow.mae ? Number(evalRow.mae) : null,
          rmse: evalRow.rmse ? Number(evalRow.rmse) : null,
          mape: evalRow.mape ? Number(evalRow.mape) : null,
          sampleSize: evalRow.sampleSize,
          backtestFolds: evalRow.backtestFolds,
          evaluatedAt: evalRow.evaluatedAt.toISOString(),
        }
      : null,
    generatedAt: row.createdAt.toISOString(),
  });
});

export default router;
