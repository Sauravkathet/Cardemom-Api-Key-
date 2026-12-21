import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL ?? "postgresql://localhost:5432/cardamom_market_api";

export default defineConfig({
  schema: "./src/database/schema.ts",
  out: "./src/database/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url,
  },
});
