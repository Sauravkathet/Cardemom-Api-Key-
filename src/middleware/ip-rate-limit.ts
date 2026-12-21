import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { getCache } from "../utils/cache";
import { tooManyRequests } from "../utils/errors";
import { systemSettings } from "../database/schema";
import { getDb } from "../database";
import { API_VERSION } from "../utils/response";

export function ipRateLimit(scope: string, maxRequests: number, windowSeconds: number) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ip = req.ip ?? "unknown";
      const cache = getCache();
      const bucket = await cache.incrRateLimit(`rl:ip:${scope}:${ip}`, windowSeconds);
      res.setHeader("X-RateLimit-Limit", String(maxRequests));
      res.setHeader("X-RateLimit-Remaining", String(Math.max(0, maxRequests - bucket.count)));
      res.setHeader("X-RateLimit-Reset", String(bucket.resetEpochSec));

      if (bucket.count > maxRequests) {
        throw tooManyRequests("Too many requests from this IP. Please try again later.", "IP_RATE_LIMIT");
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function maintenanceGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.path === "/status" || req.path === "/healthz") {
    next();
    return;
  }
  try {
    const cache = getCache();
    let settingRaw = await cache.get("sys:maintenance_mode");
    if (!settingRaw) {
      const db = getDb();
      const [row] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "maintenance_mode"));
      settingRaw = JSON.stringify(row?.valueJson ?? { enabled: false, message: "" });
      await cache.set("sys:maintenance_mode", settingRaw, 15);
    }
    const parsed = JSON.parse(settingRaw) as { enabled?: boolean; message?: string };
    if (parsed.enabled) {
      res.status(503).json({
        success: false,
        version: API_VERSION,
        timestamp: new Date().toISOString(),
        error: {
          code: "MAINTENANCE_MODE",
          message: parsed.message || "The Cardamom Market API is temporarily under scheduled maintenance.",
        },
      });
      return;
    }
    next();
  } catch {
    next();
  }
}
