import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, getDb } from "./index";
import { logger } from "../config/logger";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveMigrationsFolder(): string {
  const local = path.resolve(__dirname, "migrations");
  if (fs.existsSync(local)) return local;
  return path.resolve(process.cwd(), "src/database/migrations");
}

export async function runMigrations(): Promise<void> {
  const db = getDb();
  const migrationsFolder = resolveMigrationsFolder();
  await migrate(db, { migrationsFolder });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations()
    .then(async () => {
      logger.info("Database migrations applied successfully.");
      await closeDb();
    })
    .catch(async (err) => {
      logger.error({ err }, "Database migration failed.");
      await closeDb();
      process.exit(1);
    });
}
