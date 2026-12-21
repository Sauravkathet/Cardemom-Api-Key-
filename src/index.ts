import { createApp } from "./app";
import { getEnv } from "./config/env";
import { logger } from "./config/logger";
import { closeDb, getDb } from "./database";
import { closeCache } from "./utils/cache";
import { sql } from "drizzle-orm";

async function start() {
  const env = getEnv();
  const db = getDb();

  // Verify database connectivity on boot
  await db.execute(sql`SELECT 1`);

  const app = createApp();
  const server = app.listen(env.PORT, "0.0.0.0", () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "Cardamom Market API Platform listening");
  });

  let shuttingDown = false;
  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down Cardamom Market API gracefully...");
    server.close(async () => {
      await Promise.allSettled([closeCache(), closeDb()]);
      logger.info("HTTP server, cache, and database pool closed.");
      process.exit(0);
    });

    setTimeout(() => {
      logger.error("Forced shutdown after 8s timeout");
      process.exit(1);
    }, 8000);
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start().catch(async (err) => {
  logger.error({ err }, "Failed to start Cardamom Market API server");
  await Promise.allSettled([closeCache(), closeDb()]);
  process.exit(1);
});
