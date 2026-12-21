import { getEnv } from "./config/env";
import { logger } from "./config/logger";
import { closeDb } from "./database";
import { runAllCollectors } from "../collectors/runner";
import { runForecastJob } from "./jobs/run-forecast";

let runningCollect = false;
let runningForecast = false;

async function safeCollect() {
  if (runningCollect) return;
  runningCollect = true;
  try {
    const results = await runAllCollectors();
    logger.info({ results }, "Scheduled collection cycle completed");
  } catch (err) {
    logger.error({ err }, "Scheduled collection cycle error");
  } finally {
    runningCollect = false;
  }
}

async function safeForecast() {
  if (runningForecast) return;
  runningForecast = true;
  try {
    const summary = await runForecastJob();
    logger.info({ summary }, "Scheduled forecasting cycle completed");
  } catch (err) {
    logger.error({ err }, "Scheduled forecasting cycle error");
  } finally {
    runningForecast = false;
  }
}

async function startWorker() {
  const env = getEnv();
  const collectMs = env.COLLECTION_INTERVAL_MINUTES * 60_000;
  const forecastMs = env.FORECAST_INTERVAL_HOURS * 3600_000;

  logger.info(
    {
      collectionIntervalMinutes: env.COLLECTION_INTERVAL_MINUTES,
      forecastIntervalHours: env.FORECAST_INTERVAL_HOURS,
    },
    "Cardamom Market background worker started"
  );

  // Run initial collection shortly after boot
  await safeCollect();
  await safeForecast();

  const collectTimer = setInterval(() => void safeCollect(), collectMs);
  const forecastTimer = setInterval(() => void safeForecast(), forecastMs);

  async function shutdown(signal: string) {
    logger.info({ signal }, "Worker shutting down...");
    clearInterval(collectTimer);
    clearInterval(forecastTimer);
    await closeDb();
    process.exit(0);
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

startWorker().catch(async (err) => {
  logger.error({ err }, "Worker failed to start");
  await closeDb();
  process.exit(1);
});
