import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  commodities,
  dataSources,
  marketPrices,
  markets,
  priceHistory,
  priceSubmissions,
  priceVerificationLogs,
} from "../../database/schema";
import { getDb } from "../../database";
import { sha256Hex } from "../../utils/crypto";
import { badRequest, conflict, notFound } from "../../utils/errors";
import { getCache } from "../../utils/cache";

export const priceObservationInputSchema = z
  .object({
    marketCode: z.string().min(1).max(64).optional(),
    marketId: z.string().uuid().optional(),
    commodityCode: z.string().min(1).max(100).optional(),
    commodityId: z.string().uuid().optional(),
    sourceCode: z.string().min(1).max(64).optional(),
    sourceId: z.string().uuid().optional(),
    minPrice: z.coerce.number().positive().max(1_000_000),
    maxPrice: z.coerce.number().positive().max(1_000_000),
    avgPrice: z.coerce.number().positive().max(1_000_000),
    currency: z.string().trim().min(3).max(8).default("NPR"),
    unit: z.string().trim().min(1).max(32).default("kg"),
    priceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "priceDate must be YYYY-MM-DD"),
    collectedAt: z.coerce.date().optional(),
    volumeKg: z.coerce.number().nonnegative().max(1_000_000_000).optional(),
    remarks: z.string().max(1000).optional(),
    rawPayloadJson: z.record(z.unknown()).optional(),
    submissionChannel: z.enum(["collector", "manual_admin", "partner_api"]).default("manual_admin"),
    autoVerify: z.boolean().default(false),
  })
  .refine((d) => Boolean(d.marketId || d.marketCode), {
    message: "Either marketId or marketCode is required",
  })
  .refine((d) => Boolean(d.commodityId || d.commodityCode), {
    message: "Either commodityId or commodityCode is required",
  })
  .refine((d) => d.minPrice <= d.maxPrice, {
    message: "minPrice cannot exceed maxPrice",
  })
  .refine((d) => d.avgPrice >= d.minPrice && d.avgPrice <= d.maxPrice, {
    message: "avgPrice must lie between minPrice and maxPrice",
  });

export type PriceObservationInput = z.infer<typeof priceObservationInputSchema>;

function toMoney(val: number): string {
  return val.toFixed(2);
}

export async function ingestPriceObservation(
  rawInput: PriceObservationInput,
  actorId?: string
): Promise<{
  status: "inserted" | "duplicate";
  submissionId: string;
  verificationStatus: "pending" | "verified";
  historyId?: string;
}> {
  const input = priceObservationInputSchema.parse(rawInput);
  const db = getDb();

  const [market] = await db
    .select()
    .from(markets)
    .where(input.marketId ? eq(markets.id, input.marketId) : eq(markets.code, input.marketCode!));
  if (!market) throw notFound("Target market not found", "MARKET_NOT_FOUND");

  const [commodity] = await db
    .select()
    .from(commodities)
    .where(input.commodityId ? eq(commodities.id, input.commodityId) : eq(commodities.code, input.commodityCode!));
  if (!commodity) throw notFound("Target commodity not found", "COMMODITY_NOT_FOUND");

  const sourceCode = input.sourceCode ?? (input.submissionChannel === "manual_admin" ? "manual-admin" : "partner-submission");
  const [source] = await db
    .select()
    .from(dataSources)
    .where(input.sourceId ? eq(dataSources.id, input.sourceId) : eq(dataSources.code, sourceCode));
  if (!source) throw notFound("Target data source not found", "SOURCE_NOT_FOUND");

  const collectedAt = input.collectedAt ?? new Date();
  const minStr = toMoney(input.minPrice);
  const maxStr = toMoney(input.maxPrice);
  const avgStr = toMoney(input.avgPrice);

  const rawHash = sha256Hex(
    [
      market.id,
      commodity.id,
      source.id,
      input.priceDate,
      minStr,
      maxStr,
      avgStr,
      input.currency.toUpperCase(),
      input.unit.toLowerCase(),
    ].join("|")
  );

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: priceSubmissions.id, verificationStatus: priceSubmissions.verificationStatus })
      .from(priceSubmissions)
      .where(
        and(
          eq(priceSubmissions.marketId, market.id),
          eq(priceSubmissions.commodityId, commodity.id),
          eq(priceSubmissions.priceDate, input.priceDate),
          eq(priceSubmissions.sourceId, source.id),
          eq(priceSubmissions.rawHash, rawHash)
        )
      );

    if (existing) {
      return {
        status: "duplicate" as const,
        submissionId: existing.id,
        verificationStatus: existing.verificationStatus as "pending" | "verified",
      };
    }

    const verificationStatus = input.autoVerify ? "verified" : "pending";

    const [submission] = await tx
      .insert(priceSubmissions)
      .values({
        marketId: market.id,
        commodityId: commodity.id,
        sourceId: source.id,
        submittedById: actorId ?? null,
        minPrice: minStr,
        maxPrice: maxStr,
        avgPrice: avgStr,
        currency: input.currency.toUpperCase(),
        unit: input.unit.toLowerCase(),
        priceDate: input.priceDate,
        collectedAt,
        verificationStatus,
        submissionChannel: input.submissionChannel,
        rawHash,
        volumeKg: input.volumeKg !== undefined ? input.volumeKg.toFixed(2) : null,
        remarks: input.remarks ?? null,
        rawPayloadJson: input.rawPayloadJson ?? null,
        verifiedById: input.autoVerify ? (actorId ?? null) : null,
        verifiedAt: input.autoVerify ? new Date() : null,
      })
      .returning();

    await tx.insert(priceVerificationLogs).values({
      submissionId: submission.id,
      actorId: actorId ?? null,
      action: "created",
      previousValuesJson: null,
      newValuesJson: {
        minPrice: minStr,
        maxPrice: maxStr,
        avgPrice: avgStr,
        priceDate: input.priceDate,
        verificationStatus,
      },
      reason: input.remarks ?? "Ingested observation",
    });

    if (!input.autoVerify) {
      return {
        status: "inserted" as const,
        submissionId: submission.id,
        verificationStatus: "pending" as const,
      };
    }

    const historyRow = await promoteToVerifiedTx(tx, submission, actorId ?? null, "Auto-verified upon admin submission");
    return {
      status: "inserted" as const,
      submissionId: submission.id,
      verificationStatus: "verified" as const,
      historyId: historyRow.id,
    };
  });

  if (result.verificationStatus === "verified") {
    await getCache().delPattern("prices:");
  }

  return result;
}

