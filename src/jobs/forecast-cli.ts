import { runForecastJob } from "./run-forecast";
import { logger } from "../config/logger";
import { closeDb } from "../database";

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
