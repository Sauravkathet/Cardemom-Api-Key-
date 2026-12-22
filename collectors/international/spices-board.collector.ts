import { execFile } from "node:child_process";
import https from "node:https";
import { promisify } from "node:util";
import * as cheerio from "cheerio";
import { BaseCollector, type CollectedObservation } from "../shared/base-collector";

const execFileAsync = promisify(execFile);

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

function fetchHtmlIpv4(url: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        family: 4,
        timeout: timeoutMs,
        headers: {
          "User-Agent": "CardamomMarketAPI/1.0 (+https://cardamomapi.local; public-data-collector)",
          Accept: "text/html,application/xhtml+xml",
        },
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          fetchHtmlIpv4(new URL(res.headers.location, url).toString(), timeoutMs).then(resolve, reject);
          return;
        }
        if (!res.statusCode || res.statusCode >= 400) {
          reject(new Error(`Spices Board India returned HTTP ${res.statusCode ?? "unknown"}`));
          return;
        }
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => resolve(data));
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error(`Spices Board India request timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
  });
}

function parseAuctionDate(raw: string): string | null {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(raw.trim());
  if (!match) return null;
  const day = match[1].padStart(2, "0");
  const month = MONTH_MAP[match[2].toLowerCase()];
  const year = match[3];
  if (!month) return null;
  return `${year}-${month}-${day}`;
}

function mapMarketCode(rawMarket: string): string | null {
  const lower = rawMarket.trim().toLowerCase();
  if (lower.includes("siliguri")) return "siliguri";
  if (lower.includes("gangtok")) return "gangtok";
  if (lower.includes("singtam")) return "singtam";
  return null;
}

function mapCommodityCode(rawType: string): string | null {
  const lower = rawType.trim().toLowerCase();
  if (lower.includes("badadana") || lower.includes("bold")) return "large-cardamom-badadana";
  if (lower.includes("chotadana") || lower.includes("small")) return "large-cardamom-chotadana";
  return null;
}

async function fetchHtml(url: string, timeoutMs: number): Promise<string> {
  // Prefer curl IPv4 when available because indianspices.com stalls on some Node TLS/undici handshakes
  try {
    const maxTimeSec = String(Math.max(10, Math.ceil(timeoutMs / 1000)));
    const { stdout } = await execFileAsync(
      "curl",
      ["-4", "-sSL", "--max-time", maxTimeSec, "-H", "User-Agent: CardamomMarketAPI/1.0", url],
      { maxBuffer: 5 * 1024 * 1024, timeout: timeoutMs + 3000 }
    );
    if (stdout && stdout.includes("<table")) return stdout;
  } catch {
    // Fall back to Node https IPv4
  }
  return fetchHtmlIpv4(url, timeoutMs);
}

export class SpicesBoardCollector extends BaseCollector {
  readonly sourceCode = "spices-board-india";

  protected async collect(sourceConfig: Record<string, unknown>): Promise<{
    observations: CollectedObservation[];
    note?: string;
  }> {
    const timeoutMs = typeof sourceConfig.timeoutMs === "number" ? Math.max(sourceConfig.timeoutMs, 25000) : 25000;
    const url = "https://www.indianspices.com/marketing/price/domestic/daily-price-large.html";

    const html = await fetchHtml(url, timeoutMs);
    const $ = cheerio.load(html);
    const observations: CollectedObservation[] = [];

    $("table tr").each((_i, tr) => {
      const cells = $(tr)
        .find("td")
        .map((_j, td) => $(td).text().replace(/\s+/g, " ").trim())
        .get();

      if (cells.length < 5) return;
      const [sno, dateRaw, marketRaw, typeRaw, priceRaw] = cells;
      if (!/^\d+$/.test(sno)) return;

      const priceDate = parseAuctionDate(dateRaw);
      const marketCode = mapMarketCode(marketRaw);
      const commodityCode = mapCommodityCode(typeRaw);
      const price = Number(priceRaw.replace(/,/g, ""));

      if (!priceDate || !marketCode || !commodityCode || !Number.isFinite(price) || price <= 0) {
        return;
      }

      observations.push({
        marketCode,
        commodityCode,
        minPrice: price,
        maxPrice: price,
        avgPrice: price,
        currency: "INR",
        unit: "kg",
        priceDate,
        remarks: `Spices Board India Daily Auction (${marketRaw}, ${typeRaw})`,
        rawPayloadJson: { sno, dateRaw, marketRaw, typeRaw, priceRaw, url },
      });
    });

    if (observations.length === 0) {
      return {
        observations: [],
        note: "Spices Board India page loaded but no parseable Large Cardamom auction rows were found.",
      };
    }

    return { observations };
  }
}