type DbTx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

async function promoteToVerifiedTx(
  tx: DbTx,
  submission: typeof priceSubmissions.$inferSelect,
  actorId: string | null,
  reason: string
) {
  const [historyRow] = await tx
    .insert(priceHistory)
    .values({
      marketId: submission.marketId,
      commodityId: submission.commodityId,
      sourceId: submission.sourceId,
      submissionId: submission.id,
      minPrice: submission.minPrice,
      maxPrice: submission.maxPrice,
      avgPrice: submission.avgPrice,
      currency: submission.currency,
      unit: submission.unit,
      priceDate: submission.priceDate,
      collectedAt: submission.collectedAt,
      verificationStatus: "verified",
      volumeKg: submission.volumeKg,
      remarks: submission.remarks,
    })
    .returning();

  const [currentLatest] = await tx
    .select()
    .from(marketPrices)
    .where(and(eq(marketPrices.marketId, submission.marketId), eq(marketPrices.commodityId, submission.commodityId)));

  if (!currentLatest || submission.priceDate >= currentLatest.priceDate) {
    await tx
      .insert(marketPrices)
      .values({
        marketId: submission.marketId,
        commodityId: submission.commodityId,
        sourceId: submission.sourceId,
        submissionId: submission.id,
        minPrice: submission.minPrice,
        maxPrice: submission.maxPrice,
        avgPrice: submission.avgPrice,
        currency: submission.currency,
        unit: submission.unit,
        priceDate: submission.priceDate,
        collectedAt: submission.collectedAt,
        verificationStatus: "verified",
        volumeKg: submission.volumeKg,
        remarks: submission.remarks,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [marketPrices.marketId, marketPrices.commodityId],
        set: {
          sourceId: submission.sourceId,
          submissionId: submission.id,
          minPrice: submission.minPrice,
          maxPrice: submission.maxPrice,
          avgPrice: submission.avgPrice,
          currency: submission.currency,
          unit: submission.unit,
          priceDate: submission.priceDate,
          collectedAt: submission.collectedAt,
          verificationStatus: "verified",
          volumeKg: submission.volumeKg,
          remarks: submission.remarks,
          updatedAt: new Date(),
        },
      });
  }

  await tx.insert(priceVerificationLogs).values({
    submissionId: submission.id,
    historyId: historyRow.id,
    actorId,
    action: "verified",
    previousValuesJson: { verificationStatus: submission.verificationStatus },
    newValuesJson: {
      verificationStatus: "verified",
      minPrice: submission.minPrice,
      maxPrice: submission.maxPrice,
      avgPrice: submission.avgPrice,
      priceDate: submission.priceDate,
    },
    reason,
  });

  return historyRow;
}

