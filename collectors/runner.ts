import { BaseCollector, type CollectorResult } from "./shared/base-collector";
import { KalimatiCollector } from "./nepal/kalimati.collector";
import { CustomFeedCollector } from "./nepal/custom-feed.collector";
import { UnComtradeCollector } from "./international/un-comtrade.collector";
import { logger } from "../src/config/logger";
import { closeDb } from "../src/database";

const REGISTERED_COLLECTORS: BaseCollector[] = [
  new KalimatiCollector(),
  new CustomFeedCollector(),
  new UnComtradeCollector(),
];

export function getRegisteredCollectorCodes(): string[] {
  return REGISTERED_COLLECTORS.map((c) => c.sourceCode);
}

export async function runAllCollectors(options?: { sourceCode?: string; autoVerify?: boolean }): Promise<CollectorResult[]> {
  const targets = options?.sourceCode
    ? REGISTERED_COLLECTORS.filter((c) => c.sourceCode === options.sourceCode)
    : REGISTERED_COLLECTORS;

  const results: CollectorResult[] = [];
  for (const collector of targets) {
    const res = await collector.run({ autoVerify: options?.autoVerify });
    results.push(res);
  }
  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sourceCode = process.argv[2];
  runAllCollectors({ sourceCode })
    .then(async (results) => {
      logger.info({ results }, "Collector run finished");
      await closeDb();
    })
    .catch(async (err) => {
      logger.error({ err }, "Collector runner crashed");
      await closeDb();
      process.exit(1);
    });
}
