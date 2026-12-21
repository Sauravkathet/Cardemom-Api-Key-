import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  APP_BASE_URL: z.string().url().default("http://localhost:4000"),
  PUBLIC_API_BASE_URL: z.string().url().default("http://localhost:4000/v1"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  TEST_DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional().default(""),
  API_KEY_PEPPER: z.string().min(16, "API_KEY_PEPPER must be at least 16 characters"),
  SESSION_SECRET: z.string().min(16, "SESSION_SECRET must be at least 16 characters"),
  BOOTSTRAP_ADMIN_EMAIL: z.string().email().optional().default("admin@cardamomapi.local"),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional().default(""),
  CORS_ORIGINS: z.string().optional().default("*"),
  COLLECTION_INTERVAL_MINUTES: z.coerce.number().int().positive().default(60),
  FORECAST_INTERVAL_HOURS: z.coerce.number().int().positive().default(24),
  PYTHON_BIN: z.string().default("python3"),
  FORECAST_MIN_OBSERVATIONS: z.coerce.number().int().positive().default(14),
  COMTRADE_SUBSCRIPTION_KEY: z.string().optional().default(""),
  CUSTOM_MARKET_FEED_URL: z.string().optional().default(""),
  CUSTOM_MARKET_FEED_TOKEN: z.string().optional().default(""),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
