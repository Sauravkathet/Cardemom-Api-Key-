import { eq } from "drizzle-orm";
import { collectionRuns, dataSources } from "../../src/database/schema";
import { getDb } from "../../src/database";
import { logger } from "../../src/config/logger";
import { ingestPriceObservation } from "../../src/modules/prices/price-ingestion.service";

export interface CollectedObservation {
  marketCode: string;
  commodityCode: string;
  minPrice: number;
  maxPrice: number;
  avgPrice: number;
  currency: string;
  unit: string;
  priceDate: string;
  collectedAt?: Date;
  volumeKg?: number;
  remarks?: string;
  rawPayloadJson?: Record<string, unknown>;
}

export interface CollectorResult {
  sourceCode: string;
  status: "success" | "partial" | "failed" | "skipped";
  recordsFetched: number;
  recordsInserted: number;
  duplicatesSkipped: number;
  errorMessage?: string;
}

export async function fetchWithRetry(
  url: string,
  options: RequestInit & { timeoutMs?: number; retries?: number } = {}
): Promise<Response> {
  const { timeoutMs = 8000, retries = 2, ...fetchOpts } = options;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        ...fetchOpts,
        headers: {
          "User-Agent": "CardamomMarketAPI/1.0 (+https://cardamomapi.local; public-data-collector)",
          Accept: "application/json, text/html;q=0.8",
          ...(fetchOpts.headers ?? {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
      }
    }
  }
  throw lastErr;
}

export abstract class BaseCollector {
  abstract readonly sourceCode: string;

  protected abstract collect(sourceConfig: Record<string, unknown>): Promise<{
    observations: CollectedObservation[];
    note?: string;
  }>;

  async run(options?: { autoVerify?: boolean }): Promise<CollectorResult> {
    const db = getDb();
    const startedAt = Date.now();

    const [source] = await db
      .select()
      .from(dataSources)
      .where(eq(dataSources.code, this.sourceCode));

    if (!source) {
      return {
        sourceCode: this.sourceCode,
        status: "failed",
        recordsFetched: 0,
        recordsInserted: 0,
        duplicatesSkipped: 0,
        errorMessage: `Data source '${this.sourceCode}' not registered`,
      };
    }

    if (!source.isEnabled) {
      return {
        sourceCode: this.sourceCode,
        status: "skipped",
        recordsFetched: 0,
        recordsInserted: 0,
        duplicatesSkipped: 0,
        errorMessage: "Collector is disabled in source settings",
      };
    }

    const [runRow] = await db
      .insert(collectionRuns)
      .values({
        sourceId: source.id,
        status: "running",
        startedAt: new Date(),
      })
      .returning();

    try {
      const { observations, note } = await this.collect(source.configJson ?? {});
      let inserted = 0;
      let duplicates = 0;
      let failedItems = 0;

      for (const obs of observations) {
        try {
          const outcome = await ingestPriceObservation({
            marketCode: obs.marketCode,
            commodityCode: obs.commodityCode,
            sourceId: source.id,
            minPrice: obs.minPrice,
            maxPrice: obs.maxPrice,
            avgPrice: obs.avgPrice,
            currency: obs.currency,
            unit: obs.unit,
            priceDate: obs.priceDate,
            collectedAt: obs.collectedAt,
            volumeKg: obs.volumeKg,
            remarks: obs.remarks,
            rawPayloadJson: obs.rawPayloadJson,
            submissionChannel: "collector",
            autoVerify: options?.autoVerify ?? false,
          });
          if (outcome.status === "inserted") inserted += 1;
          else duplicates += 1;
        } catch (itemErr) {
          failedItems += 1;
          logger.warn({ err: itemErr, sourceCode: this.sourceCode, obs }, "Skipped invalid collected observation");
        }
      }

      const finalStatus =
        failedItems > 0 && inserted === 0 && observations.length > 0
          ? "partial"
          : observations.length === 0 && note
          ? "skipped"
          : "success";

      const durationMs = Date.now() - startedAt;
      await db
        .update(collectionRuns)
        .set({
          status: finalStatus,
          recordsFetched: observations.length,
          recordsInserted: inserted,
          duplicatesSkipped: duplicates,
          errorMessage: note ?? null,
          durationMs,
          finishedAt: new Date(),
        })
        .where(eq(collectionRuns.id, runRow.id));

      const currentReliability = Number(source.reliabilityScore);
      const nextReliability = Math.min(100, Math.max(10, finalStatus === "success" ? currentReliability + 0.5 : currentReliability));

      await db
        .update(dataSources)
        .set({
          lastRunAt: new Date(),
          lastStatus: finalStatus === "skipped" ? "idle" : finalStatus,
          lastError: note ?? null,
          reliabilityScore: nextReliability.toFixed(2),
          updatedAt: new Date(),
        })
        .where(eq(dataSources.id, source.id));

      return {
        sourceCode: this.sourceCode,
        status: finalStatus,
        recordsFetched: observations.length,
        recordsInserted: inserted,
        duplicatesSkipped: duplicates,
        errorMessage: note,
      };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const errorMessage = err instanceof Error ? err.message : String(err);

      await db
        .update(collectionRuns)
        .set({
          status: "failed",
          errorMessage,
          durationMs,
          finishedAt: new Date(),
        })
        .where(eq(collectionRuns.id, runRow.id));

      const currentReliability = Number(source.reliabilityScore);
      const nextReliability = Math.max(10, currentReliability - 5);

      await db
        .update(dataSources)
        .set({
          lastRunAt: new Date(),
          lastStatus: "failed",
          lastError: errorMessage,
          reliabilityScore: nextReliability.toFixed(2),
          updatedAt: new Date(),
        })
        .where(eq(dataSources.id, source.id));

      logger.error({ err, sourceCode: this.sourceCode }, "Collector run failed safely");
      return {
        sourceCode: this.sourceCode,
        status: "failed",
        recordsFetched: 0,
        recordsInserted: 0,
        duplicatesSkipped: 0,
        errorMessage,
      };
    }
  }
}
