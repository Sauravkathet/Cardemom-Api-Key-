import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const markets = pgTable(
  "markets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    nameNe: text("name_ne"),
    district: text("district").notNull(),
    province: text("province").notNull(),
    country: text("country").notNull().default("Nepal"),
    marketType: text("market_type").notNull().default("wholesale"),
    latitude: numeric("latitude", { precision: 9, scale: 6 }),
    longitude: numeric("longitude", { precision: 9, scale: 6 }),
    timezone: text("timezone").notNull().default("Asia/Kathmandu"),
    currency: text("currency").notNull().default("NPR"),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("markets_country_idx").on(table.country),
    index("markets_district_idx").on(table.district),
    index("markets_active_idx").on(table.isActive),
  ]
);

export const commodities = pgTable(
  "commodities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    category: text("category").notNull().default("Cardamom"),
    variety: text("variety").notNull(),
    grade: text("grade").notNull(),
    unit: text("unit").notNull().default("kg"),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("commodities_variety_idx").on(table.variety),
    index("commodities_grade_idx").on(table.grade),
    index("commodities_active_idx").on(table.isActive),
  ]
);

export const dataSources = pgTable(
  "data_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    sourceType: text("source_type").notNull(), // official_api | public_feed | permitted_scrape | manual_admin | partner
    country: text("country").notNull().default("Nepal"),
    baseUrl: text("base_url"),
    accessPolicyNote: text("access_policy_note"),
    reliabilityScore: numeric("reliability_score", { precision: 5, scale: 2 }).notNull().default("80.00"),
    scheduleCron: text("schedule_cron").notNull().default("0 * * * *"),
    isEnabled: boolean("is_enabled").notNull().default(true),
    configJson: jsonb("config_json").$type<Record<string, unknown>>().notNull().default({}),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastStatus: text("last_status").notNull().default("idle"), // idle | success | failed | blocked
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("data_sources_enabled_idx").on(table.isEnabled)]
);

export const collectionRuns = pgTable(
  "collection_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    status: text("status").notNull(), // running | success | partial | failed | skipped
    recordsFetched: integer("records_fetched").notNull().default(0),
    recordsInserted: integer("records_inserted").notNull().default(0),
    duplicatesSkipped: integer("duplicates_skipped").notNull().default(0),
    errorMessage: text("error_message"),
    durationMs: integer("duration_ms"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("collection_runs_source_idx").on(table.sourceId),
    index("collection_runs_started_idx").on(table.startedAt),
  ]
);

