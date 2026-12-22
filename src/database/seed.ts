import { eq } from "drizzle-orm";
import {
  apiDevelopers,
  apiPlans,
  commodities,
  dataSources,
  markets,
  systemSettings,
} from "./schema";
import { closeDb, getDb } from "./index";
import { getEnv } from "../config/env";
import { hashPassword } from "../utils/crypto";
import { logger } from "../config/logger";

export async function seedReferenceData(): Promise<void> {
  const db = getDb();
  const env = getEnv();

  // 1. Seed API Plans
  const planRows = [
    {
      code: "free",
      name: "Developer Free",
      description: "Entry tier for testing & small prototypes. Access to verified public market data.",
      rateLimitPerMinute: 30,
      monthlyQuota: 5000,
      maxKeys: 2,
      allowedEnvironments: ["development", "production"],
      priceMonthlyUsd: "0.00",
    },
    {
      code: "starter",
      name: "Agri Starter",
      description: "Production tier for cooperatives, trading desks, and mobile integrations.",
      rateLimitPerMinute: 120,
      monthlyQuota: 50000,
      maxKeys: 5,
      allowedEnvironments: ["development", "production"],
      priceMonthlyUsd: "29.00",
    },
    {
      code: "growth",
      name: "Export Growth",
      description: "High-throughput market feeds, historical export queries, and forecast endpoints.",
      rateLimitPerMinute: 600,
      monthlyQuota: 500000,
      maxKeys: 15,
      allowedEnvironments: ["development", "production"],
      priceMonthlyUsd: "99.00",
    },
    {
      code: "enterprise",
      name: "Enterprise & Institutional",
      description: "Dedicated SLAs, partner submission access, and custom rate limits.",
      rateLimitPerMinute: 2000,
      monthlyQuota: 5000000,
      maxKeys: 50,
      allowedEnvironments: ["development", "production"],
      priceMonthlyUsd: "399.00",
    },
    {
      code: "internal",
      name: "Internal Platform Consumer",
      description: "Dedicated tier for internal Cardamom ecosystem applications.",
      rateLimitPerMinute: 5000,
      monthlyQuota: 20000000,
      maxKeys: 10,
      allowedEnvironments: ["development", "production"],
      priceMonthlyUsd: "0.00",
    },
  ];

  for (const plan of planRows) {
    await db
      .insert(apiPlans)
      .values(plan)
      .onConflictDoUpdate({
        target: apiPlans.code,
        set: {
          name: plan.name,
          description: plan.description,
          rateLimitPerMinute: plan.rateLimitPerMinute,
          monthlyQuota: plan.monthlyQuota,
          maxKeys: plan.maxKeys,
          allowedEnvironments: plan.allowedEnvironments,
          priceMonthlyUsd: plan.priceMonthlyUsd,
          updatedAt: new Date(),
        },
      });
  }

  // 2. Seed Markets (Nepal + International)
  const marketRows = [
    {
      code: "birtamode",
      name: "Birtamode Cardamom Export Terminal",
      nameNe: "बिर्तामोड अलैंची निर्यात केन्द्र",
      district: "Jhapa",
      province: "Koshi Province",
      country: "Nepal",
      marketType: "export_hub",
      latitude: "26.643800",
      longitude: "87.989600",
      timezone: "Asia/Kathmandu",
      currency: "NPR",
      description: "Primary Nepal wholesale and export trading hub for Large Cardamom.",
    },
    {
      code: "ilam",
      name: "Ilam Chowk Mandi",
      nameNe: "इलाम चोक बजार मण्डी",
      district: "Ilam",
      province: "Koshi Province",
      country: "Nepal",
      marketType: "wholesale",
      latitude: "26.909400",
      longitude: "87.928200",
      timezone: "Asia/Kathmandu",
      currency: "NPR",
      description: "Core hill production collection and wholesale mandi in Ilam.",
    },
    {
      code: "taplejung",
      name: "Phungling Wholesale Market",
      nameNe: "फुङलिङ थोक मण्डी",
      district: "Taplejung",
      province: "Koshi Province",
      country: "Nepal",
      marketType: "wholesale",
      latitude: "27.354700",
      longitude: "87.668400",
      timezone: "Asia/Kathmandu",
      currency: "NPR",
      description: "High-altitude cardamom aggregation hub in Taplejung district.",
    },
    {
      code: "panchthar",
      name: "Phidim Agricultural Mandi",
      nameNe: "फिदिम कृषि मण्डी",
      district: "Panchthar",
      province: "Koshi Province",
      country: "Nepal",
      marketType: "wholesale",
      latitude: "27.143600",
      longitude: "87.765600",
      timezone: "Asia/Kathmandu",
      currency: "NPR",
      description: "District trading center in Panchthar cardamom belt.",
    },
    {
      code: "sankhuwasabha",
      name: "Khandbari Spice Collection Center",
      nameNe: "खाँदबारी मसला संकलन केन्द्र",
      district: "Sankhuwasabha",
      province: "Koshi Province",
      country: "Nepal",
      marketType: "wholesale",
      latitude: "27.375200",
      longitude: "87.207300",
      timezone: "Asia/Kathmandu",
      currency: "NPR",
      description: "Khandbari wholesale collection hub for Sankhuwasabha.",
    },
    {
      code: "kathmandu",
      name: "Kalimati Agro Terminal",
      nameNe: "कालिमाटी कृषि उपज बजार",
      district: "Kathmandu",
      province: "Bagmati Province",
      country: "Nepal",
      marketType: "wholesale",
      latitude: "27.699500",
      longitude: "85.299500",
      timezone: "Asia/Kathmandu",
      currency: "NPR",
      description: "National domestic spice & agricultural terminal in Kathmandu.",
    },
    {
      code: "siliguri",
      name: "Siliguri Spice Trade Center",
      nameNe: "सिलिगुडी मसला बजार",
      district: "Darjeeling",
      province: "West Bengal",
      country: "India",
      marketType: "international_benchmark",
      latitude: "26.727100",
      longitude: "88.395300",
      timezone: "Asia/Kolkata",
      currency: "INR",
      description: "Major cross-border South Asian large cardamom wholesale destination.",
    },
    {
      code: "gangtok",
      name: "Gangtok Large Cardamom Auction",
      nameNe: "गान्तोक लिलामी केन्द्र",
      district: "Gangtok",
      province: "Sikkim",
      country: "India",
      marketType: "auction",
      latitude: "27.331400",
      longitude: "88.613800",
      timezone: "Asia/Kolkata",
      currency: "INR",
      description: "Sikkim large cardamom benchmark auction reference.",
    },
    {
      code: "singtam",
      name: "Singtam Large Cardamom Auction",
      nameNe: "सिङताम लिलामी केन्द्र",
      district: "Gangtok",
      province: "Sikkim",
      country: "India",
      marketType: "auction",
      latitude: "27.234200",
      longitude: "88.496900",
      timezone: "Asia/Kolkata",
      currency: "INR",
      description: "Spices Board India Singtam daily auction center for Large Cardamom.",
    },
    {
      code: "dubai",
      name: "Dubai Al Aweer / Deira Spice Reference",
      nameNe: "दुबई मसला निर्यात बजार",
      district: "Dubai",
      province: "Dubai",
      country: "UAE",
      marketType: "international_benchmark",
      latitude: "25.271200",
      longitude: "55.298100",
      timezone: "Asia/Dubai",
      currency: "USD",
      description: "Gulf re-export and international spice reference market.",
    },
  ];

  for (const m of marketRows) {
    await db
      .insert(markets)
      .values(m)
      .onConflictDoUpdate({
        target: markets.code,
        set: {
          name: m.name,
          nameNe: m.nameNe,
          district: m.district,
          province: m.province,
          country: m.country,
          marketType: m.marketType,
          latitude: m.latitude,
          longitude: m.longitude,
          timezone: m.timezone,
          currency: m.currency,
          description: m.description,
          updatedAt: new Date(),
        },
      });
  }

  // 3. Seed Commodities
  const commodityRows = [
    {
      code: "large-cardamom-ramsey-grade-a",
      name: "Large Cardamom (Ramsey) - Grade A",
      category: "Large Cardamom",
      variety: "Ramsey",
      grade: "Grade A",
      unit: "kg",
      description: "Bold 8mm+ smoke-free cured large cardamom, <=11% moisture, tail-trimmed.",
    },
    {
      code: "large-cardamom-ramsey-grade-b",
      name: "Large Cardamom (Ramsey) - Grade B",
      category: "Large Cardamom",
      variety: "Ramsey",
      grade: "Grade B",
      unit: "kg",
      description: "Standard medium large cardamom capsules from mid-hill Nepal belts.",
    },
    {
      code: "large-cardamom-golsey-grade-a",
      name: "Large Cardamom (Golsey) - Grade A",
      category: "Large Cardamom",
      variety: "Golsey",
      grade: "Grade A",
      unit: "kg",
      description: "High-altitude round premium capsule variety (1400-2000m).",
    },
    {
      code: "large-cardamom-varlangey-grade-a",
      name: "Large Cardamom (Varlangey) - Grade A",
      category: "Large Cardamom",
      variety: "Varlangey",
      grade: "Grade A",
      unit: "kg",
      description: "Lower-belt early-harvest large cardamom cultivar.",
    },
    {
      code: "large-cardamom-dambersai-standard",
      name: "Large Cardamom (Dambersai) - Standard",
      category: "Large Cardamom",
      variety: "Dambersai",
      grade: "Standard",
      unit: "kg",
      description: "Traditional hardy cultivar traded in eastern hill mandis.",
    },
    {
      code: "large-cardamom-sikkim-faq",
      name: "Sikkim Large Cardamom - FAQ",
      category: "Large Cardamom",
      variety: "Sikkim Large",
      grade: "FAQ",
      unit: "kg",
      description: "Fair Average Quality benchmark traded at Indian auction centers.",
    },
    {
      code: "large-cardamom-badadana",
      name: "Large Cardamom - Badadana",
      category: "Large Cardamom",
      variety: "Large Cardamom",
      grade: "Badadana",
      unit: "kg",
      description: "Bold/large grade (Badadana) traded at Spices Board India auctions.",
    },
    {
      code: "large-cardamom-chotadana",
      name: "Large Cardamom - Chotadana",
      category: "Large Cardamom",
      variety: "Large Cardamom",
      grade: "Chotadana",
      unit: "kg",
      description: "Small/medium grade (Chotadana) traded at Spices Board India auctions.",
    },
    {
      code: "green-cardamom-export",
      name: "Small Green Cardamom - Export Reference",
      category: "Green Cardamom",
      variety: "Malabar/8mm",
      grade: "Grade A",
      unit: "kg",
      description: "International green cardamom benchmark for cross-commodity comparison.",
    },
  ];

  for (const c of commodityRows) {
    await db
      .insert(commodities)
      .values(c)
      .onConflictDoUpdate({
        target: commodities.code,
        set: {
          name: c.name,
          category: c.category,
          variety: c.variety,
          grade: c.grade,
          unit: c.unit,
          description: c.description,
          updatedAt: new Date(),
        },
      });
  }

  // 4. Seed Data Sources
  const sourceRows = [
    {
      code: "manual-admin",
      name: "Verified Admin Market Desk",
      sourceType: "manual_admin",
      country: "Nepal",
      baseUrl: null,
      accessPolicyNote: "Direct verified entry by authorized market administrators.",
      reliabilityScore: "98.00",
      scheduleCron: "manual",
      isEnabled: true,
      configJson: {},
    },
    {
      code: "partner-submission",
      name: "Authorized Mandi Partner Feed",
      sourceType: "partner",
      country: "Nepal",
      baseUrl: null,
      accessPolicyNote: "Authenticated partner API submissions pending/verified by admin.",
      reliabilityScore: "92.00",
      scheduleCron: "manual",
      isEnabled: true,
      configJson: {},
    },
    {
      code: "kalimati-public-board",
      name: "Kalimati Fruits & Vegetable Market Board (Public)",
      sourceType: "public_feed",
      country: "Nepal",
      baseUrl: "https://kalimatimarket.gov.np/api/daily-prices/en",
      accessPolicyNote: "Publicly accessible government market board JSON/HTML check; skips gracefully if cardamom is absent or endpoint changes.",
      reliabilityScore: "90.00",
      scheduleCron: "0 */6 * * *",
      isEnabled: true,
      configJson: { timeoutMs: 8000 },
    },
    {
      code: "spices-board-india",
      name: "Spices Board India - Large Cardamom Daily Auction",
      sourceType: "permitted_scrape",
      country: "India",
      baseUrl: "https://www.indianspices.com/marketing/price/domestic/daily-price-large.html",
      accessPolicyNote: "Official public Spices Board India daily auction price report for Siliguri, Gangtok, and Singtam (Badadana & Chotadana).",
      reliabilityScore: "96.00",
      scheduleCron: "0 */6 * * *",
      isEnabled: true,
      configJson: { timeoutMs: 20000 },
    },
    {
      code: "un-comtrade-cardamom",
      name: "UN Comtrade International Spice Trade (HS 0908)",
      sourceType: "official_api",
      country: "International",
      baseUrl: "https://comtradeapi.un.org/data/v1/get/C/A/HS",
      accessPolicyNote: "Official UN Comtrade API for HS 0908 (Nutmeg, mace and cardamoms). Requires COMTRADE_SUBSCRIPTION_KEY for full access; uses public preview only when permitted.",
      reliabilityScore: "95.00",
      scheduleCron: "0 2 * * *",
      isEnabled: true,
      configJson: { hsCode: "090831,090832", timeoutMs: 10000 },
    },
    {
      code: "custom-market-feed",
      name: "Configured External Market Feed",
      sourceType: "official_api",
      country: "Nepal",
      baseUrl: env.CUSTOM_MARKET_FEED_URL || null,
      accessPolicyNote: "Authorized external JSON feed configured via CUSTOM_MARKET_FEED_URL and CUSTOM_MARKET_FEED_TOKEN.",
      reliabilityScore: "90.00",
      scheduleCron: "0 * * * *",
      isEnabled: Boolean(env.CUSTOM_MARKET_FEED_URL),
      configJson: {},
    },
  ];

  for (const s of sourceRows) {
    await db
      .insert(dataSources)
      .values(s)
      .onConflictDoUpdate({
        target: dataSources.code,
        set: {
          name: s.name,
          sourceType: s.sourceType,
          country: s.country,
          baseUrl: s.baseUrl,
          accessPolicyNote: s.accessPolicyNote,
          reliabilityScore: s.reliabilityScore,
          scheduleCron: s.scheduleCron,
          updatedAt: new Date(),
        },
      });
  }

  // 5. Seed Default System Settings
  const defaultSettings = [
    {
      key: "maintenance_mode",
      valueJson: { enabled: false, message: "" },
      description: "When enabled, public /v1 endpoints return 503 Maintenance Mode while admin remains accessible.",
    },
    {
      key: "cache_ttl_seconds",
      valueJson: { latestPrices: 60, markets: 300, forecasts: 300 },
      description: "Response cache TTLs in seconds for public market data endpoints.",
    },
    {
      key: "rate_limit_defaults",
      valueJson: { windowSeconds: 60, unauthenticatedPerIpPerMinute: 30, authPerIpPerMinute: 20 },
      description: "Global rate-limiting defaults.",
    },
    {
      key: "collection_config",
      valueJson: { intervalMinutes: env.COLLECTION_INTERVAL_MINUTES, autoVerifyOfficialApi: false },
      description: "Market data collector schedule and verification policy.",
    },
    {
      key: "forecast_config",
      valueJson: { minObservations: env.FORECAST_MIN_OBSERVATIONS, autoPublish: true },
      description: "Forecasting engine thresholds and publication rules.",
    },
  ];

  for (const setting of defaultSettings) {
    await db
      .insert(systemSettings)
      .values(setting)
      .onConflictDoNothing({ target: systemSettings.key });
  }

  // 6. Bootstrap Admin User if password configured
  if (env.BOOTSTRAP_ADMIN_PASSWORD && env.BOOTSTRAP_ADMIN_PASSWORD.length >= 12) {
    const [existingAdmin] = await db
      .select()
      .from(apiDevelopers)
      .where(eq(apiDevelopers.email, env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase()));

    if (!existingAdmin) {
      const [internalPlan] = await db
        .select()
        .from(apiPlans)
        .where(eq(apiPlans.code, "internal"));
      const passwordHash = await hashPassword(env.BOOTSTRAP_ADMIN_PASSWORD);
      await db.insert(apiDevelopers).values({
        email: env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(),
        passwordHash,
        fullName: "Platform Administrator",
        organization: "Cardamom Market API",
        role: "admin",
        status: "active",
        emailVerified: true,
        planId: internalPlan?.id ?? null,
      });
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seedReferenceData()
    .then(async () => {
      logger.info("Reference data seeded successfully (no fabricated prices).");
      await closeDb();
    })
    .catch(async (err) => {
      logger.error({ err }, "Database seed failed.");
      await closeDb();
      process.exit(1);
    });
}
