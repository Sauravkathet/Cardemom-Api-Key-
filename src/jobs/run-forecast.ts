import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, eq } from "drizzle-orm";
import {
  commodities,
  forecastEvaluations,
  forecasts,
  markets,
  priceHistory,
} from "../database/schema";
import { closeDb, getDb } from "../database";
import { getEnv } from "../config/env";
import { logger } from "../config/logger";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveProjectRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 5; i += 1) {
    if (fs.existsSync(path.join(dir, "forecasting", "engine.py"))) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return process.cwd();
}

const PROJECT_ROOT = resolveProjectRoot();

interface EngineForecastOutput {
  horizonDays: number;
  forecastDate: string;
  targetDate: string;
  predictedPrice: number;
  lowerBound: number;
  upperBound: number;
  confidenceLevel: number;
  modelName: string;
  modelVersion: string;
  metrics: Record<string, unknown>;
}

interface EngineEvalOutput {
  horizonDays: number;
  modelName: string;
  modelVersion: string;
  mae: number;
  rmse: number;
  mape: number;
  sampleSize: number;
  trainWindowDays: number;
  backtestFolds: number;
  notes?: string;
}

interface EngineSeriesResult {
  marketId: string;
  marketCode: string;
  commodityId: string;
  commodityCode: string;
  currency?: string;
  unit?: string;
  status: "ok" | "insufficient_data";
  reason?: string;
  forecasts: EngineForecastOutput[];
  evaluations: EngineEvalOutput[];
}

function resolvePythonBin(): string {
  const env = getEnv();
  const venvPython = path.join(PROJECT_ROOT, ".venv/bin/python");
  if (fs.existsSync(venvPython)) return venvPython;
  return env.PYTHON_BIN;
}

async function executePythonEngine(payload: unknown): Promise<{ modelVersion: string; results: EngineSeriesResult[] }> {
  const pythonBin = resolvePythonBin();
  const scriptPath = path.join(PROJECT_ROOT, "forecasting/engine.py");

  return new Promise((resolve, reject) => {
    const proc = spawn(pythonBin, [scriptPath], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    proc.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Forecasting engine exited with code ${code}: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (parseErr) {
        reject(new Error(`Invalid JSON from forecasting engine: ${String(parseErr)}; raw=${stdout.slice(0, 300)}`));
      }
    });

    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });
}

export async function runForecastJob(): Promise<{
  seriesEvaluated: number;
  seriesForecasted: number;
  insufficientDataSeries: number;
  forecastsCreated: number;
}> {
  const db = getDb();
  const env = getEnv();

  const rows = await db
    .select({
      marketId: priceHistory.marketId,
      marketCode: markets.code,
      commodityId: priceHistory.commodityId,
      commodityCode: commodities.code,
      currency: priceHistory.currency,
      unit: priceHistory.unit,
      priceDate: priceHistory.priceDate,
      avgPrice: priceHistory.avgPrice,
      minPrice: priceHistory.minPrice,
      maxPrice: priceHistory.maxPrice,
    })
    .from(priceHistory)
    .innerJoin(markets, eq(priceHistory.marketId, markets.id))
    .innerJoin(commodities, eq(priceHistory.commodityId, commodities.id))
    .where(and(eq(priceHistory.verificationStatus, "verified"), eq(markets.isActive, true), eq(commodities.isActive, true)))
    .orderBy(asc(priceHistory.priceDate));

  const grouped = new Map<
    string,
    {
      marketId: string;
      marketCode: string;
      commodityId: string;
      commodityCode: string;
      currency: string;
      unit: string;
      observations: Array<{ priceDate: string; avgPrice: number; minPrice: number; maxPrice: number }>;
    }
  >();

  for (const r of rows) {
    const key = `${r.marketId}:${r.commodityId}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        marketId: r.marketId,
        marketCode: r.marketCode,
        commodityId: r.commodityId,
        commodityCode: r.commodityCode,
        currency: r.currency,
        unit: r.unit,
        observations: [],
      };
      grouped.set(key, entry);
    }
    entry.observations.push({
      priceDate: r.priceDate,
      avgPrice: Number(r.avgPrice),
      minPrice: Number(r.minPrice),
      maxPrice: Number(r.maxPrice),
    });
  }

  const seriesList = Array.from(grouped.values());
  if (seriesList.length === 0) {
    return {
      seriesEvaluated: 0,
      seriesForecasted: 0,
      insufficientDataSeries: 0,
      forecastsCreated: 0,
    };
  }

  const output = await executePythonEngine({
    minObservations: env.FORECAST_MIN_OBSERVATIONS,
    horizons: [7, 15, 30, 60, 90],
    series: seriesList,
  });

  let seriesForecasted = 0;
  let insufficientDataSeries = 0;
  let forecastsCreated = 0;

  for (const res of output.results) {
    if (res.status !== "ok") {
      insufficientDataSeries += 1;
      logger.info({ marketCode: res.marketCode, commodityCode: res.commodityCode, reason: res.reason }, "Forecast skipped due to insufficient history");
      continue;
    }

    seriesForecasted += 1;

    await db.transaction(async (tx) => {
      await tx
        .update(forecasts)
        .set({ status: "superseded" })
        .where(
          and(
            eq(forecasts.marketId, res.marketId),
            eq(forecasts.commodityId, res.commodityId),
            eq(forecasts.status, "active")
          )
        );

      for (const f of res.forecasts) {
        await tx.insert(forecasts).values({
          marketId: res.marketId,
          commodityId: res.commodityId,
          horizonDays: f.horizonDays,
          forecastDate: f.forecastDate,
          targetDate: f.targetDate,
          predictedPrice: f.predictedPrice.toFixed(2),
          lowerBound: f.lowerBound.toFixed(2),
          upperBound: f.upperBound.toFixed(2),
          confidenceLevel: f.confidenceLevel.toFixed(2),
          currency: res.currency ?? "NPR",
          unit: res.unit ?? "kg",
          modelName: f.modelName,
          modelVersion: f.modelVersion,
          isPublished: true,
          status: "active",
          metricsJson: f.metrics,
        });
        forecastsCreated += 1;
      }

      for (const ev of res.evaluations) {
        await tx.insert(forecastEvaluations).values({
          marketId: res.marketId,
          commodityId: res.commodityId,
          horizonDays: ev.horizonDays,
          modelName: ev.modelName,
          modelVersion: ev.modelVersion,
          mae: ev.mae.toFixed(4),
          rmse: ev.rmse.toFixed(4),
          mape: ev.mape.toFixed(4),
          sampleSize: ev.sampleSize,
          trainWindowDays: ev.trainWindowDays,
          backtestFolds: ev.backtestFolds,
          notes: ev.notes ?? null,
        });
      }
    });
  }

  return {
    seriesEvaluated: seriesList.length,
    seriesForecasted,
    insufficientDataSeries,
    forecastsCreated,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runForecastJob()
    .then(async (summary) => {
      logger.info({ summary }, "Forecasting job completed");
      await closeDb();
    })
    .catch(async (err) => {
      logger.error({ err }, "Forecasting job failed");
      await closeDb();
      process.exit(1);
    });
}
