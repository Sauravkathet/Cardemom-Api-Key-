import { runAllCollectors } from "./runner";
import { logger } from "../src/config/logger";
import { closeDb } from "../src/database";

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
