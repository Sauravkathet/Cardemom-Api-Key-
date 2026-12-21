import { BaseCollector, fetchWithRetry, type CollectedObservation } from "../shared/base-collector";
import { getEnv } from "../../src/config/env";

interface ComtradeRow {
  period?: string | number;
  reporterCode?: number;
  reporterDesc?: string;
  cmdCode?: string;
  primaryValue?: number;
  netWgt?: number;
}

/**
 * Queries official UN Comtrade public preview / subscription API for HS 090831 (Cardamoms, neither crushed nor ground).
 * Computes authentic unit trade value (USD/kg) when weight and trade value are reported.
 */
export class UnComtradeCollector extends BaseCollector {
  readonly sourceCode = "un-comtrade-cardamom";

  protected async collect(sourceConfig: Record<string, unknown>): Promise<{
    observations: CollectedObservation[];
    note?: string;
  }> {
    const env = getEnv();
    const timeoutMs = typeof sourceConfig.timeoutMs === "number" ? sourceConfig.timeoutMs : 10000;
    const year = new Date().getUTCFullYear() - 1;

    const baseEndpoint = env.COMTRADE_SUBSCRIPTION_KEY
      ? "https://comtradeapi.un.org/data/v1/get/C/A/HS"
      : "https://comtradeapi.un.org/public/v1/preview/C/A/HS";

    // Reporter 524 = Nepal, 699 = India, 784 = UAE; Commodity 090831 = Cardamoms whole; partnerCode=0 = World aggregate
    const url = `${baseEndpoint}?reporterCode=524,699,784&period=${year}&cmdCode=090831&flowCode=X&partnerCode=0&motCode=0&customsCode=C00`;

    const headers: Record<string, string> = {};
    if (env.COMTRADE_SUBSCRIPTION_KEY) {
      headers["Ocp-Apim-Subscription-Key"] = env.COMTRADE_SUBSCRIPTION_KEY;
    }

    const res = await fetchWithRetry(url, { headers, timeoutMs, retries: 1 });
    if (!res.ok) {
      throw new Error(`UN Comtrade API returned HTTP ${res.status}`);
    }

    const json = (await res.json()) as { data?: ComtradeRow[] };
    const rows = Array.isArray(json.data) ? json.data : [];
    const observations: CollectedObservation[] = [];

    for (const row of rows) {
      const valueUsd = Number(row.primaryValue);
      const netWgtKg = Number(row.netWgt);
      if (!Number.isFinite(valueUsd) || !Number.isFinite(netWgtKg) || netWgtKg <= 0 || valueUsd <= 0) {
        continue;
      }
      const unitUsdPerKg = Number((valueUsd / netWgtKg).toFixed(2));
      const marketCode =
        row.reporterCode === 524
          ? "birtamode"
          : row.reporterCode === 699
          ? "siliguri"
          : row.reporterCode === 784
          ? "dubai"
          : null;
      if (!marketCode) continue;

      const periodStr = String(row.period ?? year);
      const priceDate = `${periodStr.slice(0, 4)}-12-31`;

      observations.push({
        marketCode,
        commodityCode: row.reporterCode === 784 ? "green-cardamom-export" : "large-cardamom-sikkim-faq",
        minPrice: unitUsdPerKg,
        maxPrice: unitUsdPerKg,
        avgPrice: unitUsdPerKg,
        currency: "USD",
        unit: "kg",
        priceDate,
        volumeKg: Math.round(netWgtKg),
        remarks: `UN Comtrade HS 090831 annual unit export value (${row.reporterDesc ?? marketCode})`,
        rawPayloadJson: row as unknown as Record<string, unknown>,
      });
    }

    if (observations.length === 0) {
      return {
        observations: [],
        note: `UN Comtrade responded (${rows.length} rows) with no complete netWgt/primaryValue pairs for ${year}.`,
      };
    }

    return { observations };
  }
}
