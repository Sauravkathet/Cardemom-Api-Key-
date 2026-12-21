import { BaseCollector, fetchWithRetry, type CollectedObservation } from "../shared/base-collector";

interface KalimatiItem {
  commodityname?: string;
  commodityunit?: string;
  minprice?: string | number;
  maxprice?: string | number;
  avgprice?: string | number;
}

interface KalimatiApiResponse {
  date?: string;
  prices?: KalimatiItem[];
}

export class KalimatiCollector extends BaseCollector {
  readonly sourceCode = "kalimati-public-board";

  protected async collect(sourceConfig: Record<string, unknown>): Promise<{
    observations: CollectedObservation[];
    note?: string;
  }> {
    const timeoutMs = typeof sourceConfig.timeoutMs === "number" ? sourceConfig.timeoutMs : 8000;
    const url = "https://kalimatimarket.gov.np/api/daily-prices/en";

    const res = await fetchWithRetry(url, { timeoutMs, retries: 1 });
    if (res.status === 403 || res.status === 401 || res.status === 429) {
      throw new Error(`Kalimati public API returned HTTP ${res.status} (access restricted or rate-limited)`);
    }
    if (!res.ok) {
      throw new Error(`Kalimati API HTTP ${res.status}`);
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("json")) {
      return {
        observations: [],
        note: "Kalimati endpoint returned non-JSON response (possible maintenance or interstitial page); skipped cleanly.",
      };
    }

    const payload = (await res.json()) as KalimatiApiResponse;
    const items = Array.isArray(payload.prices) ? payload.prices : [];
    const priceDate =
      typeof payload.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.date)
        ? payload.date
        : new Date().toISOString().slice(0, 10);

    const observations: CollectedObservation[] = [];
    for (const item of items) {
      const name = String(item.commodityname ?? "").toLowerCase();
      if (!name.includes("cardamom") && !name.includes("alaichi") && !name.includes("अलैंची")) {
        continue;
      }
      const minPrice = Number(item.minprice);
      const maxPrice = Number(item.maxprice);
      const avgPrice = Number(item.avgprice);
      if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || !Number.isFinite(avgPrice) || avgPrice <= 0) {
        continue;
      }
      observations.push({
        marketCode: "kathmandu",
        commodityCode: name.includes("green") ? "green-cardamom-export" : "large-cardamom-ramsey-grade-a",
        minPrice: Math.min(minPrice, avgPrice),
        maxPrice: Math.max(maxPrice, avgPrice),
        avgPrice,
        currency: "NPR",
        unit: String(item.commodityunit ?? "kg").toLowerCase(),
        priceDate,
        remarks: `Collected from Kalimati public board (${item.commodityname})`,
        rawPayloadJson: item as unknown as Record<string, unknown>,
      });
    }

    if (observations.length === 0) {
      return {
        observations: [],
        note: `Kalimati daily sheet responded (${items.length} items) but contained no cardamom entries for ${priceDate}.`,
      };
    }

    return { observations };
  }
}
