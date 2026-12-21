import { z } from "zod";
import { BaseCollector, fetchWithRetry, type CollectedObservation } from "../shared/base-collector";
import { getEnv } from "../../src/config/env";

const externalFeedItemSchema = z.object({
  marketCode: z.string().min(1),
  commodityCode: z.string().min(1),
  minPrice: z.coerce.number().positive(),
  maxPrice: z.coerce.number().positive(),
  avgPrice: z.coerce.number().positive(),
  currency: z.string().default("NPR"),
  unit: z.string().default("kg"),
  priceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  volumeKg: z.coerce.number().nonnegative().optional(),
  remarks: z.string().optional(),
});

export class CustomFeedCollector extends BaseCollector {
  readonly sourceCode = "custom-market-feed";

  protected async collect(): Promise<{
    observations: CollectedObservation[];
    note?: string;
  }> {
    const env = getEnv();
    if (!env.CUSTOM_MARKET_FEED_URL) {
      return {
        observations: [],
        note: "CUSTOM_MARKET_FEED_URL is not configured; skipped.",
      };
    }

    const headers: Record<string, string> = {};
    if (env.CUSTOM_MARKET_FEED_TOKEN) {
      headers.Authorization = `Bearer ${env.CUSTOM_MARKET_FEED_TOKEN}`;
    }

    const res = await fetchWithRetry(env.CUSTOM_MARKET_FEED_URL, { headers, timeoutMs: 10000 });
    if (!res.ok) {
      throw new Error(`Custom feed returned HTTP ${res.status}`);
    }

    const body = (await res.json()) as { data?: unknown } | unknown[];
    const list = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [];
    const observations: CollectedObservation[] = [];

    for (const raw of list) {
      const parsed = externalFeedItemSchema.safeParse(raw);
      if (parsed.success) {
        observations.push({
          ...parsed.data,
          rawPayloadJson: raw as Record<string, unknown>,
        });
      }
    }

    return {
      observations,
      note: observations.length === 0 ? "Custom feed returned 0 valid cardamom records." : undefined,
    };
  }
}