export const apiPlans = pgTable("api_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  rateLimitPerMinute: integer("rate_limit_per_minute").notNull().default(60),
  monthlyQuota: integer("monthly_quota").notNull().default(10000),
  maxKeys: integer("max_keys").notNull().default(5),
  allowedEnvironments: jsonb("allowed_environments").$type<string[]>().notNull().default(["development", "production"]),
  priceMonthlyUsd: numeric("price_monthly_usd", { precision: 10, scale: 2 }).notNull().default("0.00"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const apiDevelopers = pgTable(
  "api_developers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    organization: text("organization"),
    role: text("role").notNull().default("developer"), // developer | admin
    status: text("status").notNull().default("active"), // active | suspended | pending
    emailVerified: boolean("email_verified").notNull().default(false),
    planId: uuid("plan_id").references(() => apiPlans.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("api_developers_role_idx").on(table.role),
    index("api_developers_status_idx").on(table.status),
  ]
);

export const developerSessions = pgTable(
  "developer_sessions",
  {
    tokenDigest: text("token_digest").primaryKey(),
    developerId: uuid("developer_id")
      .notNull()
      .references(() => apiDevelopers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("developer_sessions_dev_idx").on(table.developerId)]
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    developerId: uuid("developer_id")
      .notNull()
      .references(() => apiDevelopers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    environment: text("environment").notNull().default("development"), // development | production
    scopes: jsonb("scopes").$type<string[]>().notNull().default(["market:read", "prices:read", "forecasts:read"]),
    rateLimitPerMinOverride: integer("rate_limit_per_min_override"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokeReason: text("revoke_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("api_keys_dev_idx").on(table.developerId),
    index("api_keys_prefix_idx").on(table.keyPrefix),
    index("api_keys_revoked_idx").on(table.revokedAt),
  ]
);

export const priceSubmissions = pgTable(
  "price_submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    marketId: uuid("market_id")
      .notNull()
      .references(() => markets.id, { onDelete: "restrict" }),
    commodityId: uuid("commodity_id")
      .notNull()
      .references(() => commodities.id, { onDelete: "restrict" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "restrict" }),
    submittedById: uuid("submitted_by_id").references(() => apiDevelopers.id, { onDelete: "set null" }),
    minPrice: numeric("min_price", { precision: 12, scale: 2 }).notNull(),
    maxPrice: numeric("max_price", { precision: 12, scale: 2 }).notNull(),
    avgPrice: numeric("avg_price", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("NPR"),
    unit: text("unit").notNull().default("kg"),
    priceDate: text("price_date").notNull(), // YYYY-MM-DD
    collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
    verificationStatus: text("verification_status").notNull().default("pending"), // pending | verified | rejected
    submissionChannel: text("submission_channel").notNull().default("manual_admin"), // collector | manual_admin | partner_api
    rawHash: text("raw_hash").notNull(),
    volumeKg: numeric("volume_kg", { precision: 12, scale: 2 }),
    remarks: text("remarks"),
    rawPayloadJson: jsonb("raw_payload_json").$type<Record<string, unknown>>(),
    verifiedById: uuid("verified_by_id").references(() => apiDevelopers.id, { onDelete: "set null" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("price_submissions_dedup_uidx").on(
      table.marketId,
      table.commodityId,
      table.priceDate,
      table.sourceId,
      table.rawHash
    ),
    index("price_submissions_status_idx").on(table.verificationStatus),
    index("price_submissions_date_idx").on(table.priceDate),
  ]
);

export const marketPrices = pgTable(
  "market_prices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    marketId: uuid("market_id")
      .notNull()
      .references(() => markets.id, { onDelete: "restrict" }),
    commodityId: uuid("commodity_id")
      .notNull()
      .references(() => commodities.id, { onDelete: "restrict" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "restrict" }),
    submissionId: uuid("submission_id").references(() => priceSubmissions.id, { onDelete: "set null" }),
    minPrice: numeric("min_price", { precision: 12, scale: 2 }).notNull(),
    maxPrice: numeric("max_price", { precision: 12, scale: 2 }).notNull(),
    avgPrice: numeric("avg_price", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("NPR"),
    unit: text("unit").notNull().default("kg"),
    priceDate: text("price_date").notNull(),
    collectedAt: timestamp("collected_at", { withTimezone: true }).notNull(),
    verificationStatus: text("verification_status").notNull().default("verified"),
    volumeKg: numeric("volume_kg", { precision: 12, scale: 2 }),
    remarks: text("remarks"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("market_prices_latest_uidx").on(table.marketId, table.commodityId),
    index("market_prices_date_idx").on(table.priceDate),
    index("market_prices_status_idx").on(table.verificationStatus),
  ]
);

export const priceHistory = pgTable(
  "price_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    marketId: uuid("market_id")
      .notNull()
      .references(() => markets.id, { onDelete: "restrict" }),
    commodityId: uuid("commodity_id")
      .notNull()
      .references(() => commodities.id, { onDelete: "restrict" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "restrict" }),
    submissionId: uuid("submission_id").references(() => priceSubmissions.id, { onDelete: "set null" }),
    minPrice: numeric("min_price", { precision: 12, scale: 2 }).notNull(),
    maxPrice: numeric("max_price", { precision: 12, scale: 2 }).notNull(),
    avgPrice: numeric("avg_price", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("NPR"),
    unit: text("unit").notNull().default("kg"),
    priceDate: text("price_date").notNull(),
    collectedAt: timestamp("collected_at", { withTimezone: true }).notNull(),
    verificationStatus: text("verification_status").notNull().default("verified"),
    volumeKg: numeric("volume_kg", { precision: 12, scale: 2 }),
    remarks: text("remarks"),
    supersedesHistoryId: uuid("supersedes_history_id"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("price_history_market_commodity_date_idx").on(table.marketId, table.commodityId, table.priceDate),
    index("price_history_date_idx").on(table.priceDate),
    index("price_history_recorded_idx").on(table.recordedAt),
  ]
);

export const priceVerificationLogs = pgTable(
  "price_verification_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    submissionId: uuid("submission_id").references(() => priceSubmissions.id, { onDelete: "set null" }),
    historyId: uuid("history_id").references(() => priceHistory.id, { onDelete: "set null" }),
    actorId: uuid("actor_id").references(() => apiDevelopers.id, { onDelete: "set null" }),
    action: text("action").notNull(), // created | verified | rejected | edited
    previousValuesJson: jsonb("previous_values_json").$type<Record<string, unknown> | null>(),
    newValuesJson: jsonb("new_values_json").$type<Record<string, unknown> | null>(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("price_verification_logs_sub_idx").on(table.submissionId),
    index("price_verification_logs_created_idx").on(table.createdAt),
  ]
);

export const forecasts = pgTable(
  "forecasts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    marketId: uuid("market_id")
      .notNull()
      .references(() => markets.id, { onDelete: "restrict" }),
    commodityId: uuid("commodity_id")
      .notNull()
      .references(() => commodities.id, { onDelete: "restrict" }),
    horizonDays: integer("horizon_days").notNull(), // 7 | 15 | 30 | 60 | 90
    forecastDate: text("forecast_date").notNull(), // YYYY-MM-DD when generated
    targetDate: text("target_date").notNull(), // YYYY-MM-DD predicted date
    predictedPrice: numeric("predicted_price", { precision: 12, scale: 2 }).notNull(),
    lowerBound: numeric("lower_bound", { precision: 12, scale: 2 }).notNull(),
    upperBound: numeric("upper_bound", { precision: 12, scale: 2 }).notNull(),
    confidenceLevel: numeric("confidence_level", { precision: 4, scale: 2 }).notNull().default("0.95"),
    currency: text("currency").notNull().default("NPR"),
    unit: text("unit").notNull().default("kg"),
    modelName: text("model_name").notNull(),
    modelVersion: text("model_version").notNull(),
    isPublished: boolean("is_published").notNull().default(true),
    status: text("status").notNull().default("active"), // active | superseded
    metricsJson: jsonb("metrics_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("forecasts_market_commodity_horizon_idx").on(table.marketId, table.commodityId, table.horizonDays),
    index("forecasts_published_idx").on(table.isPublished, table.status),
  ]
);

export const forecastEvaluations = pgTable(
  "forecast_evaluations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    marketId: uuid("market_id")
      .notNull()
      .references(() => markets.id, { onDelete: "restrict" }),
    commodityId: uuid("commodity_id")
      .notNull()
      .references(() => commodities.id, { onDelete: "restrict" }),
    horizonDays: integer("horizon_days").notNull(),
    modelName: text("model_name").notNull(),
    modelVersion: text("model_version").notNull(),
    mae: numeric("mae", { precision: 12, scale: 4 }),
    rmse: numeric("rmse", { precision: 12, scale: 4 }),
    mape: numeric("mape", { precision: 8, scale: 4 }),
    sampleSize: integer("sample_size").notNull(),
    trainWindowDays: integer("train_window_days").notNull(),
    backtestFolds: integer("backtest_folds").notNull().default(1),
    notes: text("notes"),
    evaluatedAt: timestamp("evaluated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("forecast_evals_market_commodity_idx").on(table.marketId, table.commodityId, table.horizonDays),
  ]
);

export const apiUsageLogs = pgTable(
  "api_usage_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requestId: text("request_id").notNull(),
    apiKeyId: uuid("api_key_id").references(() => apiKeys.id, { onDelete: "set null" }),
    developerId: uuid("developer_id").references(() => apiDevelopers.id, { onDelete: "set null" }),
    method: text("method").notNull(),
    path: text("path").notNull(),
    endpointGroup: text("endpoint_group").notNull(),
    statusCode: integer("status_code").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("api_usage_logs_key_created_idx").on(table.apiKeyId, table.createdAt),
    index("api_usage_logs_dev_created_idx").on(table.developerId, table.createdAt),
    index("api_usage_logs_created_idx").on(table.createdAt),
  ]
);

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  valueJson: jsonb("value_json").$type<unknown>().notNull(),
  description: text("description"),
  updatedBy: uuid("updated_by").references(() => apiDevelopers.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminAuditLogs = pgTable(
  "admin_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: uuid("actor_id").references(() => apiDevelopers.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    detailsJson: jsonb("details_json").$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("admin_audit_logs_actor_idx").on(table.actorId),
    index("admin_audit_logs_created_idx").on(table.createdAt),
  ]
);