export async function verifySubmission(submissionId: string, actorId: string, reason = "Verified by admin") {
  const db = getDb();
  const outcome = await db.transaction(async (tx) => {
    const [submission] = await tx
      .select()
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, submissionId));
    if (!submission) throw notFound("Price submission not found", "SUBMISSION_NOT_FOUND");
    if (submission.verificationStatus === "verified") {
      throw conflict("Submission is already verified", "ALREADY_VERIFIED");
    }

    const [updated] = await tx
      .update(priceSubmissions)
      .set({
        verificationStatus: "verified",
        verifiedById: actorId,
        verifiedAt: new Date(),
      })
      .where(eq(priceSubmissions.id, submissionId))
      .returning();

    const historyRow = await promoteToVerifiedTx(tx, updated, actorId, reason);
    return { submission: updated, historyRow };
  });

  await getCache().delPattern("prices:");
  return outcome;
}

export async function rejectSubmission(submissionId: string, actorId: string, reason: string) {
  if (!reason || reason.trim().length < 3) {
    throw badRequest("A rejection reason of at least 3 characters is required", "REASON_REQUIRED");
  }
  const db = getDb();
  return db.transaction(async (tx) => {
    const [submission] = await tx
      .select()
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, submissionId));
    if (!submission) throw notFound("Price submission not found", "SUBMISSION_NOT_FOUND");

    const [updated] = await tx
      .update(priceSubmissions)
      .set({
        verificationStatus: "rejected",
        verifiedById: actorId,
        verifiedAt: new Date(),
        remarks: reason.trim(),
      })
      .where(eq(priceSubmissions.id, submissionId))
      .returning();

    await tx.insert(priceVerificationLogs).values({
      submissionId: updated.id,
      actorId,
      action: "rejected",
      previousValuesJson: { verificationStatus: submission.verificationStatus },
      newValuesJson: { verificationStatus: "rejected" },
      reason: reason.trim(),
    });

    return updated;
  });
}

export async function createPriceCorrection(
  historyId: string,
  actorId: string,
  updates: { minPrice: number; maxPrice: number; avgPrice: number; reason: string }
) {
  if (updates.minPrice > updates.maxPrice || updates.avgPrice < updates.minPrice || updates.avgPrice > updates.maxPrice) {
    throw badRequest("Invalid price bounds: minPrice <= avgPrice <= maxPrice required", "INVALID_PRICE_BOUNDS");
  }
  if (!updates.reason || updates.reason.trim().length < 3) {
    throw badRequest("A correction reason is required for audit trail", "REASON_REQUIRED");
  }

  const db = getDb();
  const res = await db.transaction(async (tx) => {
    const [prev] = await tx.select().from(priceHistory).where(eq(priceHistory.id, historyId));
    if (!prev) throw notFound("Historical price record not found", "HISTORY_NOT_FOUND");

    // Append-only correction: never overwrite existing history row; insert revision referencing prior row
    const [revised] = await tx
      .insert(priceHistory)
      .values({
        marketId: prev.marketId,
        commodityId: prev.commodityId,
        sourceId: prev.sourceId,
        submissionId: prev.submissionId,
        minPrice: toMoney(updates.minPrice),
        maxPrice: toMoney(updates.maxPrice),
        avgPrice: toMoney(updates.avgPrice),
        currency: prev.currency,
        unit: prev.unit,
        priceDate: prev.priceDate,
        collectedAt: prev.collectedAt,
        verificationStatus: "verified",
        volumeKg: prev.volumeKg,
        remarks: updates.reason.trim(),
        supersedesHistoryId: prev.id,
      })
      .returning();

    const [latest] = await tx
      .select()
      .from(marketPrices)
      .where(and(eq(marketPrices.marketId, prev.marketId), eq(marketPrices.commodityId, prev.commodityId)));

    if (!latest || prev.priceDate >= latest.priceDate) {
      const [newestForPair] = await tx
        .select()
        .from(priceHistory)
        .where(and(eq(priceHistory.marketId, prev.marketId), eq(priceHistory.commodityId, prev.commodityId)))
        .orderBy(desc(priceHistory.priceDate), desc(priceHistory.recordedAt))
        .limit(1);

      if (newestForPair && newestForPair.id === revised.id) {
        await tx
          .update(marketPrices)
          .set({
            minPrice: revised.minPrice,
            maxPrice: revised.maxPrice,
            avgPrice: revised.avgPrice,
            remarks: revised.remarks,
            updatedAt: new Date(),
          })
          .where(and(eq(marketPrices.marketId, prev.marketId), eq(marketPrices.commodityId, prev.commodityId)));
      }
    }

    await tx.insert(priceVerificationLogs).values({
      submissionId: prev.submissionId,
      historyId: revised.id,
      actorId,
      action: "edited",
      previousValuesJson: {
        historyId: prev.id,
        minPrice: prev.minPrice,
        maxPrice: prev.maxPrice,
        avgPrice: prev.avgPrice,
      },
      newValuesJson: {
        historyId: revised.id,
        minPrice: revised.minPrice,
        maxPrice: revised.maxPrice,
        avgPrice: revised.avgPrice,
      },
      reason: updates.reason.trim(),
    });

    return revised;
  });

  await getCache().delPattern("prices:");
  return res;
}
