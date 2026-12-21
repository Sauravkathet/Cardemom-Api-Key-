CREATE TABLE "admin_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"details_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_developers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" text NOT NULL,
	"organization" text,
	"role" text DEFAULT 'developer' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"plan_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_developers_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"developer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"key_prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"scopes" jsonb DEFAULT '["market:read","prices:read","forecasts:read"]'::jsonb NOT NULL,
	"rate_limit_per_min_override" integer,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoke_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "api_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"rate_limit_per_minute" integer DEFAULT 60 NOT NULL,
	"monthly_quota" integer DEFAULT 10000 NOT NULL,
	"max_keys" integer DEFAULT 5 NOT NULL,
	"allowed_environments" jsonb DEFAULT '["development","production"]'::jsonb NOT NULL,
	"price_monthly_usd" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "api_usage_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" text NOT NULL,
	"api_key_id" uuid,
	"developer_id" uuid,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"endpoint_group" text NOT NULL,
	"status_code" integer NOT NULL,
	"latency_ms" integer NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collection_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"status" text NOT NULL,
	"records_fetched" integer DEFAULT 0 NOT NULL,
	"records_inserted" integer DEFAULT 0 NOT NULL,
	"duplicates_skipped" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"duration_ms" integer,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "commodities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" text DEFAULT 'Cardamom' NOT NULL,
	"variety" text NOT NULL,
	"grade" text NOT NULL,
	"unit" text DEFAULT 'kg' NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commodities_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "data_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"source_type" text NOT NULL,
	"country" text DEFAULT 'Nepal' NOT NULL,
	"base_url" text,
	"access_policy_note" text,
	"reliability_score" numeric(5, 2) DEFAULT '80.00' NOT NULL,
	"schedule_cron" text DEFAULT '0 * * * *' NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"config_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_status" text DEFAULT 'idle' NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_sources_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "developer_sessions" (
	"token_digest" text PRIMARY KEY NOT NULL,
	"developer_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "forecast_evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_id" uuid NOT NULL,
	"commodity_id" uuid NOT NULL,
	"horizon_days" integer NOT NULL,
	"model_name" text NOT NULL,
	"model_version" text NOT NULL,
	"mae" numeric(12, 4),
	"rmse" numeric(12, 4),
	"mape" numeric(8, 4),
	"sample_size" integer NOT NULL,
	"train_window_days" integer NOT NULL,
	"backtest_folds" integer DEFAULT 1 NOT NULL,
	"notes" text,
	"evaluated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "forecasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_id" uuid NOT NULL,
	"commodity_id" uuid NOT NULL,
	"horizon_days" integer NOT NULL,
	"forecast_date" text NOT NULL,
	"target_date" text NOT NULL,
	"predicted_price" numeric(12, 2) NOT NULL,
	"lower_bound" numeric(12, 2) NOT NULL,
	"upper_bound" numeric(12, 2) NOT NULL,
	"confidence_level" numeric(4, 2) DEFAULT '0.95' NOT NULL,
	"currency" text DEFAULT 'NPR' NOT NULL,
	"unit" text DEFAULT 'kg' NOT NULL,
	"model_name" text NOT NULL,
	"model_version" text NOT NULL,
	"is_published" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"metrics_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_id" uuid NOT NULL,
	"commodity_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"submission_id" uuid,
	"min_price" numeric(12, 2) NOT NULL,
	"max_price" numeric(12, 2) NOT NULL,
	"avg_price" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'NPR' NOT NULL,
	"unit" text DEFAULT 'kg' NOT NULL,
	"price_date" text NOT NULL,
	"collected_at" timestamp with time zone NOT NULL,
	"verification_status" text DEFAULT 'verified' NOT NULL,
	"volume_kg" numeric(12, 2),
	"remarks" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "markets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"name_ne" text,
	"district" text NOT NULL,
	"province" text NOT NULL,
	"country" text DEFAULT 'Nepal' NOT NULL,
	"market_type" text DEFAULT 'wholesale' NOT NULL,
	"latitude" numeric(9, 6),
	"longitude" numeric(9, 6),
	"timezone" text DEFAULT 'Asia/Kathmandu' NOT NULL,
	"currency" text DEFAULT 'NPR' NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "markets_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "price_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_id" uuid NOT NULL,
	"commodity_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"submission_id" uuid,
	"min_price" numeric(12, 2) NOT NULL,
	"max_price" numeric(12, 2) NOT NULL,
	"avg_price" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'NPR' NOT NULL,
	"unit" text DEFAULT 'kg' NOT NULL,
	"price_date" text NOT NULL,
	"collected_at" timestamp with time zone NOT NULL,
	"verification_status" text DEFAULT 'verified' NOT NULL,
	"volume_kg" numeric(12, 2),
	"remarks" text,
	"supersedes_history_id" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_id" uuid NOT NULL,
	"commodity_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"submitted_by_id" uuid,
	"min_price" numeric(12, 2) NOT NULL,
	"max_price" numeric(12, 2) NOT NULL,
	"avg_price" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'NPR' NOT NULL,
	"unit" text DEFAULT 'kg' NOT NULL,
	"price_date" text NOT NULL,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verification_status" text DEFAULT 'pending' NOT NULL,
	"submission_channel" text DEFAULT 'manual_admin' NOT NULL,
	"raw_hash" text NOT NULL,
	"volume_kg" numeric(12, 2),
	"remarks" text,
	"raw_payload_json" jsonb,
	"verified_by_id" uuid,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_verification_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid,
	"history_id" uuid,
	"actor_id" uuid,
	"action" text NOT NULL,
	"previous_values_json" jsonb,
	"new_values_json" jsonb,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value_json" jsonb NOT NULL,
	"description" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_actor_id_api_developers_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."api_developers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_developers" ADD CONSTRAINT "api_developers_plan_id_api_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."api_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_developer_id_api_developers_id_fk" FOREIGN KEY ("developer_id") REFERENCES "public"."api_developers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_usage_logs" ADD CONSTRAINT "api_usage_logs_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_usage_logs" ADD CONSTRAINT "api_usage_logs_developer_id_api_developers_id_fk" FOREIGN KEY ("developer_id") REFERENCES "public"."api_developers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_runs" ADD CONSTRAINT "collection_runs_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "developer_sessions" ADD CONSTRAINT "developer_sessions_developer_id_api_developers_id_fk" FOREIGN KEY ("developer_id") REFERENCES "public"."api_developers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forecast_evaluations" ADD CONSTRAINT "forecast_evaluations_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forecast_evaluations" ADD CONSTRAINT "forecast_evaluations_commodity_id_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forecasts" ADD CONSTRAINT "forecasts_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forecasts" ADD CONSTRAINT "forecasts_commodity_id_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_prices" ADD CONSTRAINT "market_prices_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_prices" ADD CONSTRAINT "market_prices_commodity_id_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_prices" ADD CONSTRAINT "market_prices_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_prices" ADD CONSTRAINT "market_prices_submission_id_price_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."price_submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_commodity_id_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_submission_id_price_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."price_submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_submissions" ADD CONSTRAINT "price_submissions_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_submissions" ADD CONSTRAINT "price_submissions_commodity_id_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_submissions" ADD CONSTRAINT "price_submissions_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_submissions" ADD CONSTRAINT "price_submissions_submitted_by_id_api_developers_id_fk" FOREIGN KEY ("submitted_by_id") REFERENCES "public"."api_developers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_submissions" ADD CONSTRAINT "price_submissions_verified_by_id_api_developers_id_fk" FOREIGN KEY ("verified_by_id") REFERENCES "public"."api_developers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_verification_logs" ADD CONSTRAINT "price_verification_logs_submission_id_price_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."price_submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_verification_logs" ADD CONSTRAINT "price_verification_logs_history_id_price_history_id_fk" FOREIGN KEY ("history_id") REFERENCES "public"."price_history"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_verification_logs" ADD CONSTRAINT "price_verification_logs_actor_id_api_developers_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."api_developers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_api_developers_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."api_developers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_audit_logs_actor_idx" ON "admin_audit_logs" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "admin_audit_logs_created_idx" ON "admin_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "api_developers_role_idx" ON "api_developers" USING btree ("role");--> statement-breakpoint
CREATE INDEX "api_developers_status_idx" ON "api_developers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "api_keys_dev_idx" ON "api_keys" USING btree ("developer_id");--> statement-breakpoint
CREATE INDEX "api_keys_prefix_idx" ON "api_keys" USING btree ("key_prefix");--> statement-breakpoint
CREATE INDEX "api_keys_revoked_idx" ON "api_keys" USING btree ("revoked_at");--> statement-breakpoint
CREATE INDEX "api_usage_logs_key_created_idx" ON "api_usage_logs" USING btree ("api_key_id","created_at");--> statement-breakpoint
CREATE INDEX "api_usage_logs_dev_created_idx" ON "api_usage_logs" USING btree ("developer_id","created_at");--> statement-breakpoint
CREATE INDEX "api_usage_logs_created_idx" ON "api_usage_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "collection_runs_source_idx" ON "collection_runs" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "collection_runs_started_idx" ON "collection_runs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "commodities_variety_idx" ON "commodities" USING btree ("variety");--> statement-breakpoint
CREATE INDEX "commodities_grade_idx" ON "commodities" USING btree ("grade");--> statement-breakpoint
CREATE INDEX "commodities_active_idx" ON "commodities" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "data_sources_enabled_idx" ON "data_sources" USING btree ("is_enabled");--> statement-breakpoint
CREATE INDEX "developer_sessions_dev_idx" ON "developer_sessions" USING btree ("developer_id");--> statement-breakpoint
CREATE INDEX "forecast_evals_market_commodity_idx" ON "forecast_evaluations" USING btree ("market_id","commodity_id","horizon_days");--> statement-breakpoint
CREATE INDEX "forecasts_market_commodity_horizon_idx" ON "forecasts" USING btree ("market_id","commodity_id","horizon_days");--> statement-breakpoint
CREATE INDEX "forecasts_published_idx" ON "forecasts" USING btree ("is_published","status");--> statement-breakpoint
CREATE UNIQUE INDEX "market_prices_latest_uidx" ON "market_prices" USING btree ("market_id","commodity_id");--> statement-breakpoint
CREATE INDEX "market_prices_date_idx" ON "market_prices" USING btree ("price_date");--> statement-breakpoint
CREATE INDEX "market_prices_status_idx" ON "market_prices" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "markets_country_idx" ON "markets" USING btree ("country");--> statement-breakpoint
CREATE INDEX "markets_district_idx" ON "markets" USING btree ("district");--> statement-breakpoint
CREATE INDEX "markets_active_idx" ON "markets" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "price_history_market_commodity_date_idx" ON "price_history" USING btree ("market_id","commodity_id","price_date");--> statement-breakpoint
CREATE INDEX "price_history_date_idx" ON "price_history" USING btree ("price_date");--> statement-breakpoint
CREATE INDEX "price_history_recorded_idx" ON "price_history" USING btree ("recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "price_submissions_dedup_uidx" ON "price_submissions" USING btree ("market_id","commodity_id","price_date","source_id","raw_hash");--> statement-breakpoint
CREATE INDEX "price_submissions_status_idx" ON "price_submissions" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "price_submissions_date_idx" ON "price_submissions" USING btree ("price_date");--> statement-breakpoint
CREATE INDEX "price_verification_logs_sub_idx" ON "price_verification_logs" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "price_verification_logs_created_idx" ON "price_verification_logs" USING btree ("created_at");