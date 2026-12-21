import type { NextFunction, Request, Response } from "express";
import { and, eq, gte, sql } from "drizzle-orm";
import { apiDevelopers, apiKeys, apiPlans, apiUsageLogs } from "../database/schema";
import { getDb } from "../database";
import { hashApiKey } from "../utils/crypto";
import { getCache } from "../utils/cache";
import { forbidden, tooManyRequests, unauthorized } from "../utils/errors";
import { logger } from "../config/logger";

export interface ApiAuthContext {
  keyId: string;
  keyPrefix: string;
  environment: string;
  scopes: string[];
  developerId: string;
  developerEmail: string;
  planCode: string;
  rateLimitPerMinute: number;
  monthlyQuota: number;
}

function extractApiKey(req: Request): string | null {
  const xApiKey = req.get("X-API-Key")?.trim();
  if (xApiKey) return xApiKey;

  const authHeader = req.get("Authorization")?.trim();
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith("cm_live_") || token.startsWith("cm_test_")) {
      return token;
    }
  }
  return null;
}

export function requireApiKey(requiredScope?: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawKey = extractApiKey(req);
      if (!rawKey) {
        res.locals.errorCode = "API_KEY_MISSING";
        throw unauthorized(
          "API key required. Pass Authorization: Bearer cm_live_... or X-API-Key header.",
          "API_KEY_MISSING"
        );
      }

      if (!/^cm_(live|test)_[a-f0-9]{48}$/.test(rawKey)) {
        res.locals.errorCode = "API_KEY_INVALID_FORMAT";
        throw unauthorized("Invalid API key format.", "API_KEY_INVALID");
      }

      const keyHash = hashApiKey(rawKey);
      const db = getDb();

      const [row] = await db
        .select({
          keyId: apiKeys.id,
          keyPrefix: apiKeys.keyPrefix,
          environment: apiKeys.environment,
          scopes: apiKeys.scopes,
          rateLimitOverride: apiKeys.rateLimitPerMinOverride,
          expiresAt: apiKeys.expiresAt,
          revokedAt: apiKeys.revokedAt,
          developerId: apiDevelopers.id,
          developerEmail: apiDevelopers.email,
          developerStatus: apiDevelopers.status,
          planCode: apiPlans.code,
          planRateLimit: apiPlans.rateLimitPerMinute,
          planMonthlyQuota: apiPlans.monthlyQuota,
          planActive: apiPlans.isActive,
        })
        .from(apiKeys)
        .innerJoin(apiDevelopers, eq(apiKeys.developerId, apiDevelopers.id))
        .leftJoin(apiPlans, eq(apiDevelopers.planId, apiPlans.id))
        .where(eq(apiKeys.keyHash, keyHash));

      if (!row) {
        res.locals.errorCode = "API_KEY_INVALID";
        throw unauthorized("Invalid API key.", "API_KEY_INVALID");
      }

      res.locals.apiAuth = {
        keyId: row.keyId,
        developerId: row.developerId,
      };

      if (row.revokedAt) {
        res.locals.errorCode = "API_KEY_REVOKED";
        throw unauthorized("API key has been revoked.", "API_KEY_REVOKED");
      }

      if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
        res.locals.errorCode = "API_KEY_EXPIRED";
        throw unauthorized("API key has expired.", "API_KEY_EXPIRED");
      }

      if (row.developerStatus !== "active") {
        res.locals.errorCode = "DEVELOPER_SUSPENDED";
        throw forbidden("Developer account is not active.", "DEVELOPER_SUSPENDED");
      }

      if (row.planActive === false) {
        res.locals.errorCode = "PLAN_INACTIVE";
        throw forbidden("Assigned subscription plan is inactive.", "PLAN_INACTIVE");
      }

      const scopes = Array.isArray(row.scopes) ? row.scopes : [];
      if (requiredScope && !scopes.includes(requiredScope) && !scopes.includes("*")) {
        res.locals.errorCode = "INSUFFICIENT_SCOPE";
        throw forbidden(`API key lacks required scope '${requiredScope}'.`, "INSUFFICIENT_SCOPE");
      }

      const rateLimitPerMinute = row.rateLimitOverride ?? row.planRateLimit ?? 30;
      const monthlyQuota = row.planMonthlyQuota ?? 5000;

      // Per-key sliding window rate limit
      const cache = getCache();
      const rateBucketKey = `rl:key:${row.keyId}`;
      const rl = await cache.incrRateLimit(rateBucketKey, 60);

      res.setHeader("X-RateLimit-Limit", String(rateLimitPerMinute));
      res.setHeader("X-RateLimit-Remaining", String(Math.max(0, rateLimitPerMinute - rl.count)));
      res.setHeader("X-RateLimit-Reset", String(rl.resetEpochSec));

      if (rl.count > rateLimitPerMinute) {
        res.locals.errorCode = "RATE_LIMIT_EXCEEDED";
        throw tooManyRequests(
          `Rate limit of ${rateLimitPerMinute} requests/minute exceeded.`,
          "RATE_LIMIT_EXCEEDED"
        );
      }

      // Monthly quota check (UTC month start)
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
      const [usageRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(apiUsageLogs)
        .where(
          and(
            eq(apiUsageLogs.developerId, row.developerId),
            gte(apiUsageLogs.createdAt, monthStart)
          )
        );
      const usedThisMonth = usageRow?.count ?? 0;

      res.setHeader("X-Quota-Limit", String(monthlyQuota));
      res.setHeader("X-Quota-Remaining", String(Math.max(0, monthlyQuota - usedThisMonth)));

      if (usedThisMonth >= monthlyQuota) {
        res.locals.errorCode = "MONTHLY_QUOTA_EXCEEDED";
        throw tooManyRequests(
          `Monthly quota of ${monthlyQuota} requests exhausted. Upgrade plan in the Developer Portal.`,
          "MONTHLY_QUOTA_EXCEEDED"
        );
      }

      const authContext: ApiAuthContext = {
        keyId: row.keyId,
        keyPrefix: row.keyPrefix,
        environment: row.environment,
        scopes,
        developerId: row.developerId,
        developerEmail: row.developerEmail,
        planCode: row.planCode ?? "free",
        rateLimitPerMinute,
        monthlyQuota,
      };

      res.locals.apiAuthContext = authContext;

      // Update lastUsedAt asynchronously without blocking response
      db.update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, row.keyId))
        .catch((err) => logger.warn({ err: err.message }, "Failed to update apiKeys.lastUsedAt"));

      next();
    } catch (err) {
      next(err);
    }
  };
}
